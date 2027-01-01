//! Finished thumbnails on disk, so that they are still there after a restart. When the limit is
//! reached, the ones that were not looked at for the longest time go first. Only copies live here:
//! everything can be made again from the original files.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::Manager;

/// The drive itself is never filled up, whatever the limit says.
const KEEP_FREE_BYTES: u64 = 5 * 1024 * 1024 * 1024;
/// The date of a file is its last use. It is only renewed once a day, to save writing.
const USE_DATE_STEP: Duration = Duration::from_secs(24 * 60 * 60);
const CHECK_SPACE_EVERY_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Default)]
struct Usage {
  /// Size of the whole store, counted once at the first write.
  total: Option<u64>,
  written_since_check: u64,
  is_drive_full: bool,
}

static USAGE: Mutex<Usage> = Mutex::new(Usage { total: None, written_since_check: 0, is_drive_full: false });

pub fn store_dir(app: &tauri::AppHandle) -> PathBuf {
  let default_dir = app
    .path()
    .app_cache_dir()
    .unwrap_or_else(|_| std::env::temp_dir().join("stitchdvr_cache"))
    .join("media_thumbs");
  crate::storage::place_for("media_thumbs", default_dir)
}

/// Call after the store was cleared from outside.
pub fn forget_usage() {
  if let Ok(mut usage) = USAGE.lock() {
    *usage = Usage::default();
  }
}

/// FNV-1a over 128 bits: unlike Rust's own hasher it stays the same in every version.
fn file_for_key(root: &Path, key: &str) -> PathBuf {
  let mut hash: u128 = 0x6c62272e07bb014262b821756295c58d;
  for byte in key.as_bytes() {
    hash ^= u128::from(*byte);
    hash = hash.wrapping_mul(0x0000000001000000000000000000013B);
  }
  let name = format!("{hash:032x}");
  root.join(&name[..2]).join(format!("{name}.jpg"))
}

fn list_files(root: &Path) -> Vec<(PathBuf, u64, SystemTime)> {
  let mut files = Vec::new();
  for dir in fs::read_dir(root).into_iter().flatten().flatten() {
    for entry in fs::read_dir(dir.path()).into_iter().flatten().flatten() {
      let Ok(meta) = entry.metadata() else { continue };
      if meta.is_file() {
        files.push((entry.path(), meta.len(), meta.modified().unwrap_or(UNIX_EPOCH)));
      }
    }
  }
  files
}

/// Removes the longest unused files until a tenth of the limit is free. Returns the remaining size.
fn prune(root: &Path, limit: u64) -> u64 {
  let mut files = list_files(root);
  let mut total: u64 = files.iter().map(|f| f.1).sum();
  files.sort_by_key(|f| f.2);
  for (path, size, _) in files {
    if total <= limit / 10 * 9 {
      break;
    }
    if fs::remove_file(path).is_ok() {
      total = total.saturating_sub(size);
    }
  }
  total
}

/// Call after the limit was changed.
pub fn apply_limit(root: &Path, limit: u64) {
  if let Ok(mut usage) = USAGE.lock() {
    let total: u64 = list_files(root).iter().map(|f| f.1).sum();
    usage.total = Some(if total > limit { prune(root, limit) } else { total });
  }
}

fn write_file(path: &Path, bytes: &[u8]) -> std::io::Result<u64> {
  let previous = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
  if let Some(dir) = path.parent() {
    fs::create_dir_all(dir)?;
  }
  // A crash halfway must not leave half a picture behind
  let temp = path.with_extension("tmp");
  fs::write(&temp, bytes)?;
  fs::rename(&temp, path)?;
  Ok(previous)
}

fn write_all(root: &Path, items: &[(String, &[u8])], limit: u64) -> Result<bool, String> {
  let mut usage = USAGE.lock().map_err(|e| e.to_string())?;
  let mut total = match usage.total {
    Some(total) => total,
    None => list_files(root).iter().map(|f| f.1).sum(),
  };
  if usage.total.is_none() || usage.written_since_check >= CHECK_SPACE_EVERY_BYTES {
    usage.written_since_check = 0;
    let _ = fs::create_dir_all(root);
    let (free, _) = crate::get_disk_space_for_path(root);
    usage.is_drive_full = free.is_some_and(|free| free < KEEP_FREE_BYTES);
  }
  usage.total = Some(total);
  if usage.is_drive_full {
    // Look again now and then, in case space was made
    usage.written_since_check += items.iter().map(|i| i.1.len() as u64).sum::<u64>();
    return Ok(false);
  }
  for (key, bytes) in items {
    let previous = write_file(&file_for_key(root, key), bytes).map_err(|e| format!("Could not store a thumbnail: {e}"))?;
    let size = bytes.len() as u64;
    total = (total + size).saturating_sub(previous);
    usage.total = Some(total);
    usage.written_since_check += size;
  }
  if total > limit {
    usage.total = Some(prune(root, limit));
  }
  Ok(true)
}

