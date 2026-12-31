//! Notices videos that are added to or removed from an album's folders while the Cinema view is
//! open. A check only asks each folder when it last changed, and lists the ones that did, so it is
//! cheap enough to repeat every few seconds.

use crate::{extension_lower, is_video_ext, modified_ms_from_meta, steam_dash, NativeMediaEntry};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

/// Some file systems (exFAT, some network shares) don't update a folder's time when a file is
/// added, so every folder is listed again now and then.
const LIST_ALL_EVERY: Duration = Duration::from_secs(60);
/// Listing everything may take at most this share of the time (1 in 20).
const LIST_ALL_REST_FACTOR: u32 = 20;
/// On the first check, only files this new are tested for still being copied.
const RECENT: Duration = Duration::from_secs(600);

struct FolderState {
  modified: Option<SystemTime>,
  videos: HashSet<String>,
  subfolders: Vec<PathBuf>,
}

#[derive(Default)]
struct AlbumWatch {
  folders: HashMap<PathBuf, FolderState>,
  /// Files that are still being written, with the album folder they belong to.
  busy: HashMap<PathBuf, PathBuf>,
  has_baseline: bool,
  last_listing: Option<Instant>,
  listing_took: Duration,
}

#[derive(serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AlbumFolderChanges {
  /// The first check of an album only learns what is there.
  is_first: bool,
  added: Vec<NativeMediaEntry>,
  has_removed: bool,
  /// Files that are still being copied. They are reported as added once they are complete.
  busy: Vec<String>,
  missing_roots: usize,
  folders: usize,
  took_ms: u64,
}

#[cfg(windows)]
fn is_being_written(path: &Path, meta: &fs::Metadata) -> bool {
  use std::os::windows::fs::OpenOptionsExt;
  const FILE_SHARE_READ: u32 = 1;
  const ERROR_SHARING_VIOLATION: i32 = 32;
  if meta.len() == 0 {
    return true;
  }
  // Refused while any program has the file open for writing.
  match fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(path) {
    Ok(_) => false,
    Err(e) => e.raw_os_error() == Some(ERROR_SHARING_VIOLATION),
  }
}

#[cfg(not(windows))]
fn is_being_written(_path: &Path, meta: &fs::Metadata) -> bool {
  meta.len() == 0 || is_newer_than(meta.modified().ok(), Duration::from_secs(3))
}

fn is_newer_than(time: Option<SystemTime>, age: Duration) -> bool {
  time.is_some_and(|t| SystemTime::now().duration_since(t).map_or(true, |passed| passed < age))
}

struct Listing {
  videos: HashMap<String, fs::Metadata>,
  subfolders: Vec<PathBuf>,
}

/// The videos and subfolders the album scan would find here; None if the folder can't be read.
fn list_folder(folder: &Path) -> Option<Listing> {
  let mut listing = Listing { videos: HashMap::new(), subfolders: Vec::new() };
  for entry in fs::read_dir(folder).ok()?.flatten() {
    let name = entry.file_name().to_string_lossy().to_string();
    if name.starts_with('$') || name.eq_ignore_ascii_case("System Volume Information") {
      continue;
    }
    // A Steam recording is one item made of many small files; the album's own scan handles those.
    if name.eq_ignore_ascii_case("session.mpd") {
      return Some(Listing { videos: HashMap::new(), subfolders: Vec::new() });
    }
    let Ok(meta) = entry.metadata() else { continue };
    if meta.is_dir() {
      listing.subfolders.push(entry.path());
    } else if meta.is_file()
      && is_video_ext(&extension_lower(Path::new(&name)))
      && !steam_dash::is_steam_dash_fragment_name(&name)
    {
      listing.videos.insert(name, meta);
    }
  }
  Some(listing)
}

fn media_entry(path: &Path, root: &Path, meta: &fs::Metadata) -> NativeMediaEntry {
  let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
  let root_name = root
    .file_name()
    .map(|n| n.to_string_lossy().to_string())
    .unwrap_or_else(|| root.to_string_lossy().replace('\\', "/").trim_end_matches('/').replace(':', ""));
  let inside = path
    .strip_prefix(root)
    .map(|p| p.to_string_lossy().replace('\\', "/"))
    .unwrap_or_else(|_| name.clone());
  NativeMediaEntry {
    path: path.to_string_lossy().to_string(),
    relative_path: if root_name.is_empty() { inside } else { format!("{root_name}/{inside}") },
    name,
    size: meta.len(),
    modified_ms: modified_ms_from_meta(meta),
    entry_type: None,
    steam_dash_folder: None,
    steam_dash_duration_sec: None,
    steam_dash_min_chunk: None,
    steam_dash_max_chunk: None,
    steam_dash_chunk_count: None,
    steam_dash_has_audio: None,
    steam_dash_app_id: None,
    steam_dash_kind: None,
    steam_dash_nominal_seg_sec: None,
  }
}

