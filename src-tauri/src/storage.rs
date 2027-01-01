//! What the program keeps on disk, how big it is, where it is, and clearing what can be made again.
//! Nothing here ever looks at or touches the folders of an album.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::{
  cleanup_rife_cache_dir, count_dir_bytes_and_files, get_disk_space_for_path, list_sorted_diag_files,
  liquidflow_cache_config_path, normalize_win_cli_str, normalize_win_path_str, resolve_diag_temp_dir,
  resolve_rife_cache_dir, resolve_rife_videos_dir, steam_dash, thumb_store, win_instance_isolation, youtube,
};

const GB: u64 = 1024 * 1024 * 1024;
const DEFAULT_THUMBS_LIMIT_GB: u64 = 30;
/// A chosen folder may hold other things, so the program only ever uses this folder inside it.
const OWN_FOLDER: &str = "StitchDVR Cache";
/// A move to another drive never fills that drive up.
const KEEP_FREE_BYTES: u64 = 5 * GB;
/// Temp files younger than this may still be in use.
const TEMP_IN_USE: Duration = Duration::from_secs(10 * 60);

// ---- Chosen places ----

/// The caches whose folder can be chosen here, by their bucket id, which is also their folder name.
const MOVABLE: [&str; 3] = ["media_thumbs", "steam_dash", "youtube_cache"];

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Places {
  /// Bucket id to the folder the user picked.
  folders: HashMap<String, String>,
  thumbs_limit_gb: Option<u64>,
}

static PLACES: Mutex<Option<Places>> = Mutex::new(None);

fn places_file() -> Option<PathBuf> {
  liquidflow_cache_config_path().map(|p| p.with_file_name("cache_locations.json"))
}

fn places() -> Places {
  let Ok(mut known) = PLACES.lock() else { return Places::default() };
  known
    .get_or_insert_with(|| {
      places_file()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
    })
    .clone()
}

fn save_places(next: Places) -> Result<(), String> {
  let file = places_file().ok_or("Unable to find the settings folder.")?;
  if let Some(dir) = file.parent() {
    fs::create_dir_all(dir).map_err(|e| format!("Could not prepare the settings folder: {e}"))?;
  }
  let json = serde_json::to_string_pretty(&next).map_err(|e| e.to_string())?;
  fs::write(&file, json).map_err(|e| format!("Could not save the cache folders: {e}"))?;
  *PLACES.lock().map_err(|e| e.to_string())? = Some(next);
  Ok(())
}

fn own_folder(picked: &str, id: &str) -> PathBuf {
  let picked = PathBuf::from(normalize_win_cli_str(picked.trim()));
  // Picking the program's own folder again must not nest another one inside it
  let base = picked
    .ancestors()
    .find(|p| p.file_name().is_some_and(|n| n.eq_ignore_ascii_case(OWN_FOLDER)))
    .and_then(Path::parent)
    .unwrap_or(&picked)
    .to_path_buf();
  base.join(OWN_FOLDER).join(id)
}

/// Where this cache is now. While a chosen drive is not connected, the default folder is used.
pub fn place_for(id: &str, default_dir: PathBuf) -> PathBuf {
  if let Some(picked) = places().folders.get(id) {
    let dir = own_folder(picked, id);
    if fs::create_dir_all(&dir).is_ok() {
      return dir;
    }
  }
  default_dir
}

pub fn thumbs_limit_bytes() -> u64 {
  places().thumbs_limit_gb.unwrap_or(DEFAULT_THUMBS_LIMIT_GB).clamp(1, 1024) * GB
}

fn app_root(app: &tauri::AppHandle) -> PathBuf {
  app
    .path()
    .app_cache_dir()
    .unwrap_or_else(|_| std::env::temp_dir().join("stitchdvr_cache"))
}

/// The folder in use now and the default one.
fn movable_dirs(app: &tauri::AppHandle, id: &str) -> Result<(PathBuf, PathBuf), String> {
  if !MOVABLE.contains(&id) {
    return Err(format!("The folder of this cache cannot be changed: {id}"));
  }
  let default_dir = if id == "youtube_cache" { youtube::default_youtube_cache_dir() } else { app_root(app).join(id) };
  Ok((place_for(id, default_dir.clone()), default_dir))
}