fn read_one(path: &Path) -> Option<Vec<u8>> {
  let bytes = fs::read(path).ok().filter(|b| !b.is_empty())?;
  let now = SystemTime::now();
  let last_use = fs::metadata(path).and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH);
  if now.duration_since(last_use).is_ok_and(|age| age > USE_DATE_STEP) {
    let _ = File::options().write(true).open(path).and_then(|f| f.set_modified(now));
  }
  Some(bytes)
}

/// Splits `[length, bytes]` pairs with little-endian 32-bit lengths.
fn unpack(body: &[u8]) -> Option<Vec<&[u8]>> {
  let mut parts = Vec::new();
  let mut rest = body;
  while !rest.is_empty() {
    let (length, tail) = rest.split_first_chunk::<4>()?;
    let length = u32::from_le_bytes(*length) as usize;
    parts.push(tail.get(..length)?);
    rest = &tail[length..];
  }
  Some(parts)
}

async fn in_background<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(work)
    .await
    .map_err(|e| format!("Thumbnail store failed: {e}"))
}

/// For each key, whether its thumbnail is stored.
#[tauri::command]
pub async fn thumb_store_has(app: tauri::AppHandle, keys: Vec<String>) -> Result<Vec<bool>, String> {
  let root = store_dir(&app);
  in_background(move || keys.iter().map(|key| file_for_key(&root, key).is_file()).collect()).await
}

/// The stored thumbnails one after the other, each as length and bytes. Length 0 means not stored.
#[tauri::command]
pub async fn thumb_store_read(app: tauri::AppHandle, keys: Vec<String>) -> Result<Response, String> {
  let root = store_dir(&app);
  let packed = in_background(move || {
    let mut out = Vec::new();
    for key in &keys {
      let bytes = read_one(&file_for_key(&root, key)).unwrap_or_default();
      out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
      out.extend_from_slice(&bytes);
    }
    out
  })
  .await?;
  Ok(Response::new(packed))
}

/// Takes key and picture in turn, packed like the answer of `thumb_store_read`. Returns false when
/// the drive is too full to store anything.
#[tauri::command]
pub async fn thumb_store_write(app: tauri::AppHandle, request: Request<'_>) -> Result<bool, String> {
  let InvokeBody::Raw(body) = request.body() else {
    return Err("Expected thumbnail bytes".to_string());
  };
  let body = body.clone();
  let root = store_dir(&app);
  in_background(move || {
    let parts = unpack(&body).ok_or("Broken thumbnail data")?;
    let items: Vec<(String, &[u8])> = parts
      .chunks_exact(2)
      .map(|pair| (String::from_utf8_lossy(pair[0]).into_owned(), pair[1]))
      .collect();
    write_all(&root, &items, crate::storage::thumbs_limit_bytes())
  })
  .await?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn stores_reads_and_clears_the_longest_unused_first() {
    let root = std::env::temp_dir().join(format!("stitch-thumb-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    forget_usage();
    let picture = vec![7u8; 1000];
    let day = USE_DATE_STEP;
    for i in 0..10u32 {
      let key = format!("D:/m/{i}.jpg");
      write_all(&root, &[(key.clone(), &picture)], u64::MAX).unwrap();
      let file = File::options().write(true).open(file_for_key(&root, &key)).unwrap();
      file.set_modified(SystemTime::now() - day * (20 - i)).unwrap();
    }
    // Looking at the oldest one makes it the newest
    assert_eq!(read_one(&file_for_key(&root, "D:/m/0.jpg")).unwrap(), picture);
    assert!(read_one(&file_for_key(&root, "missing")).is_none());

    write_all(&root, &[("D:/m/new.jpg".to_string(), &picture)], 10_000).unwrap();
    let is_there = |name: &str| file_for_key(&root, &format!("D:/m/{name}.jpg")).is_file();
    assert!(is_there("0") && is_there("new") && is_there("9"));
    assert!(!is_there("1") && !is_there("2"));
    assert_eq!(USAGE.lock().unwrap().total, Some(9_000));

    // Writing the same one again does not count twice
    write_all(&root, &[("D:/m/new.jpg".to_string(), &picture)], 10_000).unwrap();
    assert_eq!(USAGE.lock().unwrap().total, Some(9_000));
    let _ = fs::remove_dir_all(&root);
    forget_usage();
  }

  #[test]
  fn unpacks_only_complete_data() {
    assert_eq!(unpack(&[2, 0, 0, 0, 8, 9, 0, 0, 0, 0]).unwrap(), vec![&[8u8, 9][..], &[][..]]);
    assert!(unpack(&[5, 0, 0, 0, 1]).is_none());
    assert!(unpack(&[1, 0]).is_none());
  }
}