impl AlbumWatch {
  fn check(&mut self, paths: &[String], include_subfolders: bool) -> AlbumFolderChanges {
    let started = Instant::now();
    let is_first = !self.has_baseline;
    let mut changes = AlbumFolderChanges { is_first, ..Default::default() };
    let must_list_all = self.last_listing.map_or(true, |at| {
      at.elapsed() >= LIST_ALL_EVERY.max(self.listing_took * LIST_ALL_REST_FACTOR)
    });

    for (path, root) in std::mem::take(&mut self.busy) {
      let Ok(meta) = fs::metadata(&path) else { continue };
      if is_being_written(&path, &meta) {
        self.busy.insert(path, root);
      } else {
        changes.added.push(media_entry(&path, &root, &meta));
      }
    }

    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut missing: Vec<PathBuf> = Vec::new();
    for raw in paths {
      let root = PathBuf::from(raw.trim());
      if raw.trim().is_empty() || root.is_file() {
        continue;
      }
      if !root.is_dir() {
        // An unplugged drive is not the same as deleted files.
        missing.push(root);
        continue;
      }
      let mut stack = vec![root.clone()];
      while let Some(folder) = stack.pop() {
        if !seen.insert(folder.clone()) {
          continue;
        }
        let modified = fs::metadata(&folder).and_then(|m| m.modified()).ok();
        let known = self.folders.get(&folder);
        if let Some(known) = known {
          if !must_list_all && modified.is_some() && known.modified == modified {
            stack.extend(known.subfolders.iter().cloned());
            continue;
          }
        }
        let Some(listing) = list_folder(&folder) else {
          if let Some(known) = known {
            stack.extend(known.subfolders.iter().cloned());
          }
          continue;
        };
        if let Some(known) = known {
          changes.has_removed |= known.videos.iter().any(|name| !listing.videos.contains_key(name));
        }
        for (name, meta) in &listing.videos {
          let is_new = known.map_or(true, |k| !k.videos.contains(name));
          let is_recent = !is_first
            || is_newer_than(meta.modified().ok(), RECENT)
            || is_newer_than(meta.created().ok(), RECENT);
          if !is_new || !is_recent {
            continue;
          }
          let path = folder.join(name);
          if is_being_written(&path, meta) {
            self.busy.insert(path, root.clone());
          } else if !is_first {
            changes.added.push(media_entry(&path, &root, meta));
          }
        }
        let subfolders = if include_subfolders { listing.subfolders } else { Vec::new() };
        stack.extend(subfolders.iter().cloned());
        self.folders.insert(
          folder,
          FolderState { modified, videos: listing.videos.into_keys().collect(), subfolders },
        );
      }
    }

    self.folders.retain(|folder, state| {
      if seen.contains(folder) || missing.iter().any(|root| folder.starts_with(root)) {
        return true;
      }
      changes.has_removed |= !state.videos.is_empty();
      false
    });
    if must_list_all {
      self.last_listing = Some(Instant::now());
      self.listing_took = started.elapsed();
    }
    self.has_baseline = true;
    changes.busy = self.busy.keys().map(|p| p.to_string_lossy().to_string()).collect();
    changes.missing_roots = missing.len();
    changes.folders = seen.len();
    changes.took_ms = started.elapsed().as_millis() as u64;
    changes
  }
}

/// The album being watched. Only one is on screen at a time.
static WATCHED: Mutex<Option<(String, AlbumWatch)>> = Mutex::new(None);

/// What changed in these folders since the previous call for the same album.
#[tauri::command]
pub async fn check_album_folders(
  album_id: String,
  paths: Vec<String>,
  include_subfolders: bool,
) -> Result<AlbumFolderChanges, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let key = format!("{album_id}|{include_subfolders}|{}", paths.join("|"));
    let mut watched = WATCHED.lock().unwrap_or_else(|e| e.into_inner());
    if watched.as_ref().map_or(true, |(current, _)| *current != key) {
      *watched = Some((key, AlbumWatch::default()));
    }
    match watched.as_mut() {
      Some((_, watch)) => watch.check(&paths, include_subfolders),
      None => AlbumFolderChanges::default(),
    }
  })
  .await
  .map_err(|e| format!("Folder check failed: {e}"))
}

#[derive(serde::Deserialize)]
pub struct PosterQuery {
  /// A picture named after this file is its own.
  file: String,
  /// Folders whose general pictures, such as poster.jpg, belong to it as well.
  folders: Vec<String>,
}

const PICTURE_EXTS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];
const FOLDER_PICTURES: [&str; 5] = ["poster", "folder", "cover", "movie", "show"];

/// The poster picture saved beside each video, as media libraries and downloads often have.
#[tauri::command]
pub async fn find_posters(queries: Vec<PosterQuery>) -> Result<Vec<Option<String>>, String> {
  tauri::async_runtime::spawn_blocking(move || queries.iter().map(find_poster).collect())
    .await
    .map_err(|e| format!("Poster search failed: {e}"))
}