// ---- Measuring ----

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskBucket {
  id: &'static str,
  path: String,
  bytes: u64,
  file_count: u64,
  /// Set when the folder can be chosen.
  default_path: Option<String>,
  limit_gb: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageOverview {
  buckets: Vec<DiskBucket>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearResult {
  deleted_files: u64,
  freed_bytes: u64,
}

#[derive(Default, Clone, Copy)]
struct Tally {
  bytes: u64,
  files: u64,
}

impl Tally {
  fn add(&mut self, (bytes, files): (u64, u64)) {
    self.bytes = self.bytes.saturating_add(bytes);
    self.files = self.files.saturating_add(files);
  }
}

fn measure(path: &Path) -> (u64, u64) {
  match fs::symlink_metadata(path) {
    Ok(meta) if meta.is_file() => (meta.len(), 1),
    Ok(meta) if meta.is_dir() => count_dir_bytes_and_files(path),
    _ => (0, 0),
  }
}

#[derive(Default)]
struct BrowserParts {
  database: Tally,
  cache: Tally,
  profile: Tally,
}

/// Splits the folder of the built-in browser into what the program stored, page cache, and the rest.
fn measure_browser(dir: &Path, parts: &mut BrowserParts) {
  for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
    let Ok(meta) = entry.metadata() else { continue };
    let path = entry.path();
    if meta.is_file() {
      parts.profile.add((meta.len(), 1));
    } else if meta.is_dir() {
      let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
      if name == "indexeddb" || name == "local storage" {
        parts.database.add(count_dir_bytes_and_files(&path));
      } else if name == "cache" || name.ends_with("cache") || name == "cachestorage" {
        parts.cache.add(count_dir_bytes_and_files(&path));
      } else {
        measure_browser(&path, parts);
      }
    }
  }
}

#[derive(PartialEq, Clone, Copy, Debug)]
enum TempKind {
  Subtitles,
  Audio,
  YouTube,
  Installer,
  Work,
}

/// Which of the program's temp files this is, or None when it belongs to another program.
fn temp_kind(name: &str) -> Option<TempKind> {
  let name = name.to_ascii_lowercase();
  let is_ours = name.contains("stitchdvr") || name.contains("stitch-dvr");
  match name.as_str() {
    "stitchdvr-subtitle-cache" => return Some(TempKind::Subtitles),
    "stitchdvr-audio-cache" => return Some(TempKind::Audio),
    "stitchdvr-youtube-cache" => return Some(TempKind::YouTube),
    _ => {}
  }
  // Counted from the folder that is set for the logs
  if name.starts_with("stitchdvr-diagnostics") || name.starts_with("stitchdvr-rolling-diagnostics") {
    return None;
  }
  let is_installer = [".exe", ".msi", ".dmg", ".appimage", ".download"].iter().any(|e| name.ends_with(e))
    || ["updater", "setup", "update"].iter().any(|w| name.contains(w));
  if is_ours && is_installer {
    return Some(TempKind::Installer);
  }
  let is_work = ["stitchdvr", "stitch-dvr", "stitch_dvr", "stitch_rife", "liquidflow"]
    .iter()
    .any(|start| name.starts_with(start));
  is_work.then_some(TempKind::Work)
}

fn temp_entries() -> Vec<(TempKind, fs::DirEntry)> {
  fs::read_dir(std::env::temp_dir())
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|entry| temp_kind(&entry.file_name().to_string_lossy()).map(|kind| (kind, entry)))
    .collect()
}

/// The logs' own files only: the folder may be one the user picked.
fn measure_logs(dir: &Path) -> (u64, u64) {
  let files = list_sorted_diag_files(dir);
  (files.iter().map(|f| f.1).sum(), files.len() as u64)
}