fn find_poster(query: &PosterQuery) -> Option<String> {
  let file = Path::new(&query.file);
  let stem = file.file_stem()?.to_string_lossy().to_string();
  let own = [format!("{stem}-poster"), stem].map(|name| (file.parent().map(PathBuf::from), name));
  let general = query.folders.iter().flat_map(|folder| {
    FOLDER_PICTURES.iter().map(move |name| (Some(PathBuf::from(folder)), name.to_string()))
  });
  own.into_iter().chain(general).find_map(|(folder, name)| {
    let folder = folder?;
    PICTURE_EXTS
      .iter()
      .map(|ext| folder.join(format!("{name}.{ext}")))
      .find(|path| path.is_file())
      .map(|path| path.to_string_lossy().to_string())
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  struct TempFolder(PathBuf);
  impl TempFolder {
    fn new(name: &str) -> Self {
      let path = std::env::temp_dir().join(format!("stitch-watch-{name}-{}", std::process::id()));
      let _ = fs::remove_dir_all(&path);
      fs::create_dir_all(&path).unwrap();
      Self(path)
    }
    fn write(&self, name: &str, age_sec: u64) {
      let path = self.0.join(name);
      fs::create_dir_all(path.parent().unwrap()).unwrap();
      fs::write(&path, b"video").unwrap();
      let time = SystemTime::now() - Duration::from_secs(age_sec);
      fs::File::options().write(true).open(&path).unwrap().set_modified(time).unwrap();
    }
    fn paths(&self) -> Vec<String> {
      vec![self.0.to_string_lossy().to_string()]
    }
  }
  impl Drop for TempFolder {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  fn names(changes: &AlbumFolderChanges) -> Vec<String> {
    let mut names: Vec<String> = changes.added.iter().map(|e| e.name.clone()).collect();
    names.sort();
    names
  }

  #[test]
  fn reports_new_files_and_new_folders_once() {
    let dir = TempFolder::new("added");
    dir.write("Show/S01E01.mkv", 5000);
    let mut watch = AlbumWatch::default();
    let first = watch.check(&dir.paths(), true);
    assert!(first.is_first && first.added.is_empty() && !first.has_removed);

    dir.write("Show/S01E02.mkv", 100);
    dir.write("Movies/New Film (2024)/film.mkv", 100);
    dir.write("Movies/notes.txt", 100);
    let second = watch.check(&dir.paths(), true);
    assert_eq!(names(&second), ["S01E02.mkv", "film.mkv"]);
    let film = second.added.iter().find(|e| e.name == "film.mkv").unwrap();
    assert!(film.relative_path.ends_with("/Movies/New Film (2024)/film.mkv"));
    assert!(names(&watch.check(&dir.paths(), true)).is_empty());
  }

  #[cfg(not(windows))]
  #[test]
  fn waits_for_a_file_that_is_still_being_copied() {
    let dir = TempFolder::new("busy");
    let mut watch = AlbumWatch::default();
    watch.check(&dir.paths(), true);
    dir.write("film.mkv", 0);
    let during = watch.check(&dir.paths(), true);
    assert!(during.added.is_empty());
    assert_eq!(during.busy.len(), 1);
    dir.write("film.mkv", 60);
    let after = watch.check(&dir.paths(), true);
    assert_eq!(names(&after), ["film.mkv"]);
    assert!(after.busy.is_empty());
  }

  #[test]
  fn an_unplugged_drive_is_not_a_removal() {
    let dir = TempFolder::new("removed");
    dir.write("a/one.mkv", 5000);
    dir.write("a/two.mkv", 5000);
    let mut watch = AlbumWatch::default();
    watch.check(&dir.paths(), true);

    let away = dir.0.with_extension("away");
    fs::rename(&dir.0, &away).unwrap();
    let gone = watch.check(&dir.paths(), true);
    fs::rename(&away, &dir.0).unwrap();
    assert!(!gone.has_removed);
    assert_eq!(gone.missing_roots, 1);
    let back = watch.check(&dir.paths(), true);
    assert!(!back.has_removed && back.added.is_empty());

    fs::remove_file(dir.0.join("a/one.mkv")).unwrap();
    assert!(watch.check(&dir.paths(), true).has_removed);
    fs::remove_dir_all(dir.0.join("a")).unwrap();
    assert!(watch.check(&dir.paths(), true).has_removed);
  }

  #[test]
  fn finds_the_picture_beside_a_video() {
    let dir = TempFolder::new("poster");
    for name in ["Film.mkv", "Other.mkv", "Film-poster.jpg", "Show/poster.png", "Show/Season 1/e1.mkv"] {
      dir.write(name, 5000);
    }
    let find = |file: &str, folders: &[&str]| {
      find_poster(&PosterQuery {
        file: dir.0.join(file).to_string_lossy().to_string(),
        folders: folders.iter().map(|f| dir.0.join(f).to_string_lossy().to_string()).collect(),
      })
      .map(|p| Path::new(&p).file_name().unwrap().to_string_lossy().to_string())
    };
    assert_eq!(find("Film.mkv", &[]).as_deref(), Some("Film-poster.jpg"));
    assert_eq!(find("Other.mkv", &[]), None);
    assert_eq!(find("Show/Season 1/e1.mkv", &["Show/Season 1", "Show"]).as_deref(), Some("poster.png"));
  }
}