#[tauri::command]
pub async fn get_app_storage_overview(
  app: tauri::AppHandle,
  diag_dir: Option<String>,
) -> Result<StorageOverview, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let root = app_root(&app);
    let temp_root = std::env::temp_dir();
    let mut buckets: Vec<DiskBucket> = Vec::new();
    let mut push = |id: &'static str, path: &Path, size: Tally| {
      buckets.push(DiskBucket {
        id,
        path: normalize_win_path_str(path),
        bytes: size.bytes,
        file_count: size.files,
        default_path: None,
        limit_gb: None,
      });
    };
    let one = |path: &Path| {
      let mut tally = Tally::default();
      tally.add(measure(path));
      tally
    };

    // The program itself
    let bin_dir = youtube::youtube_bin_dir();
    let helpers = one(&bin_dir);
    if let Some(install_dir) = std::env::current_exe().ok().as_deref().and_then(Path::parent) {
      let mut size = one(install_dir);
      // Installed for one user, the downloaded helpers are in a folder inside it
      if bin_dir.starts_with(install_dir) {
        size.bytes = size.bytes.saturating_sub(helpers.bytes);
        size.files = size.files.saturating_sub(helpers.files);
      }
      push("app_install", install_dir, size);
    }
    push("youtube_bin", &bin_dir, helpers);

    // The program's own folder, every part of it in exactly one bucket
    let mut browser = BrowserParts::default();
    let mut user_data = Tally::default();
    let mut sessions = Tally::default();
    let mut other = Tally::default();
    for entry in fs::read_dir(&root).into_iter().flatten().flatten() {
      let path = entry.path();
      let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
      match name.as_str() {
        "media_thumbs" | "steam_dash" | "youtube_cache" | "rife_interpolated" | "rife_videos" => {}
        "ebwebview" => measure_browser(&path, &mut browser),
        "ebwebview_sessions" | "session_caches" | "instances" => sessions.add(measure(&path)),
        _ if path.is_file() => user_data.add(measure(&path)),
        _ => other.add(measure(&path)),
      }
    }
    if let Ok(data_dir) = app.path().app_data_dir() {
      if data_dir != root {
        user_data.add(measure(&data_dir));
      }
    }
    push("user_data", &root, user_data);
    push("webview_db", &root.join("EBWebView"), browser.database);
    push("webview_cache", &root.join("EBWebView"), browser.cache);
    push("webview_profile", &root.join("EBWebView"), browser.profile);
    push("session_caches", &root.join("session_caches"), sessions);
    push("app_other", &root, other);

    // RIFE
    let (rife_dir, _, rife_default) = resolve_rife_cache_dir(&app)?;
    let mut rife = one(&rife_dir);
    if rife_default != rife_dir {
      rife.add(measure(&rife_default));
    }
    push("rife_temp", &rife_dir, rife);
    if let Ok(dir) = resolve_rife_videos_dir(&app) {
      push("rife_videos", &dir, one(&dir));
    }

    // Temp files
    let mut by_kind = [Tally::default(); 5];
    for (kind, entry) in temp_entries() {
      by_kind[kind as usize].add(measure(&entry.path()));
    }
    let temp = |kind: TempKind| by_kind[kind as usize];
    push("subtitle_cache", &temp_root.join("stitchdvr-subtitle-cache"), temp(TempKind::Subtitles));
    push("audio_cache", &temp_root.join("stitchdvr-audio-cache"), temp(TempKind::Audio));
    push("updater_temp", &temp_root, temp(TempKind::Installer));
    push("temp_work", &temp_root, temp(TempKind::Work));
    if let Ok(dir) = resolve_diag_temp_dir(diag_dir.as_deref()) {
      let mut size = Tally::default();
      size.add(measure_logs(&dir));
      push("diag_temp", &dir, size);
    }

    // The caches whose folder can be chosen. What a move left behind in the default folder counts too.
    for id in MOVABLE {
      let (dir, default_dir) = movable_dirs(&app, id)?;
      let mut size = one(&dir);
      if default_dir != dir {
        size.add(measure(&default_dir));
      }
      if id == "youtube_cache" {
        let legacy = temp(TempKind::YouTube);
        size.add((legacy.bytes, legacy.files));
      }
      buckets.push(DiskBucket {
        id,
        path: normalize_win_path_str(&dir),
        bytes: size.bytes,
        file_count: size.files,
        default_path: Some(normalize_win_path_str(&default_dir)),
        limit_gb: (id == "media_thumbs").then(|| thumbs_limit_bytes() / GB),
      });
    }
    Ok(StorageOverview { buckets })
  })
  .await
  .map_err(|e| format!("Storage overview failed: {e}"))?
}

// ---- Clearing ----

fn remove(path: &Path, freed: &mut Tally) {
  let size = measure(path);
  let is_gone = if path.is_dir() { fs::remove_dir_all(path).is_ok() } else { fs::remove_file(path).is_ok() };
  if is_gone {
    freed.add(size);
  }
}

/// Empties a folder of the program. The size limit of the Steam cache is kept in its folder and stays.
fn empty_dir(dir: &Path, freed: &mut Tally) {
  for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
    if entry.file_name().to_string_lossy() != steam_dash::CONFIG_FILE_NAME {
      remove(&entry.path(), freed);
    }
  }
}

fn is_maybe_in_use(entry: &fs::DirEntry) -> bool {
  // Of these the program may need older ones too: sound of an open remix, a running export or cast
  let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
  if ["stitchdvr_remix", "stitchdvr-live-cast"].iter().any(|start| name.starts_with(start)) {
    return true;
  }
  entry
    .metadata()
    .and_then(|m| m.modified())
    .ok()
    .and_then(|t| t.elapsed().ok())
    .is_none_or(|age| age < TEMP_IN_USE)
}

#[tauri::command]
pub async fn clear_app_disk_bucket(
  app: tauri::AppHandle,
  bucket: String,
  diag_dir: Option<String>,
) -> Result<ClearResult, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let mut freed = Tally::default();
    let clear_temp = |wanted: TempKind, freed: &mut Tally| {
      for (kind, entry) in temp_entries() {
        let is_kept = matches!(wanted, TempKind::Work | TempKind::Installer) && is_maybe_in_use(&entry);
        if kind == wanted && !is_kept {
          remove(&entry.path(), freed);
        }
      }
    };
    match bucket.as_str() {
      "rife_temp" => {
        let (dir, _, default_dir) = resolve_rife_cache_dir(&app)?;
        let (files, bytes, _) = cleanup_rife_cache_dir(&dir, true);
        freed.add((bytes, files));
        if default_dir != dir {
          let (files, bytes, _) = cleanup_rife_cache_dir(&default_dir, true);
          freed.add((bytes, files));
        }
      }
      "diag_temp" => {
        for (path, _, _) in list_sorted_diag_files(&resolve_diag_temp_dir(diag_dir.as_deref())?) {
          remove(&path, &mut freed);
        }
      }
      "session_caches" => {
        let size = || {
          let root = app_root(&app);
          let (a, b) = measure(&root.join("session_caches"));
          let (c, d) = measure(&root.join("EBWebView_sessions"));
          (a + c, b + d)
        };
        let before = size();
        win_instance_isolation::prune_stale_sessions();
        let after = size();
        freed.add((before.0.saturating_sub(after.0), before.1.saturating_sub(after.1)));
      }
      "subtitle_cache" => clear_temp(TempKind::Subtitles, &mut freed),
      "audio_cache" => clear_temp(TempKind::Audio, &mut freed),
      "updater_temp" => clear_temp(TempKind::Installer, &mut freed),
      "temp_work" => clear_temp(TempKind::Work, &mut freed),
      id if MOVABLE.contains(&id) => {
        let (dir, default_dir) = movable_dirs(&app, id)?;
        empty_dir(&dir, &mut freed);
        if default_dir != dir {
          empty_dir(&default_dir, &mut freed);
        }
        match id {
          "media_thumbs" => thumb_store::forget_usage(),
          "youtube_cache" => clear_temp(TempKind::YouTube, &mut freed),
          _ => {}
        }
      }
      _ => return Err(format!("This cannot be cleared: {bucket}")),
    }
    Ok(ClearResult { deleted_files: freed.files, freed_bytes: freed.bytes })
  })
  .await
  .map_err(|e| format!("Clearing failed: {e}"))?
}

// ---- Choosing the folder ----

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResult {
  path: String,
  moved_files: u64,
  /// In use, so they could not be moved. They are made again when needed.
  left_files: u64,
}

fn is_unfinished(name: &str) -> bool {
  name.starts_with(".tmp_") || name.contains(".part") || name.ends_with(".tmp")
}

fn move_file(from: &Path, to: &Path) -> bool {
  if to.exists() {
    return fs::remove_file(from).is_ok();
  }
  if fs::rename(from, to).is_ok() {
    return true;
  }
  // Another drive. Under a temp name first, so that a crash leaves no half file that looks finished.
  let temp = to.with_extension("moving.tmp");
  let is_copied = fs::copy(from, &temp).is_ok() && fs::rename(&temp, to).is_ok();
  if !is_copied {
    let _ = fs::remove_file(&temp);
    return false;
  }
  // The date of a file is its last use, which decides what is cleared first
  if let (Ok(date), Ok(file)) = (fs::metadata(from).and_then(|m| m.modified()), fs::File::options().write(true).open(to)) {
    let _ = file.set_modified(date);
  }
  fs::remove_file(from).is_ok()
}

fn move_contents(from: &Path, to: &Path, moved: &mut u64, left: &mut u64, on_file: &dyn Fn(u64)) {
  if fs::create_dir_all(to).is_err() {
    *left += count_dir_bytes_and_files(from).1;
    return;
  }
  for entry in fs::read_dir(from).into_iter().flatten().flatten() {
    let (path, target) = (entry.path(), to.join(entry.file_name()));
    if path.is_dir() {
      move_contents(&path, &target, moved, left, on_file);
      // Only goes when it is empty
      let _ = fs::remove_dir(&path);
    } else if !is_unfinished(&entry.file_name().to_string_lossy()) && move_file(&path, &target) {
      *moved += 1;
      on_file(*moved);
    } else {
      *left += 1;
    }
  }
}

/// Chooses the drive or folder of a cache and moves what is in it. None goes back to the default.
#[tauri::command]
pub async fn set_cache_place(
  app: tauri::AppHandle,
  bucket: String,
  folder: Option<String>,
) -> Result<MoveResult, String> {
  static MOVING: Mutex<()> = Mutex::new(());
  tauri::async_runtime::spawn_blocking(move || {
    let _only_one = MOVING.try_lock().map_err(|_| "Another cache is still being moved.")?;
    let (old, default_dir) = movable_dirs(&app, &bucket)?;
    let folder = folder.filter(|f| !f.trim().is_empty());
    let new = folder.as_deref().map_or(default_dir, |f| own_folder(f, &bucket));
    let mut next = places();
    match folder {
      Some(folder) => next.folders.insert(bucket.clone(), folder),
      None => next.folders.remove(&bucket),
    };
    if new == old {
      save_places(next)?;
      return Ok(MoveResult { path: normalize_win_path_str(&new), moved_files: 0, left_files: 0 });
    }
    if new.starts_with(&old) || old.starts_with(&new) {
      return Err("Choose a folder outside the current cache folder.".to_string());
    }

    fs::create_dir_all(&new).map_err(|e| format!("Cannot create or open that folder: {e}"))?;
    let probe = new.join(".write_test");
    fs::write(&probe, b"ok").map_err(|e| format!("That folder cannot be written to: {e}"))?;
    let _ = fs::remove_file(&probe);

    let (bytes, files) = measure(&old);
    if new.components().next() != old.components().next() {
      if let (Some(free), _) = get_disk_space_for_path(&new) {
        if free < bytes.saturating_add(KEEP_FREE_BYTES) {
          return Err(format!(
            "Not enough free space there: {:.1} GB to move, {:.1} GB free, and 5 GB stay free.",
            bytes as f64 / GB as f64,
            free as f64 / GB as f64
          ));
        }
      }
    }

    // From here on new files go to the new folder, so that nothing is added to the old one meanwhile
    save_places(next)?;
    let (mut moved, mut left) = (0, 0);
    move_contents(&old, &new, &mut moved, &mut left, &|done| {
      if done % 200 == 0 {
        let _ = app.emit("cache-move-progress", (&bucket, done, files));
      }
    });
    thumb_store::forget_usage();
    Ok(MoveResult { path: normalize_win_path_str(&new), moved_files: moved, left_files: left })
  })
  .await
  .map_err(|e| format!("Moving the cache failed: {e}"))?
}

#[tauri::command]
pub async fn set_thumbs_limit_gb(app: tauri::AppHandle, limit_gb: u64) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || {
    save_places(Places { thumbs_limit_gb: Some(limit_gb.clamp(1, 1024)), ..places() })?;
    thumb_store::apply_limit(&thumb_store::store_dir(&app), thumbs_limit_bytes());
    Ok(())
  })
  .await
  .map_err(|e| format!("Changing the limit failed: {e}"))?
}

// ---- Drives and memory ----

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveSpace {
  root: String,
  free_bytes: Option<u64>,
  total_bytes: Option<u64>,
}

/// Only asks for the free space of these drives.
#[tauri::command]
pub async fn get_drives_space(roots: Vec<String>) -> Result<Vec<DriveSpace>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    roots
      .into_iter()
      .map(|root| {
        let path = PathBuf::from(&root);
        let (free_bytes, total_bytes) = if path.exists() { get_disk_space_for_path(&path) } else { (None, None) };
        DriveSpace { root, free_bytes, total_bytes }
      })
      .collect()
  })
  .await
  .map_err(|e| format!("Reading the drives failed: {e}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgramMemory {
  name: String,
  processes: u64,
  bytes: u64,
}

/// Memory of this program and everything it started, by program file, largest first.
#[tauri::command]
pub async fn get_program_memory() -> Result<Vec<ProgramMemory>, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let mut by_name: HashMap<String, (u64, u64)> = HashMap::new();
    for (name, bytes) in win_instance_isolation::own_process_memory() {
      let sum = by_name.entry(name).or_default();
      sum.0 += 1;
      sum.1 += bytes;
    }
    let mut list: Vec<ProgramMemory> = by_name
      .into_iter()
      .map(|(name, (processes, bytes))| ProgramMemory { name, processes, bytes })
      .collect();
    list.sort_by_key(|p| std::cmp::Reverse(p.bytes));
    list
  })
  .await
  .map_err(|e| format!("Reading the memory use failed: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_picked_folder_is_never_used_itself() {
    let ours = Path::new("E:/Videos").join(OWN_FOLDER).join("media_thumbs");
    assert_eq!(own_folder("E:/Videos", "media_thumbs"), ours);
    // Picking the cache folder again stays there
    assert_eq!(own_folder(&ours.to_string_lossy(), "media_thumbs"), ours);
  }

  #[cfg(target_os = "windows")]
  #[test]
  fn reads_the_memory_of_this_process() {
    assert!(win_instance_isolation::own_process_memory().iter().any(|(_, bytes)| *bytes > 100_000));
  }

  #[test]
  fn temp_files_of_other_programs_are_left_alone() {
    assert_eq!(temp_kind("StitchDVR_1.1.70_x64-setup.exe"), Some(TempKind::Installer));
    assert_eq!(temp_kind("stitchdvr-audio-cache"), Some(TempKind::Audio));
    assert_eq!(temp_kind("stitchdvr_whisper_12.wav"), Some(TempKind::Work));
    assert_eq!(temp_kind("stitchdvr-diagnostics"), None);
    assert_eq!(temp_kind("setup.exe"), None);
    assert_eq!(temp_kind("my stitching update.txt"), None);
  }

  #[test]
  fn moves_everything_finished_and_clears_only_the_cache() {
    let root = std::env::temp_dir().join(format!("stitch-storage-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    let (old, new) = (root.join("old"), root.join("new"));
    fs::create_dir_all(old.join("ab")).unwrap();
    fs::write(old.join("ab/1.jpg"), b"one").unwrap();
    fs::write(old.join("2.mp4"), b"two!").unwrap();
    fs::write(old.join(".tmp_3.mp4"), b"busy").unwrap();
    fs::write(old.join(steam_dash::CONFIG_FILE_NAME), b"{}").unwrap();

    let (mut moved, mut left) = (0, 0);
    move_contents(&old, &new, &mut moved, &mut left, &|_| {});
    assert_eq!((moved, left), (3, 1));
    assert_eq!(fs::read(new.join("ab/1.jpg")).unwrap(), b"one");
    assert!(old.join(".tmp_3.mp4").is_file() && !old.join("ab").exists());

    let mut freed = Tally::default();
    empty_dir(&new, &mut freed);
    assert_eq!((freed.bytes, freed.files), (7, 2));
    assert!(new.join(steam_dash::CONFIG_FILE_NAME).is_file());
    let _ = fs::remove_dir_all(&root);
  }
}
