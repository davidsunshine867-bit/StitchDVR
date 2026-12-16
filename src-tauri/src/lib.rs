use serde::Serialize;
use std::collections::{HashSet, hash_map::DefaultHasher};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{Emitter, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDriveInfo {
  pub letter: String,
  pub root_path: String,
  pub label: String,
  pub drive_type: String,
  pub is_removable: bool,
  pub is_accessible: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
  pub name: String,
  pub path: String,
  pub is_dir: bool,
  pub size: u64,
  pub modified_ms: u64,
  pub media_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMediaEntry {
  pub path: String,
  pub relative_path: String,
  pub name: String,
  pub size: u64,
  pub modified_ms: u64,
}

static ACTIVE_LIQUIDFLOW_JOB_GEN: AtomicU64 = AtomicU64::new(0);
static ACTIVE_RIFE_EXPORT_GEN: AtomicU64 = AtomicU64::new(0);
static ACTIVE_CACHE_WORK_NAMES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
static ACTIVE_PLAYBACK_MP4_NAME: OnceLock<Mutex<Option<String>>> = OnceLock::new();
static PLAYBACK_POWER_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static PLAYBACK_FULLSCREEN_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static EXEC_STATE_SENDER: OnceLock<Mutex<std::sync::mpsc::Sender<bool>>> = OnceLock::new();

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InterpolationProgress {
  source_path: String,
  target_fps: u32,
  source_fps: f64,
  duration_sec: f64,
  stage: String,
  percent: u8,
  frames_done: u64,
  frames_total: u64,
  gen_fps: f64,
  message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RifeExportProgress {
  source_path: String,
  output_path: String,
  target_fps: u32,
  source_fps: f64,
  duration_sec: f64,
  stage: String,
  percent: u8,
  frames_done: u64,
  frames_total: u64,
  gen_fps: f64,
  message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RifeExportResult {
  output_path: String,
  source_fps: f64,
  target_fps: u32,
  frames_generated: u64,
  encoder_used: String,
  elapsed_ms: u64,
  reused_cache: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClearInterpolatedCacheResult {
  deleted_files: u64,
  freed_bytes: u64,
  skipped_active: u64,
  cache_dir: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LiquidFlowCacheStats {
  cache_dir: String,
  default_cache_dir: String,
  is_custom_dir: bool,
  rife_videos_dir: String,
  rife_videos_bytes: u64,
  rife_videos_count: u64,
  used_bytes: u64,
  active_bytes: u64,
  clearable_bytes: u64,
  file_count: u64,
  active_work_dirs: u64,
  free_bytes: Option<u64>,
  total_bytes: Option<u64>,
  has_active_job: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LiquidFlowSelfTestResult {
  ok: bool,
  ffmpeg_found: bool,
  ffmpeg_path: String,
  rife_found: bool,
  rife_path: String,
  model_dir: String,
  model_files_ok: bool,
  vulkan_device: String,
  hw_encoders: Vec<String>,
  synth_fps: f64,
  elapsed_ms: u64,
  summary: String,
  logs: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VideoFileProbeInfo {
  duration_sec: f64,
  source_fps: f64,
  file_size_bytes: u64,
}

fn extension_lower(path: &Path) -> String {
  path
    .extension()
    .and_then(|e| e.to_str())
    .map(|e| e.to_ascii_lowercase())
    .unwrap_or_default()
}

fn is_photo_ext(ext: &str) -> bool {
  matches!(
    ext,
    "jpg" | "jpeg" | "png" | "heic" | "gif" | "webp" | "bmp" | "tiff" | "tif" | "avif" | "svg"
  )
}

fn is_video_ext(ext: &str) -> bool {
  matches!(ext, "mp4" | "webm" | "mov" | "avi" | "mkv" | "m4s" | "m4v")
}

fn modified_ms_from_meta(meta: &fs::Metadata) -> u64 {
  meta
    .modified()
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

#[cfg(target_os = "windows")]
unsafe extern "system" {
  fn SetThreadErrorMode(dwNewMode: u32, lpOldMode: *mut u32) -> i32;
  fn GetLogicalDrives() -> u32;
  fn GetDriveTypeW(lpRootPathName: *const u16) -> u32;
  fn GetVolumeInformationW(
    lpRootPathName: *const u16,
    lpVolumeNameBuffer: *mut u16,
    nVolumeNameSize: u32,
    lpVolumeSerialNumber: *mut u32,
    lpMaximumComponentLength: *mut u32,
    lpFileSystemFlags: *mut u32,
    lpFileSystemNameBuffer: *mut u16,
    nFileSystemNameSize: u32,
  ) -> i32;
  fn GetDiskFreeSpaceExW(
    lpDirectoryName: *const u16,
    lpFreeBytesAvailableToCaller: *mut u64,
    lpTotalNumberOfBytes: *mut u64,
    lpTotalNumberOfFreeBytes: *mut u64,
  ) -> i32;
}

#[cfg(target_os = "windows")]
fn enumerate_windows_drives() -> Vec<SystemDriveInfo> {
  let mut drives = Vec::new();
  unsafe {
    let mut prev_mode: u32 = 0;
    SetThreadErrorMode(1, &mut prev_mode);
    let mask = GetLogicalDrives();

    for bit in 0..26u8 {
      if (mask & (1u32 << bit)) == 0 {
        continue;
      }
      let letter_char = (b'A' + bit) as char;
      let root_path = format!("{}:\\", letter_char);
      let mut wide_root: Vec<u16> = root_path.encode_utf16().collect();
      wide_root.push(0);

      let dt = GetDriveTypeW(wide_root.as_ptr());
      // 0 = Unknown, 1 = NoRootDir
      if dt <= 1 {
        continue;
      }

      let (drive_type, is_removable) = match dt {
        2 => ("Removable", true),
        3 => ("Fixed", false),
        4 => ("Network", false),
        5 => ("Optical", true),
        6 => ("RAM Disk", false),
        _ => ("Drive", false),
      };

      let mut vol_name_buf = [0u16; 261];
      let ok_vol = GetVolumeInformationW(
        wide_root.as_ptr(),
        vol_name_buf.as_mut_ptr(),
        vol_name_buf.len() as u32,
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        0,
      );

      let label = if ok_vol != 0 {
        let len = vol_name_buf
          .iter()
          .position(|&c| c == 0)
          .unwrap_or(vol_name_buf.len());
        String::from_utf16_lossy(&vol_name_buf[..len])
      } else {
        String::new()
      };

      let is_accessible = fs::read_dir(&root_path).is_ok();
      if !is_accessible {
        continue;
      }

      drives.push(SystemDriveInfo {
        letter: letter_char.to_string(),
        root_path,
        label,
        drive_type: drive_type.to_string(),
        is_removable,
        is_accessible,
      });
    }

    SetThreadErrorMode(prev_mode, std::ptr::null_mut());
  }
  drives
}

#[cfg(not(target_os = "windows"))]
fn enumerate_windows_drives() -> Vec<SystemDriveInfo> {
  vec![SystemDriveInfo {
    letter: "/".to_string(),
    root_path: "/".to_string(),
    label: "Root".to_string(),
    drive_type: "Fixed".to_string(),
    is_removable: false,
    is_accessible: true,
  }]
}

#[tauri::command]
fn list_system_drives() -> Vec<SystemDriveInfo> {
  enumerate_windows_drives()
}

#[tauri::command]
fn list_directory_entries(path: String) -> Result<Vec<DirEntryInfo>, String> {
  let target = Path::new(&path);
  let read_dir = fs::read_dir(target).map_err(|e| format!("Cannot open {}: {}", path, e))?;

  let mut entries = Vec::new();
  for item in read_dir.flatten() {
    let entry_path = item.path();
    let name = item.file_name().to_string_lossy().to_string();
    if name.starts_with('$') || name.eq_ignore_ascii_case("System Volume Information") {
      continue;
    }

    let Ok(meta) = item.metadata() else {
      continue;
    };

    let is_dir = meta.is_dir();
    if is_dir {
      entries.push(DirEntryInfo {
        name,
        path: entry_path.to_string_lossy().to_string(),
        is_dir: true,
        size: 0,
        modified_ms: modified_ms_from_meta(&meta),
        media_type: "folder".to_string(),
      });
    } else if meta.is_file() {
      let ext = extension_lower(&entry_path);
      let media_type = if is_photo_ext(&ext) {
        "photo"
      } else if is_video_ext(&ext) {
        "video"
      } else {
        continue;
      };
      entries.push(DirEntryInfo {
        name,
        path: entry_path.to_string_lossy().to_string(),
        is_dir: false,
        size: meta.len(),
        modified_ms: modified_ms_from_meta(&meta),
        media_type: media_type.to_string(),
      });
    }
  }

  entries.sort_by(|a, b| {
    b.is_dir
      .cmp(&a.is_dir)
      .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
  });

  Ok(entries)
}

#[tauri::command]
fn scan_native_paths(
  paths: Vec<String>,
  include_photos: bool,
  include_videos: bool,
  include_subfolders: bool,
) -> Result<Vec<NativeMediaEntry>, String> {
  let mut results = Vec::new();

  for raw_path in paths {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
      continue;
    }
    let root = PathBuf::from(trimmed);
    let Ok(root_meta) = fs::metadata(&root) else {
      continue;
    };

    if root_meta.is_file() {
      let ext = extension_lower(&root);
      let is_pic = include_photos && is_photo_ext(&ext);
      let is_vid = include_videos && is_video_ext(&ext);
      if is_pic || is_vid {
        let name = root
          .file_name()
          .and_then(|n| n.to_str())
          .unwrap_or("file")
          .to_string();
        let parent_name = root
          .parent()
          .and_then(|p| p.file_name())
          .and_then(|n| n.to_str())
          .unwrap_or("");
        let relative_path = if parent_name.is_empty() {
          name.clone()
        } else {
          format!("{}/{}", parent_name, name)
        };
        results.push(NativeMediaEntry {
          path: root.to_string_lossy().to_string(),
          relative_path,
          name,
          size: root_meta.len(),
          modified_ms: modified_ms_from_meta(&root_meta),
        });
      }
      continue;
    }

    if !root_meta.is_dir() {
      continue;
    }

    let root_folder_name = root
      .file_name()
      .and_then(|n| n.to_str())
      .map(|s| s.to_string())
      .unwrap_or_else(|| {
        trimmed
          .replace('\\', "/")
          .trim_end_matches('/')
          .replace(':', "")
      });

    // Stack of (directory_path, is_root_dir)
    let mut stack: Vec<(PathBuf, bool)> = vec![(root.clone(), true)];
    while let Some((dir_path, is_root)) = stack.pop() {
      let Ok(rd) = fs::read_dir(&dir_path) else {
        continue;
      };
      for entry in rd.flatten() {
        let entry_path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('$') || file_name.eq_ignore_ascii_case("System Volume Information") {
          continue;
        }
        let Ok(meta) = entry.metadata() else {
          continue;
        };
        if meta.is_dir() {
          if include_subfolders || is_root {
            if include_subfolders {
              stack.push((entry_path, false));
            }
          }
        } else if meta.is_file() {
          let ext = extension_lower(&entry_path);
          let is_pic = include_photos && is_photo_ext(&ext);
          let is_vid = include_videos && is_video_ext(&ext);
          if !(is_pic || is_vid) {
            continue;
          }

          let rel_from_root = entry_path
            .strip_prefix(&root)
            .ok()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| file_name.clone());

          let relative_path = if root_folder_name.is_empty() {
            rel_from_root
          } else {
            format!("{}/{}", root_folder_name, rel_from_root)
          };

          results.push(NativeMediaEntry {
            path: entry_path.to_string_lossy().to_string(),
            relative_path,
            name: file_name,
            size: meta.len(),
            modified_ms: modified_ms_from_meta(&meta),
          });
        }
      }
    }
  }

  Ok(results)
}

#[tauri::command]
fn read_native_file_slice(path: String, start: u64, end: u64) -> Result<tauri::ipc::Response, String> {
  if end <= start {
    return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
  }
  let mut file = fs::File::open(&path).map_err(|e| format!("Failed to open {}: {}", path, e))?;
  let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);
  if start >= file_len {
    return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
  }
  let clamped_end = end.min(file_len);
  let to_read = clamped_end.saturating_sub(start).min(32 * 1024 * 1024) as usize;
  if to_read == 0 {
    return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
  }
  file
    .seek(SeekFrom::Start(start))
    .map_err(|e| format!("Seek error {}: {}", path, e))?;

  let mut buf = vec![0u8; to_read];
  let mut total = 0usize;
  while total < to_read {
    match file.read(&mut buf[total..]) {
      Ok(0) => break,
      Ok(n) => total += n,
      Err(e) => return Err(format!("Read error {}: {}", path, e)),
    }
  }
  buf.truncate(total);
  Ok(tauri::ipc::Response::new(buf))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopNativeProbeResult {
  pub os: String,
  pub webview2_args_applied: Option<String>,
  pub persisted_gpu_mode: Option<String>,
  pub ffmpeg_sidecar_available: bool,
  pub ffmpeg_hw_accels: Vec<String>,
  pub recommended_restart_mode: Option<String>,
}

fn gpu_mode_config_path() -> Option<PathBuf> {
  #[cfg(target_os = "windows")]
  {
    let base = std::env::var_os("LOCALAPPDATA")?;
    return Some(PathBuf::from(base).join("com.ds867.stitchdvr").join("gpu_mode.txt"));
  }
  #[cfg(not(target_os = "windows"))]
  {
    let base = std::env::var_os("XDG_CONFIG_HOME")
      .map(PathBuf::from)
      .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("com.ds867.stitchdvr").join("gpu_mode.txt"))
  }
}

fn read_persisted_gpu_mode() -> Option<String> {
  let path = gpu_mode_config_path()?;
  let raw = fs::read_to_string(path).ok()?;
  let trimmed = raw.trim().to_ascii_lowercase();
  match trimmed.as_str() {
    "auto" | "hardware" | "software" => Some(trimmed),
    _ => None,
  }
}

fn cache_entry_key(name: &str) -> String {
  name.trim().to_ascii_lowercase()
}

fn active_work_names_set() -> &'static Mutex<HashSet<String>> {
  ACTIVE_CACHE_WORK_NAMES.get_or_init(|| Mutex::new(HashSet::new()))
}

fn active_playback_mp4_lock() -> &'static Mutex<Option<String>> {
  ACTIVE_PLAYBACK_MP4_NAME.get_or_init(|| Mutex::new(None))
}

struct ActiveCacheEntryGuard {
  keys: Vec<String>,
}

impl ActiveCacheEntryGuard {
  fn new(names: &[String]) -> Self {
    let keys: Vec<String> = names.iter().map(|n| cache_entry_key(n)).collect();
    if let Ok(mut set) = active_work_names_set().lock() {
      for k in &keys {
        set.insert(k.clone());
      }
    }
    Self { keys }
  }
}

impl Drop for ActiveCacheEntryGuard {
  fn drop(&mut self) {
    if let Ok(mut set) = active_work_names_set().lock() {
      for k in &self.keys {
        set.remove(k);
      }
    }
  }
}

fn set_active_playback_mp4(name: Option<&str>) {
  if let Ok(mut guard) = active_playback_mp4_lock().lock() {
    *guard = name.map(cache_entry_key);
  }
}

fn is_cache_entry_active(name: &str) -> bool {
  let key = cache_entry_key(name);
  if let Ok(set) = active_work_names_set().lock() {
    if set.contains(&key) {
      return true;
    }
  }
  if let Ok(guard) = active_playback_mp4_lock().lock() {
    if guard.as_deref() == Some(key.as_str()) {
      return true;
    }
  }
  false
}

fn has_any_active_cache_job() -> bool {
  active_work_names_set()
    .lock()
    .map(|set| !set.is_empty())
    .unwrap_or(false)
}

fn liquidflow_cache_config_path() -> Option<PathBuf> {
  #[cfg(target_os = "windows")]
  {
    let base = std::env::var_os("LOCALAPPDATA")?;
    return Some(
      PathBuf::from(base)
        .join("com.ds867.stitchdvr")
        .join("liquidflow_cache_dir.txt"),
    );
  }
  #[cfg(not(target_os = "windows"))]
  {
    let base = std::env::var_os("XDG_CONFIG_HOME")
      .map(PathBuf::from)
      .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("com.ds867.stitchdvr").join("liquidflow_cache_dir.txt"))
  }
}

fn read_persisted_cache_dir() -> Option<PathBuf> {
  let path = liquidflow_cache_config_path()?;
  let raw = fs::read_to_string(path).ok()?;
  let trimmed = normalize_win_cli_str(raw.trim());
  if trimmed.is_empty() {
    None
  } else {
    Some(normalize_win_pathbuf(PathBuf::from(trimmed)))
  }
}

fn default_rife_cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let base = app
    .path()
    .app_cache_dir()
    .map_err(|e| format!("Failed to resolve app cache dir: {e}"))?;
  Ok(normalize_win_pathbuf(base.join("rife_interpolated")))
}

fn resolve_rife_cache_dir(app: &tauri::AppHandle) -> Result<(PathBuf, bool, PathBuf), String> {
  let default_dir = default_rife_cache_dir(app)?;
  if let Some(custom_dir) = read_persisted_cache_dir() {
    if fs::create_dir_all(&custom_dir).is_ok() {
      return Ok((custom_dir, true, default_dir));
    }
  }
  Ok((default_dir.clone(), false, default_dir))
}

fn default_rife_videos_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let default_cache = default_rife_cache_dir(app)?;
  if let Some(parent) = default_cache.parent() {
    return Ok(normalize_win_pathbuf(parent.join("rife_videos")));
  }
  let base = app
    .path()
    .app_local_data_dir()
    .map_err(|e| format!("Failed to resolve app local data dir: {e}"))?;
  Ok(normalize_win_pathbuf(base.join("rife_videos")))
}

fn resolve_rife_videos_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let default_videos = default_rife_videos_dir(app)?;
  if let Some(custom_dir) = read_persisted_cache_dir() {
    let sibling = if let Some(parent) = custom_dir.parent().filter(|p| !p.as_os_str().is_empty()) {
      parent.join("rife_videos")
    } else {
      custom_dir.join("rife_videos")
    };
    let clean_sibling = normalize_win_pathbuf(sibling);
    if fs::create_dir_all(&clean_sibling).is_ok() {
      return Ok(clean_sibling);
    }
  }
  let _ = fs::create_dir_all(&default_videos);
  Ok(default_videos)
}

fn get_disk_space_for_path(path: &Path) -> (Option<u64>, Option<u64>) {
  let mut probe = normalize_win_pathbuf(path.to_path_buf());
  while !probe.exists() {
    let Some(parent) = probe.parent() else {
      break;
    };
    if parent == probe {
      break;
    }
    probe = parent.to_path_buf();
  }

  #[cfg(target_os = "windows")]
  {
    let probe_str = normalize_win_path_str(&probe);
    let target_str = if probe_str.ends_with('\\') {
      probe_str
    } else {
      format!("{probe_str}\\")
    };
    let mut wide: Vec<u16> = target_str.encode_utf16().collect();
    wide.push(0);
    let mut free_avail: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut total_free: u64 = 0;
    let ok = unsafe {
      GetDiskFreeSpaceExW(
        wide.as_ptr(),
        &mut free_avail,
        &mut total_bytes,
        &mut total_free,
      )
    };
    if ok != 0 {
      return (Some(free_avail), Some(total_bytes));
    }
    (None, None)
  }

  #[cfg(not(target_os = "windows"))]
  {
    let out = Command::new("df").arg("-k").arg(&probe).output().ok();
    if let Some(res) = out {
      if res.status.success() {
        let text = String::from_utf8_lossy(&res.stdout);
        if let Some(line) = text.lines().nth(1) {
          let cols: Vec<&str> = line.split_whitespace().collect();
          if cols.len() >= 4 {
            let total = cols[1].parse::<u64>().ok().map(|kb| kb * 1024);
            let avail = cols[3].parse::<u64>().ok().map(|kb| kb * 1024);
            return (avail, total);
          }
        }
      }
    }
    (None, None)
  }
}

fn count_dir_bytes_and_files(path: &Path) -> (u64, u64) {
  let mut bytes: u64 = 0;
  let mut files: u64 = 0;
  let Ok(entries) = fs::read_dir(path) else {
    return (0, 0);
  };
  for entry in entries.flatten() {
    let p = entry.path();
    if let Ok(meta) = entry.metadata() {
      if meta.is_file() {
        bytes = bytes.saturating_add(meta.len());
        files = files.saturating_add(1);
      } else if meta.is_dir() {
        let (sub_b, sub_f) = count_dir_bytes_and_files(&p);
        bytes = bytes.saturating_add(sub_b);
        files = files.saturating_add(sub_f);
      }
    }
  }
  (bytes, files)
}

fn measure_rife_cache_usage(cache_root: &Path) -> (u64, u64, u64, u64, u64) {
  let mut used_bytes: u64 = 0;
  let mut active_bytes: u64 = 0;
  let mut clearable_bytes: u64 = 0;
  let mut file_count: u64 = 0;
  let mut active_work_dirs: u64 = 0;

  let Ok(entries) = fs::read_dir(cache_root) else {
    return (0, 0, 0, 0, 0);
  };

  for entry in entries.flatten() {
    let p = entry.path();
    let name = entry.file_name().to_string_lossy().to_string();
    if name.eq_ignore_ascii_case("rife_videos") {
      continue;
    }
    let is_active = is_cache_entry_active(&name);
    let Ok(meta) = entry.metadata() else {
      continue;
    };
    if meta.is_file() {
      let sz = meta.len();
      used_bytes = used_bytes.saturating_add(sz);
      file_count = file_count.saturating_add(1);
      if is_active {
        active_bytes = active_bytes.saturating_add(sz);
      } else {
        clearable_bytes = clearable_bytes.saturating_add(sz);
      }
    } else if meta.is_dir() {
      let (sub_b, sub_f) = count_dir_bytes_and_files(&p);
      used_bytes = used_bytes.saturating_add(sub_b);
      file_count = file_count.saturating_add(sub_f);
      if is_active {
        active_bytes = active_bytes.saturating_add(sub_b);
        active_work_dirs = active_work_dirs.saturating_add(1);
      } else {
        clearable_bytes = clearable_bytes.saturating_add(sub_b);
      }
    }
  }

  (used_bytes, active_bytes, clearable_bytes, file_count, active_work_dirs)
}

fn cleanup_rife_cache_dir(cache_root: &Path, preserve_active: bool) -> (u64, u64, u64) {
  if !cache_root.exists() {
    return (0, 0, 0);
  }
  let Ok(entries) = fs::read_dir(cache_root) else {
    return (0, 0, 0);
  };

  let mut deleted_files: u64 = 0;
  let mut freed_bytes: u64 = 0;
  let mut skipped_active: u64 = 0;

  for entry in entries.flatten() {
    let p = entry.path();
    let name = entry.file_name().to_string_lossy().to_string();
    // Persistent RIFE videos folder is NEVER deleted automatically during cache cleanup
    if name.eq_ignore_ascii_case("rife_videos") {
      continue;
    }
    if preserve_active && is_cache_entry_active(&name) {
      skipped_active = skipped_active.saturating_add(1);
      continue;
    }
    if p.is_file() {
      let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
      if fs::remove_file(&p).is_ok() {
        deleted_files = deleted_files.saturating_add(1);
        freed_bytes = freed_bytes.saturating_add(sz);
      }
    } else if p.is_dir() {
      let (sub_b, sub_f) = count_dir_bytes_and_files(&p);
      if fs::remove_dir_all(&p).is_ok() {
        deleted_files = deleted_files.saturating_add(sub_f.max(1));
        freed_bytes = freed_bytes.saturating_add(sub_b);
      }
    }
  }

  (deleted_files, freed_bytes, skipped_active)
}

fn cleanup_all_rife_caches_lifecycle(app: &tauri::AppHandle) {
  let mut dirs: Vec<PathBuf> = Vec::new();
  if let Ok(def_dir) = default_rife_cache_dir(app) {
    dirs.push(def_dir);
  }
  if let Some(custom_dir) = read_persisted_cache_dir() {
    if !dirs.iter().any(|d| normalize_win_path_str(d).eq_ignore_ascii_case(&normalize_win_path_str(&custom_dir))) {
      dirs.push(custom_dir);
    }
  }
  if let Ok(app_cache) = app.path().app_cache_dir() {
    let legacy_selftest = normalize_win_pathbuf(app_cache.join("rife_selftest"));
    if legacy_selftest.exists() {
      let _ = fs::remove_dir_all(&legacy_selftest);
    }
  }
  for dir in dirs {
    let _ = cleanup_rife_cache_dir(&dir, false);
  }
}

fn build_cache_stats_snapshot(app: &tauri::AppHandle) -> Result<LiquidFlowCacheStats, String> {
  let (cache_root, is_custom_dir, default_dir) = resolve_rife_cache_dir(app)?;
  let _ = fs::create_dir_all(&cache_root);
  let rife_videos_dir = resolve_rife_videos_dir(app)?;
  let _ = fs::create_dir_all(&rife_videos_dir);
  let (rife_videos_bytes, rife_videos_count) = count_dir_bytes_and_files(&rife_videos_dir);
  let (used_bytes, active_bytes, clearable_bytes, file_count, active_work_dirs) =
    measure_rife_cache_usage(&cache_root);
  let (free_bytes, total_bytes) = get_disk_space_for_path(&cache_root);
  Ok(LiquidFlowCacheStats {
    cache_dir: normalize_win_path_str(&cache_root),
    default_cache_dir: normalize_win_path_str(&default_dir),
    is_custom_dir,
    rife_videos_dir: normalize_win_path_str(&rife_videos_dir),
    rife_videos_bytes,
    rife_videos_count,
    used_bytes,
    active_bytes,
    clearable_bytes,
    file_count,
    active_work_dirs,
    free_bytes,
    total_bytes,
    has_active_job: has_any_active_cache_job(),
  })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackPowerPriorityStatus {
  pub supported: bool,
  pub active: bool,
  pub fullscreen: bool,
  pub priority_class: String,
  pub eco_qos_disabled: bool,
  pub display_wake_lock: bool,
}

#[cfg(target_os = "windows")]
fn ensure_windows_execution_state_thread(keep_awake: bool) {
  let sender_lock = EXEC_STATE_SENDER.get_or_init(|| {
    let (tx, rx) = std::sync::mpsc::channel::<bool>();
    let _ = std::thread::Builder::new()
      .name("stitch-exec-state".to_string())
      .spawn(move || {
        #[link(name = "kernel32")]
        unsafe extern "system" {
          fn SetThreadExecutionState(es_flags: u32) -> u32;
        }
        const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
        const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
        const ES_CONTINUOUS: u32 = 0x8000_0000;

        let mut current_awake = false;
        while let Ok(next_awake) = rx.recv() {
          // Coalesce bursty updates in the channel
          let mut desired = next_awake;
          while let Ok(more) = rx.try_recv() {
            desired = more;
          }
          if desired != current_awake || desired {
            current_awake = desired;
            let flags = if desired {
              ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
            } else {
              ES_CONTINUOUS
            };
            unsafe {
              SetThreadExecutionState(flags);
            }
          }
        }
      });
    Mutex::new(tx)
  });

  if let Ok(tx) = sender_lock.lock() {
    let _ = tx.send(keep_awake);
  }
}

fn apply_native_playback_power_state(active: bool, fullscreen: bool) -> PlaybackPowerPriorityStatus {
  PLAYBACK_POWER_ACTIVE.store(active, Ordering::SeqCst);
  PLAYBACK_FULLSCREEN_ACTIVE.store(fullscreen, Ordering::SeqCst);

  #[cfg(target_os = "windows")]
  {
    #[repr(C)]
    struct ProcessPowerThrottlingState {
      version: u32,
      control_mask: u32,
      state_mask: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
      fn GetCurrentProcess() -> *mut std::ffi::c_void;
      fn SetPriorityClass(h_process: *mut std::ffi::c_void, dw_priority_class: u32) -> i32;
      fn SetProcessInformation(
        h_process: *mut std::ffi::c_void,
        process_information_class: i32,
        process_information: *const std::ffi::c_void,
        process_information_size: u32,
      ) -> i32;
    }

    const PROCESS_POWER_THROTTLING: i32 = 4;
    const PROCESS_POWER_THROTTLING_CURRENT_VERSION: u32 = 1;
    const PROCESS_POWER_THROTTLING_EXECUTION_SPEED: u32 = 0x1;
    const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
    const HIGH_PRIORITY_CLASS: u32 = 0x0000_0080;

    let priority_flag = if active && fullscreen {
      HIGH_PRIORITY_CLASS
    } else {
      ABOVE_NORMAL_PRIORITY_CLASS
    };
    let priority_label = if active && fullscreen {
      "HIGH_PRIORITY_CLASS".to_string()
    } else {
      "ABOVE_NORMAL_PRIORITY_CLASS".to_string()
    };

    let throttling = ProcessPowerThrottlingState {
      version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
      control_mask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
      // state_mask = 0 explicitly disables Windows Efficiency Mode (EcoQoS)
      state_mask: 0,
    };

    let eco_disabled = unsafe {
      let proc_handle = GetCurrentProcess();
      let _ = SetPriorityClass(proc_handle, priority_flag);
      SetProcessInformation(
        proc_handle,
        PROCESS_POWER_THROTTLING,
        (&throttling as *const ProcessPowerThrottlingState).cast::<std::ffi::c_void>(),
        std::mem::size_of::<ProcessPowerThrottlingState>() as u32,
      ) != 0
    };

    ensure_windows_execution_state_thread(active);

    return PlaybackPowerPriorityStatus {
      supported: true,
      active,
      fullscreen,
      priority_class: priority_label,
      eco_qos_disabled: eco_disabled,
      display_wake_lock: active,
    };
  }

  #[cfg(not(target_os = "windows"))]
  {
    PlaybackPowerPriorityStatus {
      supported: false,
      active,
      fullscreen,
      priority_class: if active && fullscreen {
        "HIGH (non-Windows noop)".to_string()
      } else {
        "NORMAL".to_string()
      },
      eco_qos_disabled: false,
      display_wake_lock: false,
    }
  }
}

#[tauri::command]
fn set_playback_power_priority(active: bool, fullscreen: bool) -> PlaybackPowerPriorityStatus {
  apply_native_playback_power_state(active, fullscreen)
}

#[tauri::command]
fn get_playback_power_priority_status() -> PlaybackPowerPriorityStatus {
  let active = PLAYBACK_POWER_ACTIVE.load(Ordering::SeqCst);
  let fullscreen = PLAYBACK_FULLSCREEN_ACTIVE.load(Ordering::SeqCst);
  PlaybackPowerPriorityStatus {
    supported: cfg!(target_os = "windows"),
    active,
    fullscreen,
    priority_class: if cfg!(target_os = "windows") {
      if active && fullscreen {
        "HIGH_PRIORITY_CLASS".to_string()
      } else {
        "ABOVE_NORMAL_PRIORITY_CLASS".to_string()
      }
    } else {
      "NORMAL".to_string()
    },
    eco_qos_disabled: cfg!(target_os = "windows"),
    display_wake_lock: cfg!(target_os = "windows") && active,
  }
}

fn apply_windows_webview2_gpu_flags() {
  #[cfg(target_os = "windows")]
  {
    // Opt host process out of Windows 11 Efficiency Mode (EcoQoS) immediately on launch
    let _ = apply_native_playback_power_state(false, false);

    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some() {
      return;
    }
    let mode = read_persisted_gpu_mode().unwrap_or_else(|| "auto".to_string());
    let anti_throttle = "--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,UseEcoQoSForBackgroundProcess";
    let args = if mode == "software" {
      format!("--disable-gpu --disable-gpu-compositing {anti_throttle}")
    } else {
      format!("--ignore-gpu-blocklist --use-angle=d3d11 --enable-gpu-rasterization --enable-zero-copy --enable-features=D3D11VideoDecoder,PlatformHEVCDecoderSupport,CanvasOopRasterization {anti_throttle}")
    };
    unsafe {
      std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
    }
  }
}

fn normalize_win_cli_str(raw: &str) -> String {
  #[cfg(target_os = "windows")]
  {
    let mut s = raw.to_string();
    while s.starts_with(r"\\?\UNC\") {
      s = format!(r"\\{}", &s[8..]);
    }
    while s.starts_with(r"\\\\?\\UNC\\") {
      s = format!(r"\\{}", &s[10..]);
    }
    while s.starts_with(r"\\?\") {
      s = s[4..].to_string();
    }
    while s.starts_with(r"\\\\?\\") {
      s = s[6..].to_string();
    }
    s.replace('/', r"\")
  }
  #[cfg(not(target_os = "windows"))]
  {
    raw.to_string()
  }
}

fn normalize_win_path_str(path: &Path) -> String {
  normalize_win_cli_str(&path.to_string_lossy())
}

fn normalize_win_pathbuf(path: PathBuf) -> PathBuf {
  PathBuf::from(normalize_win_path_str(&path))
}

fn find_sidecar_binary(base_names: &[&str]) -> Option<PathBuf> {
  let mut candidates: Vec<PathBuf> = Vec::new();
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      for name in base_names {
        candidates.push(dir.join(name));
        candidates.push(dir.join("binaries").join(name));
      }
    }
  }
  for name in base_names {
    candidates.push(PathBuf::from("src-tauri/binaries").join(name));
    candidates.push(PathBuf::from("binaries").join(name));
  }
  candidates
    .into_iter()
    .map(normalize_win_pathbuf)
    .find(|p| p.is_file())
}

fn probe_ffmpeg_hw_accels() -> (bool, Vec<String>) {
  let Some(bin_path) = find_sidecar_binary(&[
    "ffmpeg-x86_64-pc-windows-msvc.exe",
    "ffmpeg.exe",
    "ffmpeg",
  ]) else {
    return (false, Vec::new());
  };

  let mut cmd = Command::new(&bin_path);
  cmd.args(["-hide_banner", "-hwaccels"]);
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x08000000);
  }

  let Ok(out) = cmd.output() else {
    return (true, Vec::new());
  };
  let stdout = String::from_utf8_lossy(&out.stdout);
  let mut accels = Vec::new();
  let mut in_list = false;
  for line in stdout.lines() {
    let trimmed = line.trim();
    if trimmed.is_empty() {
      continue;
    }
    if trimmed.to_ascii_lowercase().starts_with("hardware acceleration methods") {
      in_list = true;
      continue;
    }
    if in_list {
      accels.push(trimmed.to_string());
    }
  }
  (true, accels)
}

#[tauri::command]
fn set_desktop_gpu_mode(mode: String) -> Result<(), String> {
  let normalized = mode.trim().to_ascii_lowercase();
  if !matches!(normalized.as_str(), "auto" | "hardware" | "software") {
    return Err("Invalid GPU mode".to_string());
  }
  if let Some(path) = gpu_mode_config_path() {
    if let Some(parent) = path.parent() {
      fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {}", e))?;
    }
    fs::write(&path, normalized).map_err(|e| format!("Failed to persist GPU mode: {}", e))?;
  }
  Ok(())
}

#[tauri::command]
fn get_desktop_gpu_capabilities() -> DesktopNativeProbeResult {
  let persisted_gpu_mode = read_persisted_gpu_mode();
  let webview2_args_applied = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok();
  let (ffmpeg_sidecar_available, ffmpeg_hw_accels) = probe_ffmpeg_hw_accels();
  DesktopNativeProbeResult {
    os: std::env::consts::OS.to_string(),
    webview2_args_applied,
    persisted_gpu_mode: persisted_gpu_mode.clone(),
    ffmpeg_sidecar_available,
    ffmpeg_hw_accels,
    recommended_restart_mode: persisted_gpu_mode,
  }
}

fn apply_no_window_flags(cmd: &mut Command) {
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x08000000);
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = cmd;
  }
}

fn find_rife_model_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let mut candidates: Vec<PathBuf> = Vec::new();
  let model_names = ["rife-v4.6", "rife-v4", "rife-v4.15", "rife-v4.14"];

  if let Ok(res_dir) = app.path().resource_dir() {
    let clean_res = normalize_win_pathbuf(res_dir);
    for name in model_names {
      candidates.push(clean_res.join("binaries").join(name));
      candidates.push(clean_res.join(name));
    }
  }

  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      let clean_dir = normalize_win_pathbuf(dir.to_path_buf());
      for name in model_names {
        candidates.push(clean_dir.join("binaries").join(name));
        candidates.push(clean_dir.join(name));
        candidates.push(clean_dir.join("resources").join("binaries").join(name));
      }
    }
  }

  for name in model_names {
    candidates.push(normalize_win_pathbuf(PathBuf::from("src-tauri/binaries").join(name)));
    candidates.push(normalize_win_pathbuf(PathBuf::from("binaries").join(name)));
  }

  for c in &candidates {
    if c.is_dir() && c.join("flownet.bin").is_file() && c.join("flownet.param").is_file() {
      return Ok(normalize_win_pathbuf(c.clone()));
    }
  }

  let searched = candidates
    .iter()
    .take(8)
    .map(|p| normalize_win_path_str(p))
    .collect::<Vec<_>>()
    .join("; ");
  Err(format!(
    "RIFE model files (flownet.bin & flownet.param) not found. Searched: {searched}"
  ))
}

fn cache_key(source_path: &str, target_fps: u32, gpu_index: u32) -> String {
  let mut hasher = DefaultHasher::new();
  source_path.hash(&mut hasher);
  target_fps.hash(&mut hasher);
  gpu_index.hash(&mut hasher);
  if let Ok(meta) = fs::metadata(source_path) {
    meta.len().hash(&mut hasher);
    modified_ms_from_meta(&meta).hash(&mut hasher);
  }
  format!("{:x}", hasher.finish())
}

fn read_log_tail(path: &Path, max_bytes: usize) -> String {
  let Ok(bytes) = fs::read(path) else {
    return String::new();
  };
  let start = bytes.len().saturating_sub(max_bytes);
  String::from_utf8_lossy(&bytes[start..]).trim().to_string()
}

fn parse_hms_seconds(hms: &str) -> Option<f64> {
  let parts: Vec<&str> = hms.trim().split(':').collect();
  if parts.len() != 3 {
    return None;
  }
  let h: f64 = parts[0].parse().ok()?;
  let m: f64 = parts[1].parse().ok()?;
  let s: f64 = parts[2].parse().ok()?;
  if h.is_finite() && m.is_finite() && s.is_finite() {
    Some(h * 3600.0 + m * 60.0 + s)
  } else {
    None
  }
}

fn probe_video_duration_and_fps(ffmpeg: &Path, source_path: &str) -> (f64, f64) {
  let source_cli = normalize_win_cli_str(source_path);
  let mut cmd = Command::new(ffmpeg);
  cmd.args(["-hide_banner", "-i", &source_cli]);
  apply_no_window_flags(&mut cmd);

  let Ok(output) = cmd.output() else {
    return (0.0, 30.0);
  };
  let text = format!(
    "{}\n{}",
    String::from_utf8_lossy(&output.stdout),
    String::from_utf8_lossy(&output.stderr)
  );

  let mut duration_sec = 0.0f64;
  let mut source_fps = 30.0f64;

  for line in text.lines() {
    let trimmed = line.trim();
    if duration_sec <= 0.0 {
      if let Some(pos) = trimmed.find("Duration:") {
        let rest = &trimmed[pos + 9..];
        let token = rest.split(',').next().unwrap_or("").trim();
        if let Some(secs) = parse_hms_seconds(token) {
          if secs > 0.0 {
            duration_sec = secs;
          }
        }
      }
    }
    if trimmed.contains("Video:") {
      for seg in trimmed.split(',') {
        let seg_t = seg.trim();
        if let Some(num_str) = seg_t.strip_suffix(" fps") {
          if let Ok(val) = num_str.trim().parse::<f64>() {
            if val >= 1.0 && val <= 240.0 {
              source_fps = val;
              break;
            }
          }
        }
      }
      if (source_fps - 30.0).abs() < f64::EPSILON {
        for seg in trimmed.split(',') {
          let seg_t = seg.trim();
          if let Some(num_str) = seg_t.strip_suffix(" tbr") {
            if let Ok(val) = num_str.trim().parse::<f64>() {
              if val >= 1.0 && val <= 240.0 {
                source_fps = val;
                break;
              }
            }
          }
        }
      }
    }
  }

  (duration_sec, source_fps)
}

fn detect_hw_h264_encoders(ffmpeg: &Path) -> Vec<String> {
  let mut cmd = Command::new(ffmpeg);
  cmd.args(["-hide_banner", "-encoders"]);
  apply_no_window_flags(&mut cmd);
  let Ok(output) = cmd.output() else {
    return Vec::new();
  };
  let stdout = String::from_utf8_lossy(&output.stdout);
  let mut found = Vec::new();
  for name in ["h264_nvenc", "h264_amf", "h264_qsv", "libx264"] {
    if stdout.contains(name) {
      found.push(name.to_string());
    }
  }
  found
}

fn emit_interp_progress(
  app: &tauri::AppHandle,
  source_path: &str,
  target_fps: u32,
  source_fps: f64,
  duration_sec: f64,
  stage: &str,
  percent: u8,
  frames_done: u64,
  frames_total: u64,
  gen_fps: f64,
  message: String,
) {
  let _ = app.emit(
    "interpolation-progress",
    InterpolationProgress {
      source_path: source_path.to_string(),
      target_fps,
      source_fps,
      duration_sec,
      stage: stage.to_string(),
      percent,
      frames_done,
      frames_total,
      gen_fps,
      message,
    },
  );
}

#[tauri::command]
fn cancel_liquidflow_job() {
  ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
async fn run_liquidflow_self_test(
  app: tauri::AppHandle,
  gpu_index: Option<u32>,
) -> Result<LiquidFlowSelfTestResult, String> {
  let gpu = gpu_index.unwrap_or(0);
  let app_clone = app.clone();

  tauri::async_runtime::spawn_blocking(move || {
    let started = Instant::now();
    let mut logs: Vec<String> = Vec::new();

    let ffmpeg_opt = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ]);
    let rife_opt = find_sidecar_binary(&[
      "rife-ncnn-vulkan-x86_64-pc-windows-msvc.exe",
      "rife-ncnn-vulkan.exe",
      "rife-ncnn-vulkan",
    ]);

    let ffmpeg_found = ffmpeg_opt.is_some();
    let ffmpeg_path_str = ffmpeg_opt
      .as_ref()
      .map(|p| normalize_win_path_str(p))
      .unwrap_or_else(|| "Not found".into());
    logs.push(format!("FFmpeg binary: {ffmpeg_path_str}"));

    let rife_found = rife_opt.is_some();
    let rife_path_str = rife_opt
      .as_ref()
      .map(|p| normalize_win_path_str(p))
      .unwrap_or_else(|| "Not found".into());
    logs.push(format!("RIFE Vulkan binary: {rife_path_str}"));

    let model_res = find_rife_model_dir(&app_clone);
    let (model_dir_str, model_files_ok) = match &model_res {
      Ok(dir) => (normalize_win_path_str(dir), true),
      Err(err) => {
        logs.push(format!("Model check FAILED: {err}"));
        (err.clone(), false)
      }
    };
    if model_files_ok {
      logs.push(format!("RIFE model verified: {model_dir_str}"));
    }

    let hw_encoders = ffmpeg_opt
      .as_ref()
      .map(|f| detect_hw_h264_encoders(f))
      .unwrap_or_default();
    if !hw_encoders.is_empty() {
      logs.push(format!("Available H.264 encoders: {}", hw_encoders.join(", ")));
    }

    let Some(ffmpeg) = ffmpeg_opt else {
      return Ok(LiquidFlowSelfTestResult {
        ok: false,
        ffmpeg_found,
        ffmpeg_path: ffmpeg_path_str,
        rife_found,
        rife_path: rife_path_str,
        model_dir: model_dir_str,
        model_files_ok,
        vulkan_device: "Unavailable".into(),
        hw_encoders,
        synth_fps: 0.0,
        elapsed_ms: started.elapsed().as_millis() as u64,
        summary: "FFmpeg sidecar binary is missing from this desktop build.".into(),
        logs,
      });
    };

    let Some(rife) = rife_opt else {
      return Ok(LiquidFlowSelfTestResult {
        ok: false,
        ffmpeg_found,
        ffmpeg_path: ffmpeg_path_str,
        rife_found,
        rife_path: rife_path_str,
        model_dir: model_dir_str,
        model_files_ok,
        vulkan_device: "Unavailable".into(),
        hw_encoders,
        synth_fps: 0.0,
        elapsed_ms: started.elapsed().as_millis() as u64,
        summary: "rife-ncnn-vulkan sidecar binary is missing from this desktop build.".into(),
        logs,
      });
    };

    if !model_files_ok {
      return Ok(LiquidFlowSelfTestResult {
        ok: false,
        ffmpeg_found,
        ffmpeg_path: ffmpeg_path_str,
        rife_found,
        rife_path: rife_path_str,
        model_dir: model_dir_str,
        model_files_ok,
        vulkan_device: "Unknown (Model missing)".into(),
        hw_encoders,
        synth_fps: 0.0,
        elapsed_ms: started.elapsed().as_millis() as u64,
        summary: "RIFE model folder (rife-v4.6 with flownet.bin & flownet.param) could not be found.".into(),
        logs,
      });
    }

    let (active_cache_root, _, _) = resolve_rife_cache_dir(&app_clone)?;
    let selftest_name = "rife_selftest".to_string();
    let _selftest_guard = ActiveCacheEntryGuard::new(std::slice::from_ref(&selftest_name));
    let cache_root = normalize_win_pathbuf(active_cache_root.join(&selftest_name));
    let _ = fs::remove_dir_all(&cache_root);
    let in_dir = cache_root.join("in");
    let out_dir = cache_root.join("out");
    fs::create_dir_all(&in_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;

    let in_pattern_str = normalize_win_path_str(&in_dir.join("frame_%08d.jpg"));
    let in_dir_str = normalize_win_path_str(&in_dir);
    let out_dir_str = normalize_win_path_str(&out_dir);

    // Generate 4 synthetic test frames at 640x360 with moving testsrc2 pattern
    let mut gen_cmd = Command::new(&ffmpeg);
    gen_cmd.args([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=30:duration=0.2",
      "-frames:v",
      "4",
      "-qscale:v",
      "2",
      &in_pattern_str,
    ]);
    apply_no_window_flags(&mut gen_cmd);
    let gen_out = gen_cmd.output().map_err(|e| format!("Failed to launch FFmpeg test: {e}"))?;
    if !gen_out.status.success() {
      let err_txt = String::from_utf8_lossy(&gen_out.stderr).trim().to_string();
      logs.push(format!("FFmpeg frame gen failed: {err_txt}"));
      let _ = fs::remove_dir_all(&cache_root);
      return Ok(LiquidFlowSelfTestResult {
        ok: false,
        ffmpeg_found,
        ffmpeg_path: ffmpeg_path_str,
        rife_found,
        rife_path: rife_path_str,
        model_dir: model_dir_str,
        model_files_ok,
        vulkan_device: "Not tested".into(),
        hw_encoders,
        synth_fps: 0.0,
        elapsed_ms: started.elapsed().as_millis() as u64,
        summary: format!("FFmpeg test failed: {err_txt}"),
        logs,
      });
    }

    let rife_started = Instant::now();
    let mut rife_cmd = Command::new(&rife);
    if let Some(rife_parent) = rife.parent() {
      rife_cmd.current_dir(rife_parent);
    }
    rife_cmd.args([
      "-i",
      &in_dir_str,
      "-o",
      &out_dir_str,
      "-n",
      "8",
      "-m",
      &model_dir_str,
      "-g",
      &gpu.to_string(),
    ]);
    apply_no_window_flags(&mut rife_cmd);

    let rife_out = rife_cmd.output().map_err(|e| format!("Failed to launch RIFE test: {e}"))?;
    let rife_elapsed_sec = rife_started.elapsed().as_secs_f64().max(0.01);
    let rife_stderr = format!(
      "{}\n{}",
      String::from_utf8_lossy(&rife_out.stdout),
      String::from_utf8_lossy(&rife_out.stderr)
    );
    let mut vulkan_device = String::new();
    for line in rife_stderr.lines() {
      let trimmed = line.trim();
      if !trimmed.is_empty() {
        logs.push(format!("[RIFE] {trimmed}"));
        if vulkan_device.is_empty() && (trimmed.starts_with('[') || trimmed.to_ascii_lowercase().contains("vulkan")) {
          vulkan_device = trimmed.to_string();
        }
      }
    }
    if vulkan_device.is_empty() {
      vulkan_device = format!("Vulkan GPU index {gpu}");
    }

    let produced = fs::read_dir(&out_dir).map(|rd| rd.count() as u64).unwrap_or(0);
    let _ = fs::remove_dir_all(&cache_root);

    let ok = rife_out.status.success() && produced >= 4;
    let synth_fps = if ok {
      ((produced as f64) / rife_elapsed_sec * 10.0).round() / 10.0
    } else {
      0.0
    };
    let summary = if ok {
      format!(
        "RIFE Vulkan sidecar passed on GPU {gpu}: synthesized {produced} test frames in {:.2}s ({synth_fps:.1} frames/sec).",
        rife_elapsed_sec
      )
    } else {
      format!(
        "RIFE Vulkan self-test failed (exit={:?}, produced={produced} frames). Check Vulkan driver or GPU index.",
        rife_out.status.code()
      )
    };

    Ok(LiquidFlowSelfTestResult {
      ok,
      ffmpeg_found,
      ffmpeg_path: ffmpeg_path_str,
      rife_found,
      rife_path: rife_path_str,
      model_dir: model_dir_str,
      model_files_ok,
      vulkan_device,
      hw_encoders,
      synth_fps,
      elapsed_ms: started.elapsed().as_millis() as u64,
      summary,
      logs,
    })
  })
  .await
  .map_err(|e| format!("Self-test worker failed: {e}"))?
}

#[tauri::command]
async fn interpolate_clip_fps(
  app: tauri::AppHandle,
  source_path: String,
  target_fps: u32,
  gpu_index: Option<u32>,
) -> Result<String, String> {
  let gpu = gpu_index.unwrap_or(0);
  let target_fps = target_fps.clamp(24, 240);

  let source_cli = normalize_win_cli_str(source_path.trim());
  if source_cli.is_empty() || !Path::new(&source_cli).is_file() {
    return Err(format!("Source video not found: {source_path}"));
  }

  let job_gen = ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst) + 1;
  let app_clone = app.clone();

  tauri::async_runtime::spawn_blocking(move || {
    let (cache_root, _, _) = resolve_rife_cache_dir(&app_clone)?;
    fs::create_dir_all(&cache_root).map_err(|e| format!("Failed to create cache dir: {e}"))?;
    let rife_videos_dir = resolve_rife_videos_dir(&app_clone)?;
    fs::create_dir_all(&rife_videos_dir).map_err(|e| format!("Failed to create rife_videos dir: {e}"))?;

    let key = cache_key(&source_cli, target_fps, gpu);
    let safe_stem: String = Path::new(&source_cli)
      .file_stem()
      .and_then(|s| s.to_str())
      .unwrap_or("clip")
      .chars()
      .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
      .take(40)
      .collect();
    let safe_stem = if safe_stem.is_empty() { "clip".to_string() } else { safe_stem };
    let out_mp4_name = format!("{safe_stem}_{key}_{target_fps}fps.mp4");
    let legacy_mp4_name = format!("{key}_{target_fps}fps.mp4");
    let out_mp4 = normalize_win_pathbuf(rife_videos_dir.join(&out_mp4_name));
    let legacy_out_mp4 = normalize_win_pathbuf(rife_videos_dir.join(&legacy_mp4_name));

    let existing_ready = if out_mp4.is_file() && out_mp4.metadata().map(|m| m.len() > 1024).unwrap_or(false) {
      Some((out_mp4.clone(), out_mp4_name.clone()))
    } else if legacy_out_mp4.is_file() && legacy_out_mp4.metadata().map(|m| m.len() > 1024).unwrap_or(false) {
      Some((legacy_out_mp4, legacy_mp4_name))
    } else {
      None
    };

    if let Some((existing_path, existing_name)) = existing_ready {
      set_active_playback_mp4(Some(&existing_name));
      emit_interp_progress(
        &app_clone,
        &source_path,
        target_fps,
        0.0,
        0.0,
        "cached",
        100,
        0,
        0,
        target_fps as f64,
        "Loaded synthesized clip from persistent RIFE library".into(),
      );
      return Ok(normalize_win_path_str(&existing_path));
    }

    let ffmpeg = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ])
    .ok_or_else(|| "Could not locate ffmpeg sidecar binary.".to_string())?;

    let rife = find_sidecar_binary(&[
      "rife-ncnn-vulkan-x86_64-pc-windows-msvc.exe",
      "rife-ncnn-vulkan.exe",
      "rife-ncnn-vulkan",
    ])
    .ok_or_else(|| "Could not locate rife-ncnn-vulkan sidecar binary.".to_string())?;

    let model_dir = find_rife_model_dir(&app_clone)?;
    let model_dir_str = normalize_win_path_str(&model_dir);

    let (duration_sec, source_fps) = probe_video_duration_and_fps(&ffmpeg, &source_cli);
    if (target_fps as f64) <= source_fps + 0.5 {
      return Err(format!(
        "Native playback active: source ({source_fps:.1} FPS) already matches target ({target_fps} Hz)."
      ));
    }

    let expected_in_frames = if duration_sec > 0.0 {
      (duration_sec * source_fps).round().max(1.0) as u64
    } else {
      0
    };

    let work_dir_name = format!("work_{key}_{job_gen}");
    let _work_guard = ActiveCacheEntryGuard::new(&[work_dir_name.clone(), out_mp4_name.clone()]);
    let work_dir = normalize_win_pathbuf(cache_root.join(&work_dir_name));
    let in_frames = work_dir.join("in_frames");
    let out_frames = work_dir.join("out_frames");
    fs::create_dir_all(&in_frames).map_err(|e| e.to_string())?;
    fs::create_dir_all(&out_frames).map_err(|e| e.to_string())?;

    let long_clip_note = if duration_sec > 180.0 {
      let mins = (duration_sec / 60.0).floor() as u64;
      let secs = (duration_sec % 60.0).round() as u64;
      format!("Long video ({mins}m {secs:02}s) · ")
    } else {
      String::new()
    };

    emit_interp_progress(
      &app_clone,
      &source_path,
      target_fps,
      source_fps,
      duration_sec,
      "extract",
      4,
      0,
      expected_in_frames,
      0.0,
      format!("{long_clip_note}Extracting source frames with FFmpeg..."),
    );

    // Extract as fast high-quality JPEGs so extraction & disk cache stay ~8x faster than PNGs
    let extract_log = work_dir.join("extract.log");
    let extract_stderr = fs::File::create(&extract_log).map_err(|e| e.to_string())?;
    let extract_pattern = normalize_win_path_str(&in_frames.join("frame_%08d.jpg"));
    let mut extract_cmd = Command::new(&ffmpeg);
    extract_cmd
      .args([
        "-y",
        "-hide_banner",
        "-loglevel",
        "warning",
        "-i",
        &source_cli,
        "-qscale:v",
        "2",
        &extract_pattern,
      ])
      .stdout(Stdio::null())
      .stderr(Stdio::from(extract_stderr));
    apply_no_window_flags(&mut extract_cmd);

    let mut extract_child = extract_cmd
      .spawn()
      .map_err(|e| format!("Failed to run FFmpeg frame extraction: {e}"))?;

    let extract_start = Instant::now();
    let extract_status = loop {
      if job_gen != ACTIVE_LIQUIDFLOW_JOB_GEN.load(Ordering::SeqCst) {
        let _ = extract_child.kill();
        let _ = extract_child.wait();
        let _ = fs::remove_dir_all(&work_dir);
        return Err("LiquidFlow synthesis cancelled.".into());
      }
      match extract_child.try_wait() {
        Ok(Some(status)) => break status,
        Ok(None) => {
          let extracted_now = fs::read_dir(&in_frames).map(|rd| rd.count() as u64).unwrap_or(0);
          let elapsed = extract_start.elapsed().as_secs_f64().max(0.25);
          let ext_fps = (extracted_now as f64) / elapsed;
          let pct = if expected_in_frames > 0 {
            let frac = (extracted_now as f64 / expected_in_frames as f64).clamp(0.0, 1.0);
            (5.0 + frac * 30.0).round() as u8
          } else {
            15
          };
          let count_label = if expected_in_frames > 0 {
            format!("{extracted_now} / {expected_in_frames}")
          } else {
            format!("{extracted_now}")
          };
          emit_interp_progress(
            &app_clone,
            &source_path,
            target_fps,
            source_fps,
            duration_sec,
            "extract",
            pct,
            extracted_now,
            expected_in_frames,
            ext_fps,
            format!("{long_clip_note}Extracting frames ({count_label}) · {ext_fps:.0} fps"),
          );
          std::thread::sleep(Duration::from_millis(300));
        }
        Err(e) => {
          let _ = extract_child.kill();
          let _ = fs::remove_dir_all(&work_dir);
          return Err(format!("FFmpeg frame extraction watcher failed: {e}"));
        }
      }
    };

    if !extract_status.success() {
      let err_tail = read_log_tail(&extract_log, 600);
      let _ = fs::remove_dir_all(&work_dir);
      return Err(if err_tail.is_empty() {
        "FFmpeg failed to extract frames from source video.".into()
      } else {
        format!("FFmpeg extract error: {err_tail}")
      });
    }

    let input_count = fs::read_dir(&in_frames)
      .map_err(|e| e.to_string())?
      .count() as u64;
    if input_count == 0 {
      let _ = fs::remove_dir_all(&work_dir);
      return Err("FFmpeg extracted 0 frames from source video.".into());
    }

    // Match exact target FPS ratio so audio & video duration stay 100% locked
    let ratio = (target_fps as f64) / source_fps.max(1.0);
    let total_target_frames = ((input_count as f64) * ratio)
      .round()
      .max(input_count as f64) as u64;
    let mux_fps = ((total_target_frames as f64) / (input_count as f64)) * source_fps;

    emit_interp_progress(
      &app_clone,
      &source_path,
      target_fps,
      source_fps,
      duration_sec,
      "interpolate",
      36,
      0,
      total_target_frames,
      0.0,
      format!("Starting RIFE Vulkan synthesis (GPU {gpu}: {input_count} -> {total_target_frames} frames)..."),
    );

    let rife_log = work_dir.join("rife.log");
    let rife_stderr = fs::File::create(&rife_log).map_err(|e| e.to_string())?;
    let in_frames_str = normalize_win_path_str(&in_frames);
    let out_frames_str = normalize_win_path_str(&out_frames);
    let mut rife_cmd = Command::new(&rife);
    if let Some(rife_parent) = rife.parent() {
      rife_cmd.current_dir(rife_parent);
    }
    rife_cmd
      .args([
        "-i",
        &in_frames_str,
        "-o",
        &out_frames_str,
        "-n",
        &total_target_frames.to_string(),
        "-m",
        &model_dir_str,
        "-g",
        &gpu.to_string(),
      ])
      .stdout(Stdio::null())
      .stderr(Stdio::from(rife_stderr));
    apply_no_window_flags(&mut rife_cmd);

    let mut rife_child = rife_cmd
      .spawn()
      .map_err(|e| format!("Failed to run rife-ncnn-vulkan: {e}"))?;

    let rife_start = Instant::now();
    let rife_status = loop {
      if job_gen != ACTIVE_LIQUIDFLOW_JOB_GEN.load(Ordering::SeqCst) {
        let _ = rife_child.kill();
        let _ = rife_child.wait();
        let _ = fs::remove_dir_all(&work_dir);
        return Err("LiquidFlow synthesis cancelled.".into());
      }
      match rife_child.try_wait() {
        Ok(Some(status)) => break status,
        Ok(None) => {
          let out_now = fs::read_dir(&out_frames).map(|rd| rd.count() as u64).unwrap_or(0);
          let elapsed = rife_start.elapsed().as_secs_f64().max(0.25);
          let gen_fps = (out_now as f64) / elapsed;
          let frac = (out_now as f64 / total_target_frames.max(1) as f64).clamp(0.0, 1.0);
          let pct = (36.0 + frac * 49.0).round() as u8;
          emit_interp_progress(
            &app_clone,
            &source_path,
            target_fps,
            source_fps,
            duration_sec,
            "interpolate",
            pct,
            out_now,
            total_target_frames,
            gen_fps,
            format!("RIFE GPU {gpu}: {out_now} / {total_target_frames} frames ({gen_fps:.1} fps gen)"),
          );
          std::thread::sleep(Duration::from_millis(300));
        }
        Err(e) => {
          let _ = rife_child.kill();
          let _ = fs::remove_dir_all(&work_dir);
          return Err(format!("RIFE watcher failed: {e}"));
        }
      }
    };

    // Free extracted source frames immediately to reclaim disk space before mux
    let _ = fs::remove_dir_all(&in_frames);

    if !rife_status.success() {
      let err_tail = read_log_tail(&rife_log, 600);
      let _ = fs::remove_dir_all(&work_dir);
      return Err(if err_tail.is_empty() {
        "rife-ncnn-vulkan exited with a non-zero status.".into()
      } else {
        format!("RIFE error: {err_tail}")
      });
    }

    let produced_frames = fs::read_dir(&out_frames).map(|rd| rd.count() as u64).unwrap_or(0);
    if produced_frames == 0 {
      let _ = fs::remove_dir_all(&work_dir);
      return Err("rife-ncnn-vulkan completed without producing any output frames.".into());
    }
    let rife_avg_fps = (produced_frames as f64) / rife_start.elapsed().as_secs_f64().max(0.05);
    let actual_mux_fps = ((produced_frames as f64) / (input_count as f64)) * source_fps;

    emit_interp_progress(
      &app_clone,
      &source_path,
      target_fps,
      source_fps,
      duration_sec,
      "encode",
      86,
      produced_frames,
      total_target_frames,
      rife_avg_fps,
      format!("Encoding {target_fps}Hz MP4 ({produced_frames} frames)..."),
    );

    let temp_mp4 = work_dir.join("mux_temp.mp4");
    let encoders = detect_hw_h264_encoders(&ffmpeg);
    let preferred_enc = if encoders.iter().any(|e| e == "h264_nvenc") {
      "h264_nvenc"
    } else if encoders.iter().any(|e| e == "h264_amf") {
      "h264_amf"
    } else if encoders.iter().any(|e| e == "h264_qsv") {
      "h264_qsv"
    } else {
      "libx264"
    };

    let run_mux = |encoder_name: &str| -> Result<(), String> {
      let _ = fs::remove_file(&temp_mp4);
      let mux_log = work_dir.join("mux.log");
      let mux_stderr = fs::File::create(&mux_log).map_err(|e| e.to_string())?;
      let mux_fps_str = format!("{actual_mux_fps:.3}");
      let out_pattern = normalize_win_path_str(&out_frames.join("%08d.png"));
      let temp_mp4_str = normalize_win_path_str(&temp_mp4);

      let mut args: Vec<String> = vec![
        "-y".into(),
        "-hide_banner".into(),
        "-loglevel".into(),
        "warning".into(),
        "-framerate".into(),
        mux_fps_str,
        "-i".into(),
        out_pattern,
        "-i".into(),
        source_cli.clone(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "1:a?".into(),
        "-c:v".into(),
        encoder_name.into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
      ];

      match encoder_name {
        "h264_nvenc" => {
          args.extend(["-preset".into(), "p4".into(), "-cq".into(), "18".into()]);
        }
        "h264_amf" => {
          args.extend(["-quality".into(), "balanced".into()]);
        }
        "h264_qsv" => {
          args.extend(["-preset".into(), "fast".into()]);
        }
        _ => {
          args.extend(["-preset".into(), "fast".into(), "-crf".into(), "18".into()]);
        }
      }

      args.extend([
        "-c:a".into(),
        "aac".into(),
        "-movflags".into(),
        "+faststart".into(),
        "-shortest".into(),
        temp_mp4_str,
      ]);

      let mut mux_cmd = Command::new(&ffmpeg);
      mux_cmd
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::from(mux_stderr));
      apply_no_window_flags(&mut mux_cmd);

      let mut mux_child = mux_cmd
        .spawn()
        .map_err(|e| format!("Failed to encode final MP4 with FFmpeg ({encoder_name}): {e}"))?;

      let mut pulse = 0u8;
      let mux_status = loop {
        if job_gen != ACTIVE_LIQUIDFLOW_JOB_GEN.load(Ordering::SeqCst) {
          let _ = mux_child.kill();
          let _ = mux_child.wait();
          return Err("LiquidFlow synthesis cancelled.".into());
        }
        match mux_child.try_wait() {
          Ok(Some(status)) => break status,
          Ok(None) => {
            pulse = (pulse + 1).min(12);
            emit_interp_progress(
              &app_clone,
              &source_path,
              target_fps,
              source_fps,
              duration_sec,
              "encode",
              (86 + pulse).min(98),
              produced_frames,
              total_target_frames,
              rife_avg_fps,
              format!("Encoding {target_fps}Hz MP4 ({encoder_name})..."),
            );
            std::thread::sleep(Duration::from_millis(350));
          }
          Err(e) => {
            let _ = mux_child.kill();
            return Err(format!("FFmpeg encode watcher failed: {e}"));
          }
        }
      };

      if !mux_status.success() {
        let err_tail = read_log_tail(&mux_log, 600);
        return Err(if err_tail.is_empty() {
          format!("FFmpeg ({encoder_name}) failed to encode interpolated video.")
        } else {
          format!("FFmpeg ({encoder_name}) error: {err_tail}")
        });
      }
      Ok(())
    };

    let mut mux_res = run_mux(preferred_enc);
    if mux_res.is_err() && preferred_enc != "libx264" && job_gen == ACTIVE_LIQUIDFLOW_JOB_GEN.load(Ordering::SeqCst) {
      emit_interp_progress(
        &app_clone,
        &source_path,
        target_fps,
        source_fps,
        duration_sec,
        "encode",
        88,
        produced_frames,
        total_target_frames,
        rife_avg_fps,
        "Retrying MP4 encode with libx264 fallback...".into(),
      );
      mux_res = run_mux("libx264");
    }

    if let Err(err) = mux_res {
      let _ = fs::remove_dir_all(&work_dir);
      return Err(err);
    }

    if let Err(e) = fs::rename(&temp_mp4, &out_mp4) {
      // Fallback copy across filesystems if needed
      fs::copy(&temp_mp4, &out_mp4)
        .map_err(|copy_err| format!("Failed to save synthesized MP4 ({e} / {copy_err})"))?;
    }
    let _ = fs::remove_dir_all(&work_dir);
    set_active_playback_mp4(Some(&out_mp4_name));

    emit_interp_progress(
      &app_clone,
      &source_path,
      target_fps,
      source_fps,
      duration_sec,
      "done",
      100,
      produced_frames,
      total_target_frames,
      rife_avg_fps,
      format!("LiquidFlow ready ({target_fps}Hz · avg RIFE {rife_avg_fps:.1} fps)"),
    );

    Ok(normalize_win_path_str(&out_mp4))
  })
  .await
  .map_err(|e| format!("LiquidFlow background worker failed: {e}"))?
}

#[tauri::command]
fn verify_rife_video_files(paths: Vec<String>) -> Vec<String> {
  let mut valid = Vec::new();
  for raw in paths {
    let clean = normalize_win_cli_str(raw.trim());
    if clean.is_empty() {
      continue;
    }
    let p = Path::new(&clean);
    if p.is_file() && fs::metadata(p).map(|m| m.len() > 1024).unwrap_or(false) {
      valid.push(clean);
    }
  }
  valid
}

#[tauri::command]
fn delete_rife_video_file(app: tauri::AppHandle, path: String) -> Result<bool, String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Ok(false);
  }
  let target = normalize_win_pathbuf(PathBuf::from(&clean));
  if !target.is_file() {
    return Ok(false);
  }
  let rife_videos_dir = resolve_rife_videos_dir(&app)?;
  let default_videos_dir = default_rife_videos_dir(&app)?;
  let allowed = target.starts_with(&rife_videos_dir) || target.starts_with(&default_videos_dir);
  if !allowed {
    return Err("Refused to delete file outside the RIFE videos directory.".into());
  }
  fs::remove_file(&target).map_err(|e| format!("Failed to delete RIFE video file: {e}"))?;
  Ok(true)
}

#[tauri::command]
async fn clear_interpolated_cache(app: tauri::AppHandle) -> Result<ClearInterpolatedCacheResult, String> {
  let app_clone = app.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let (cache_root, _, default_dir) = resolve_rife_cache_dir(&app_clone)?;
    let (mut deleted_files, mut freed_bytes, skipped_active) =
      cleanup_rife_cache_dir(&cache_root, true);

    if !normalize_win_path_str(&cache_root).eq_ignore_ascii_case(&normalize_win_path_str(&default_dir)) {
      let (d2, f2, _) = cleanup_rife_cache_dir(&default_dir, true);
      deleted_files = deleted_files.saturating_add(d2);
      freed_bytes = freed_bytes.saturating_add(f2);
    }

    Ok(ClearInterpolatedCacheResult {
      deleted_files,
      freed_bytes,
      skipped_active,
      cache_dir: normalize_win_path_str(&cache_root),
    })
  })
  .await
  .map_err(|e| format!("Cache cleanup worker failed: {e}"))?
}

#[tauri::command]
async fn get_liquidflow_cache_stats(app: tauri::AppHandle) -> Result<LiquidFlowCacheStats, String> {
  let app_clone = app.clone();
  tauri::async_runtime::spawn_blocking(move || build_cache_stats_snapshot(&app_clone))
    .await
    .map_err(|e| format!("Cache stats probe failed: {e}"))?
}

#[tauri::command]
async fn set_liquidflow_cache_dir(
  app: tauri::AppHandle,
  cache_dir: Option<String>,
) -> Result<LiquidFlowCacheStats, String> {
  let app_clone = app.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let (prev_dir, _, _) = resolve_rife_cache_dir(&app_clone)?;
    let cfg_path = liquidflow_cache_config_path()
      .ok_or_else(|| "Unable to resolve desktop configuration directory.".to_string())?;
    if let Some(parent) = cfg_path.parent() {
      fs::create_dir_all(parent).map_err(|e| format!("Failed to prepare config dir: {e}"))?;
    }

    let cleaned = cache_dir
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .unwrap_or_default();

    if cleaned.is_empty() {
      let _ = fs::remove_file(&cfg_path);
    } else {
      let target = normalize_win_pathbuf(PathBuf::from(&cleaned));
      fs::create_dir_all(&target)
        .map_err(|e| format!("Cannot create or access folder '{}': {e}", cleaned))?;
      // Verify write permission
      let probe_file = target.join(".stitchdvr_write_test");
      fs::write(&probe_file, b"ok")
        .map_err(|e| format!("Selected cache folder is not writable: {e}"))?;
      let _ = fs::remove_file(&probe_file);
      fs::write(&cfg_path, normalize_win_path_str(&target))
        .map_err(|e| format!("Failed to save cache directory preference: {e}"))?;
    }

    let (next_dir, _, _) = resolve_rife_cache_dir(&app_clone)?;
    if !normalize_win_path_str(&prev_dir).eq_ignore_ascii_case(&normalize_win_path_str(&next_dir)) {
      let _ = cleanup_rife_cache_dir(&prev_dir, true);
    }

    build_cache_stats_snapshot(&app_clone)
  })
  .await
  .map_err(|e| format!("Cache folder update failed: {e}"))?
}

#[tauri::command]
async fn pick_liquidflow_cache_folder(
  app: tauri::AppHandle,
  default_dir: Option<String>,
) -> Result<Option<String>, String> {
  let fallback = resolve_rife_cache_dir(&app)
    .map(|(p, _, _)| normalize_win_path_str(&p))
    .ok();
  let start_dir = default_dir.or(fallback);
  #[cfg(target_os = "windows")]
  {
    let init_dir = start_dir
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .filter(|s| !s.is_empty() && Path::new(s).is_dir());

    return tauri::async_runtime::spawn_blocking(move || {
      let esc = |s: &str| s.replace('\'', "''");
      let init_line = if let Some(dir) = init_dir {
        format!("$dlg.SelectedPath = '{}';", esc(&dir))
      } else {
        String::new()
      };
      let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
         $dlg.Description = 'Select RIFE Cache Folder (Choose a drive with ample free space)'; \
         $dlg.UseDescriptionForTitle = $true; \
         $dlg.ShowNewFolderButton = $true; \
         {} \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
           [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
           [Console]::Out.Write($dlg.SelectedPath) \
         }}",
        init_line
      );

      let mut cmd = Command::new("powershell");
      cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script]);
      apply_no_window_flags(&mut cmd);
      let output = cmd
        .output()
        .map_err(|e| format!("Failed to open cache folder dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Cache folder dialog worker failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = start_dir;
    Ok(None)
  }
}

fn emit_rife_export_progress(
  app: &tauri::AppHandle,
  source_path: &str,
  output_path: &str,
  target_fps: u32,
  source_fps: f64,
  duration_sec: f64,
  stage: &str,
  percent: u8,
  frames_done: u64,
  frames_total: u64,
  gen_fps: f64,
  message: String,
) {
  let _ = app.emit(
    "rife-export-progress",
    RifeExportProgress {
      source_path: source_path.to_string(),
      output_path: output_path.to_string(),
      target_fps,
      source_fps,
      duration_sec,
      stage: stage.to_string(),
      percent,
      frames_done,
      frames_total,
      gen_fps,
      message,
    },
  );
}

fn resolve_unique_export_path(
  requested_output: Option<String>,
  source_cli: &str,
  target_fps: u32,
  app: &tauri::AppHandle,
) -> Result<PathBuf, String> {
  if let Some(raw_out) = requested_output {
    let trimmed = raw_out.trim();
    if !trimmed.is_empty() {
      let mut dest = normalize_win_pathbuf(PathBuf::from(trimmed));
      if dest.extension().is_none() {
        dest.set_extension("mp4");
      }
      if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
          fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create destination folder: {e}"))?;
        }
      }
      return Ok(dest);
    }
  }

  let src_path = Path::new(source_cli);
  let stem = src_path
    .file_stem()
    .and_then(|s| s.to_str())
    .map(|s| s.trim())
    .filter(|s| !s.is_empty())
    .unwrap_or("stitchdvr_clip");

  let base_dir = src_path
    .parent()
    .filter(|p| !p.as_os_str().is_empty() && p.exists())
    .map(|p| normalize_win_pathbuf(p.to_path_buf()))
    .or_else(|| app.path().video_dir().ok().map(normalize_win_pathbuf))
    .or_else(|| app.path().download_dir().ok().map(normalize_win_pathbuf))
    .or_else(|| app.path().app_cache_dir().ok().map(normalize_win_pathbuf))
    .ok_or_else(|| "Unable to determine a destination folder for RIFE export.".to_string())?;

  fs::create_dir_all(&base_dir)
    .map_err(|e| format!("Failed to prepare destination folder: {e}"))?;

  let first = normalize_win_pathbuf(base_dir.join(format!("{stem}_LiquidFlow_{target_fps}fps.mp4")));
  if !first.exists() {
    return Ok(first);
  }
  for idx in 2..=999u32 {
    let candidate =
      normalize_win_pathbuf(base_dir.join(format!("{stem}_LiquidFlow_{target_fps}fps_{idx}.mp4")));
    if !candidate.exists() {
      return Ok(candidate);
    }
  }
  Err("Too many similarly named LiquidFlow export files already exist in destination folder.".into())
}

#[tauri::command]
fn cancel_rife_export_job() {
  ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
async fn pick_rife_save_path(
  default_dir: Option<String>,
  default_name: Option<String>,
) -> Result<Option<String>, String> {
  #[cfg(target_os = "windows")]
  {
    let init_dir = default_dir
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .filter(|s| !s.is_empty() && Path::new(s).is_dir());
    let file_name = default_name
      .as_deref()
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| "LiquidFlow_Export.mp4".to_string());

    return tauri::async_runtime::spawn_blocking(move || {
      let esc = |s: &str| s.replace('\'', "''");
      let init_line = if let Some(dir) = init_dir {
        format!("$dlg.InitialDirectory = '{}';", esc(&dir))
      } else {
        String::new()
      };
      let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.SaveFileDialog; \
         $dlg.Title = 'Save RIFE Interpolated Video'; \
         $dlg.Filter = 'MP4 Video (*.mp4)|*.mp4|All Files (*.*)|*.*'; \
         $dlg.DefaultExt = 'mp4'; \
         $dlg.AddExtension = $true; \
         $dlg.OverwritePrompt = $true; \
         $dlg.RestoreDirectory = $true; \
         $dlg.FileName = '{}'; \
         {} \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
           [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
           [Console]::Out.Write($dlg.FileName) \
         }}",
        esc(&file_name),
        init_line
      );

      let mut cmd = Command::new("powershell");
      cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script]);
      apply_no_window_flags(&mut cmd);
      let output = cmd
        .output()
        .map_err(|e| format!("Failed to open Save dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Save dialog worker failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = (default_dir, default_name);
    Ok(None)
  }
}

#[tauri::command]
async fn pick_rife_source_video(default_dir: Option<String>) -> Result<Option<String>, String> {
  #[cfg(target_os = "windows")]
  {
    let init_dir = default_dir
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .filter(|s| !s.is_empty() && Path::new(s).is_dir());

    return tauri::async_runtime::spawn_blocking(move || {
      let esc = |s: &str| s.replace('\'', "''");
      let init_line = if let Some(dir) = init_dir {
        format!("$dlg.InitialDirectory = '{}';", esc(&dir))
      } else {
        String::new()
      };
      let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.OpenFileDialog; \
         $dlg.Title = 'Select Source Video for RIFE Export'; \
         $dlg.Filter = 'Video Files (*.mp4;*.mov;*.mkv;*.avi;*.webm;*.m4v;*.m4s)|*.mp4;*.mov;*.mkv;*.avi;*.webm;*.m4v;*.m4s|All Files (*.*)|*.*'; \
         $dlg.RestoreDirectory = $true; \
         {} \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
           [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
           [Console]::Out.Write($dlg.FileName) \
         }}",
        init_line
      );

      let mut cmd = Command::new("powershell");
      cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script]);
      apply_no_window_flags(&mut cmd);
      let output = cmd
        .output()
        .map_err(|e| format!("Failed to open file dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Open dialog worker failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = default_dir;
    Ok(None)
  }
}

#[tauri::command]
async fn pick_rife_output_folder(default_dir: Option<String>) -> Result<Option<String>, String> {
  #[cfg(target_os = "windows")]
  {
    let init_dir = default_dir
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .filter(|s| !s.is_empty() && Path::new(s).is_dir());

    return tauri::async_runtime::spawn_blocking(move || {
      let esc = |s: &str| s.replace('\'', "''");
      let init_line = if let Some(dir) = init_dir {
        format!("$dlg.SelectedPath = '{}';", esc(&dir))
      } else {
        String::new()
      };
      let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
         $dlg.Description = 'Select Destination Folder for RIFE Exported Videos'; \
         $dlg.UseDescriptionForTitle = $true; \
         $dlg.ShowNewFolderButton = $true; \
         {} \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
           [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
           [Console]::Out.Write($dlg.SelectedPath) \
         }}",
        init_line
      );

      let mut cmd = Command::new("powershell");
      cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script]);
      apply_no_window_flags(&mut cmd);
      let output = cmd
        .output()
        .map_err(|e| format!("Failed to open folder dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Folder dialog worker failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = default_dir;
    Ok(None)
  }
}

#[tauri::command]
async fn probe_video_file_info(source_path: String) -> Result<VideoFileProbeInfo, String> {
  let source_cli = normalize_win_cli_str(source_path.trim());
  if source_cli.is_empty() || !Path::new(&source_cli).is_file() {
    return Err(format!("Source video file not found: {source_path}"));
  }

  tauri::async_runtime::spawn_blocking(move || {
    let file_size_bytes = fs::metadata(&source_cli).map(|m| m.len()).unwrap_or(0);
    let ffmpeg_opt = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ]);
    let (duration_sec, source_fps) = if let Some(ffmpeg) = ffmpeg_opt {
      probe_video_duration_and_fps(&ffmpeg, &source_cli)
    } else {
      (0.0, 30.0)
    };
    Ok(VideoFileProbeInfo {
      duration_sec,
      source_fps,
      file_size_bytes,
    })
  })
  .await
  .map_err(|e| format!("Video probe worker failed: {e}"))?
}

#[tauri::command]
fn reveal_in_file_explorer(path: String) -> Result<(), String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("Path is empty.".into());
  }
  let p = Path::new(&clean);

  #[cfg(target_os = "windows")]
  {
    if p.is_file() {
      Command::new("explorer")
        .arg(format!("/select,{clean}"))
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {e}"))?;
      return Ok(());
    }
    if p.is_dir() {
      Command::new("explorer")
        .arg(&clean)
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {e}"))?;
      return Ok(());
    }
    if let Some(parent) = p.parent() {
      if parent.exists() {
        Command::new("explorer")
          .arg(normalize_win_path_str(parent))
          .spawn()
          .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        return Ok(());
      }
    }
    return Err(format!("Path does not exist: {clean}"));
  }

  #[cfg(not(target_os = "windows"))]
  {
    let target = if p.is_file() {
      p.parent().unwrap_or(p)
    } else {
      p
    };
    #[cfg(target_os = "macos")]
    {
      let arg = if p.is_file() { vec!["-R", &clean] } else { vec![target.to_str().unwrap_or("")] };
      Command::new("open")
        .args(arg)
        .spawn()
        .map_err(|e| format!("Failed to reveal file: {e}"))?;
      return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
      Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map_err(|e| format!("Failed to reveal folder: {e}"))?;
      Ok(())
    }
  }
}

#[tauri::command]
async fn export_rife_video(
  app: tauri::AppHandle,
  source_path: String,
  output_path: Option<String>,
  target_fps: u32,
  gpu_index: Option<u32>,
) -> Result<RifeExportResult, String> {
  let gpu = gpu_index.unwrap_or(0);
  let target_fps = target_fps.clamp(24, 240);
  let source_cli = normalize_win_cli_str(source_path.trim());

  if source_cli.is_empty() || !Path::new(&source_cli).is_file() {
    return Err(format!("Source video file not found: {source_path}"));
  }

  let job_gen = ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst) + 1;
  let app_clone = app.clone();

  tauri::async_runtime::spawn_blocking(move || {
    let started = Instant::now();
    let final_out = resolve_unique_export_path(output_path, &source_cli, target_fps, &app_clone)?;
    let final_out_str = normalize_win_path_str(&final_out);

    let ffmpeg = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ])
    .ok_or_else(|| "Could not locate ffmpeg sidecar binary.".to_string())?;

    let rife = find_sidecar_binary(&[
      "rife-ncnn-vulkan-x86_64-pc-windows-msvc.exe",
      "rife-ncnn-vulkan.exe",
      "rife-ncnn-vulkan",
    ])
    .ok_or_else(|| "Could not locate rife-ncnn-vulkan sidecar binary.".to_string())?;

    let model_dir = find_rife_model_dir(&app_clone)?;
    let model_dir_str = normalize_win_path_str(&model_dir);

    let (duration_sec, source_fps) = probe_video_duration_and_fps(&ffmpeg, &source_cli);
    if (target_fps as f64) <= source_fps + 0.5 {
      return Err(format!(
        "Source video ({source_fps:.1} FPS) is already at or above your selected export target ({target_fps} FPS). Choose a higher Target FPS to synthesize intermediate frames."
      ));
    }

    let (cache_root, _, _) = resolve_rife_cache_dir(&app_clone)?;
    fs::create_dir_all(&cache_root).map_err(|e| format!("Failed to prepare workspace: {e}"))?;

    let key = cache_key(&source_cli, target_fps, gpu);
    let cached_mp4_name = format!("{key}_{target_fps}fps.mp4");
    let cached_mp4 = normalize_win_pathbuf(cache_root.join(&cached_mp4_name));

    // Stage into a sibling temporary file and atomically rename on completion so cancelled/failed exports never corrupt existing files.
    let part_name = format!(
      ".{}.stitch_part_{job_gen}.mp4",
      final_out
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("liquidflow")
    );
    let temp_part = normalize_win_pathbuf(
      final_out
        .parent()
        .map(|p| p.join(&part_name))
        .unwrap_or_else(|| cache_root.join(&part_name)),
    );

    if cached_mp4.is_file() && cached_mp4.metadata().map(|m| m.len() > 1024).unwrap_or(false) {
      emit_rife_export_progress(
        &app_clone,
        &source_path,
        &final_out_str,
        target_fps,
        source_fps,
        duration_sec,
        "encode",
        92,
        0,
        0,
        target_fps as f64,
        "Copying cached RIFE render to export destination...".into(),
      );
      if let Err(copy_err) = fs::copy(&cached_mp4, &temp_part) {
        let _ = fs::remove_file(&temp_part);
        return Err(format!("Failed to write export file: {copy_err}"));
      }
      if job_gen != ACTIVE_RIFE_EXPORT_GEN.load(Ordering::SeqCst) {
        let _ = fs::remove_file(&temp_part);
        return Err("RIFE video export cancelled.".into());
      }
      if let Err(rename_err) = fs::rename(&temp_part, &final_out) {
        if let Err(copy2_err) = fs::copy(&temp_part, &final_out) {
          let _ = fs::remove_file(&temp_part);
          return Err(format!("Failed to finalize export file ({rename_err} / {copy2_err})"));
        }
        let _ = fs::remove_file(&temp_part);
      }
      let expected_frames = if duration_sec > 0.0 {
        (duration_sec * (target_fps as f64)).round() as u64
      } else {
        0
      };
      emit_rife_export_progress(
        &app_clone,
        &source_path,
        &final_out_str,
        target_fps,
        source_fps,
        duration_sec,
        "done",
        100,
        expected_frames,
        expected_frames,
        target_fps as f64,
        format!("Exported {target_fps}Hz RIFE video from local cache."),
      );
      return Ok(RifeExportResult {
        output_path: final_out_str,
        source_fps,
        target_fps,
        frames_generated: expected_frames,
        encoder_used: "cached-mp4".into(),
        elapsed_ms: started.elapsed().as_millis() as u64,
        reused_cache: true,
      });
    }

    let expected_in_frames = if duration_sec > 0.0 {
      (duration_sec * source_fps).round().max(1.0) as u64
    } else {
      0
    };

    let export_work_name = format!("export_work_{key}_{job_gen}");
    let _export_guard = ActiveCacheEntryGuard::new(std::slice::from_ref(&export_work_name));
    let work_dir = normalize_win_pathbuf(cache_root.join(&export_work_name));
    let in_frames = work_dir.join("in_frames");
    let out_frames = work_dir.join("out_frames");
    fs::create_dir_all(&in_frames).map_err(|e| e.to_string())?;
    fs::create_dir_all(&out_frames).map_err(|e| e.to_string())?;

    emit_rife_export_progress(
      &app_clone,
      &source_path,
      &final_out_str,
      target_fps,
      source_fps,
      duration_sec,
      "extract",
      4,
      0,
      expected_in_frames,
      0.0,
      "Extracting source frames with FFmpeg...".into(),
    );

    let extract_log = work_dir.join("extract.log");
    let extract_stderr = fs::File::create(&extract_log).map_err(|e| e.to_string())?;
    let extract_pattern = normalize_win_path_str(&in_frames.join("frame_%08d.jpg"));
    let mut extract_cmd = Command::new(&ffmpeg);
    extract_cmd
      .args([
        "-y",
        "-hide_banner",
        "-loglevel",
        "warning",
        "-i",
        &source_cli,
        "-qscale:v",
        "2",
        &extract_pattern,
      ])
      .stdout(Stdio::null())
      .stderr(Stdio::from(extract_stderr));
    apply_no_window_flags(&mut extract_cmd);

    let mut extract_child = extract_cmd
      .spawn()
      .map_err(|e| format!("Failed to run FFmpeg frame extraction: {e}"))?;

    let extract_start = Instant::now();
    let extract_status = loop {
      if job_gen != ACTIVE_RIFE_EXPORT_GEN.load(Ordering::SeqCst) {
        let _ = extract_child.kill();
        let _ = extract_child.wait();
        let _ = fs::remove_dir_all(&work_dir);
        let _ = fs::remove_file(&temp_part);
        return Err("RIFE video export cancelled.".into());
      }
      match extract_child.try_wait() {
        Ok(Some(status)) => break status,
        Ok(None) => {
          let extracted_now = fs::read_dir(&in_frames).map(|rd| rd.count() as u64).unwrap_or(0);
          let elapsed = extract_start.elapsed().as_secs_f64().max(0.25);
          let ext_fps = (extracted_now as f64) / elapsed;
          let pct = if expected_in_frames > 0 {
            let frac = (extracted_now as f64 / expected_in_frames as f64).clamp(0.0, 1.0);
            (5.0 + frac * 30.0).round() as u8
          } else {
            15
          };
          emit_rife_export_progress(
            &app_clone,
            &source_path,
            &final_out_str,
            target_fps,
            source_fps,
            duration_sec,
            "extract",
            pct,
            extracted_now,
            expected_in_frames,
            ext_fps,
            format!("Extracting frames ({extracted_now}) · {ext_fps:.0} fps"),
          );
          std::thread::sleep(Duration::from_millis(300));
        }
        Err(e) => {
          let _ = extract_child.kill();
          let _ = fs::remove_dir_all(&work_dir);
          let _ = fs::remove_file(&temp_part);
          return Err(format!("FFmpeg frame extraction watcher failed: {e}"));
        }
      }
    };

    if !extract_status.success() {
      let err_tail = read_log_tail(&extract_log, 600);
      let _ = fs::remove_dir_all(&work_dir);
      let _ = fs::remove_file(&temp_part);
      return Err(if err_tail.is_empty() {
        "FFmpeg failed to extract frames for RIFE export.".into()
      } else {
        format!("FFmpeg extract error: {err_tail}")
      });
    }

    let input_count = fs::read_dir(&in_frames)
      .map_err(|e| e.to_string())?
      .count() as u64;
    if input_count == 0 {
      let _ = fs::remove_dir_all(&work_dir);
      let _ = fs::remove_file(&temp_part);
      return Err("FFmpeg extracted 0 frames from source video.".into());
    }

    let ratio = (target_fps as f64) / source_fps.max(1.0);
    let total_target_frames = ((input_count as f64) * ratio)
      .round()
      .max(input_count as f64) as u64;
    let mux_fps = ((total_target_frames as f64) / (input_count as f64)) * source_fps;

    emit_rife_export_progress(
      &app_clone,
      &source_path,
      &final_out_str,
      target_fps,
      source_fps,
      duration_sec,
      "interpolate",
      36,
      0,
      total_target_frames,
      0.0,
      format!("Synthesizing {input_count} -> {total_target_frames} frames via RIFE Vulkan (GPU {gpu})..."),
    );

    let rife_log = work_dir.join("rife.log");
    let rife_stderr = fs::File::create(&rife_log).map_err(|e| e.to_string())?;
    let in_frames_str = normalize_win_path_str(&in_frames);
    let out_frames_str = normalize_win_path_str(&out_frames);
    let mut rife_cmd = Command::new(&rife);
    if let Some(rife_parent) = rife.parent() {
      rife_cmd.current_dir(rife_parent);
    }
    rife_cmd
      .args([
        "-i",
        &in_frames_str,
        "-o",
        &out_frames_str,
        "-n",
        &total_target_frames.to_string(),
        "-m",
        &model_dir_str,
        "-g",
        &gpu.to_string(),
      ])
      .stdout(Stdio::null())
      .stderr(Stdio::from(rife_stderr));
    apply_no_window_flags(&mut rife_cmd);

    let mut rife_child = rife_cmd
      .spawn()
      .map_err(|e| format!("Failed to run rife-ncnn-vulkan: {e}"))?;

    let rife_start = Instant::now();
    let rife_status = loop {
      if job_gen != ACTIVE_RIFE_EXPORT_GEN.load(Ordering::SeqCst) {
        let _ = rife_child.kill();
        let _ = rife_child.wait();
        let _ = fs::remove_dir_all(&work_dir);
        let _ = fs::remove_file(&temp_part);
        return Err("RIFE video export cancelled.".into());
      }
      match rife_child.try_wait() {
        Ok(Some(status)) => break status,
        Ok(None) => {
          let out_now = fs::read_dir(&out_frames).map(|rd| rd.count() as u64).unwrap_or(0);
          let elapsed = rife_start.elapsed().as_secs_f64().max(0.25);
          let gen_fps = (out_now as f64) / elapsed;
          let frac = (out_now as f64 / total_target_frames.max(1) as f64).clamp(0.0, 1.0);
          let pct = (36.0 + frac * 49.0).round() as u8;
          emit_rife_export_progress(
            &app_clone,
            &source_path,
            &final_out_str,
            target_fps,
            source_fps,
            duration_sec,
            "interpolate",
            pct,
            out_now,
            total_target_frames,
            gen_fps,
            format!("RIFE GPU {gpu}: {out_now} / {total_target_frames} frames ({gen_fps:.1} fps)"),
          );
          std::thread::sleep(Duration::from_millis(300));
        }
        Err(e) => {
          let _ = rife_child.kill();
          let _ = fs::remove_dir_all(&work_dir);
          let _ = fs::remove_file(&temp_part);
          return Err(format!("RIFE watcher failed: {e}"));
        }
      }
    };

    let _ = fs::remove_dir_all(&in_frames);

    if !rife_status.success() {
      let err_tail = read_log_tail(&rife_log, 600);
      let _ = fs::remove_dir_all(&work_dir);
      let _ = fs::remove_file(&temp_part);
      return Err(if err_tail.is_empty() {
        "rife-ncnn-vulkan exited with a non-zero status during export.".into()
      } else {
        format!("RIFE export error: {err_tail}")
      });
    }

    let produced_frames = fs::read_dir(&out_frames).map(|rd| rd.count() as u64).unwrap_or(0);
    if produced_frames == 0 {
      let _ = fs::remove_dir_all(&work_dir);
      let _ = fs::remove_file(&temp_part);
      return Err("rife-ncnn-vulkan completed without producing any export frames.".into());
    }
    let rife_avg_fps = (produced_frames as f64) / rife_start.elapsed().as_secs_f64().max(0.05);
    let actual_mux_fps = ((produced_frames as f64) / (input_count as f64)) * source_fps;

    let encoders = detect_hw_h264_encoders(&ffmpeg);
    let preferred_enc = if encoders.iter().any(|e| e == "h264_nvenc") {
      "h264_nvenc"
    } else if encoders.iter().any(|e| e == "h264_amf") {
      "h264_amf"
    } else if encoders.iter().any(|e| e == "h264_qsv") {
      "h264_qsv"
    } else {
      "libx264"
    };

    emit_rife_export_progress(
      &app_clone,
      &source_path,
      &final_out_str,
      target_fps,
      source_fps,
      duration_sec,
      "encode",
      86,
      produced_frames,
      total_target_frames,
      rife_avg_fps,
      format!("Encoding {target_fps}Hz MP4 ({preferred_enc})..."),
    );

    let run_export_mux = |encoder_name: &str| -> Result<(), String> {
      let _ = fs::remove_file(&temp_part);
      let mux_log = work_dir.join("mux_export.log");
      let mux_stderr = fs::File::create(&mux_log).map_err(|e| e.to_string())?;
      let mux_fps_str = format!("{actual_mux_fps:.3}");
      let out_pattern = normalize_win_path_str(&out_frames.join("%08d.png"));
      let temp_part_str = normalize_win_path_str(&temp_part);

      let mut args: Vec<String> = vec![
        "-y".into(),
        "-hide_banner".into(),
        "-loglevel".into(),
        "warning".into(),
        "-framerate".into(),
        mux_fps_str,
        "-i".into(),
        out_pattern,
        "-i".into(),
        source_cli.clone(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "1:a?".into(),
        "-c:v".into(),
        encoder_name.into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
      ];

      match encoder_name {
        "h264_nvenc" => {
          args.extend(["-preset".into(), "p4".into(), "-cq".into(), "18".into()]);
        }
        "h264_amf" => {
          args.extend(["-quality".into(), "balanced".into()]);
        }
        "h264_qsv" => {
          args.extend(["-preset".into(), "fast".into()]);
        }
        _ => {
          args.extend(["-preset".into(), "fast".into(), "-crf".into(), "18".into()]);
        }
      }

      args.extend([
        "-c:a".into(),
        "aac".into(),
        "-movflags".into(),
        "+faststart".into(),
        "-shortest".into(),
        temp_part_str,
      ]);

      let mut mux_cmd = Command::new(&ffmpeg);
      mux_cmd
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::from(mux_stderr));
      apply_no_window_flags(&mut mux_cmd);

      let mut mux_child = mux_cmd
        .spawn()
        .map_err(|e| format!("Failed to encode export MP4 ({encoder_name}): {e}"))?;

      let mut pulse = 0u8;
      let mux_status = loop {
        if job_gen != ACTIVE_RIFE_EXPORT_GEN.load(Ordering::SeqCst) {
          let _ = mux_child.kill();
          let _ = mux_child.wait();
          let _ = fs::remove_file(&temp_part);
          return Err("RIFE video export cancelled.".into());
        }
        match mux_child.try_wait() {
          Ok(Some(status)) => break status,
          Ok(None) => {
            pulse = (pulse + 1).min(12);
            emit_rife_export_progress(
              &app_clone,
              &source_path,
              &final_out_str,
              target_fps,
              source_fps,
              duration_sec,
              "encode",
              (86 + pulse).min(98),
              produced_frames,
              total_target_frames,
              rife_avg_fps,
              format!("Encoding {target_fps}Hz MP4 ({encoder_name})..."),
            );
            std::thread::sleep(Duration::from_millis(350));
          }
          Err(e) => {
            let _ = mux_child.kill();
            let _ = fs::remove_file(&temp_part);
            return Err(format!("FFmpeg encode watcher failed: {e}"));
          }
        }
      };

      if !mux_status.success() {
        let err_tail = read_log_tail(&mux_log, 600);
        let _ = fs::remove_file(&temp_part);
        return Err(if err_tail.is_empty() {
          format!("FFmpeg ({encoder_name}) failed to encode export MP4.")
        } else {
          format!("FFmpeg ({encoder_name}) error: {err_tail}")
        });
      }
      Ok(())
    };

    let mut encoder_used = preferred_enc.to_string();
    let mut mux_res = run_export_mux(preferred_enc);
    if mux_res.is_err() && preferred_enc != "libx264" && job_gen == ACTIVE_RIFE_EXPORT_GEN.load(Ordering::SeqCst) {
      emit_rife_export_progress(
        &app_clone,
        &source_path,
        &final_out_str,
        target_fps,
        source_fps,
        duration_sec,
        "encode",
        88,
        produced_frames,
        total_target_frames,
        rife_avg_fps,
        "Retrying export encode with libx264 fallback...".into(),
      );
      encoder_used = "libx264".into();
      mux_res = run_export_mux("libx264");
    }

    if let Err(err) = mux_res {
      let _ = fs::remove_dir_all(&work_dir);
      let _ = fs::remove_file(&temp_part);
      return Err(err);
    }

    if let Err(e) = fs::rename(&temp_part, &final_out) {
      if let Err(copy_err) = fs::copy(&temp_part, &final_out) {
        let _ = fs::remove_file(&temp_part);
        let _ = fs::remove_dir_all(&work_dir);
        return Err(format!("Failed to save exported MP4 ({e} / {copy_err})"));
      }
      let _ = fs::remove_file(&temp_part);
    }

    // Clean temporary export workspace immediately (do not duplicate final MP4 back into cache)
    let _ = fs::remove_dir_all(&work_dir);

    emit_rife_export_progress(
      &app_clone,
      &source_path,
      &final_out_str,
      target_fps,
      source_fps,
      duration_sec,
      "done",
      100,
      produced_frames,
      total_target_frames,
      rife_avg_fps,
      format!("Saved {target_fps}Hz RIFE video ({produced_frames} frames)"),
    );

    Ok(RifeExportResult {
      output_path: final_out_str,
      source_fps,
      target_fps,
      frames_generated: produced_frames,
      encoder_used,
      elapsed_ms: started.elapsed().as_millis() as u64,
      reused_cache: false,
    })
  })
  .await
  .map_err(|e| format!("RIFE export background worker failed: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  apply_windows_webview2_gpu_flags();
  tauri::Builder::default()
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![
      list_system_drives,
      list_directory_entries,
      scan_native_paths,
      read_native_file_slice,
      set_desktop_gpu_mode,
      get_desktop_gpu_capabilities,
      set_playback_power_priority,
      get_playback_power_priority_status,
      interpolate_clip_fps,
      cancel_liquidflow_job,
      verify_rife_video_files,
      delete_rife_video_file,
      run_liquidflow_self_test,
      clear_interpolated_cache,
      get_liquidflow_cache_stats,
      set_liquidflow_cache_dir,
      pick_liquidflow_cache_folder,
      export_rife_video,
      cancel_rife_export_job,
      pick_rife_save_path,
      pick_rife_source_video,
      pick_rife_output_folder,
      probe_video_file_info,
      reveal_in_file_explorer
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      #[cfg(desktop)]
      app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;

      // Automatic startup cleanup of any leftover RIFE cache from previous crash or abrupt close
      let startup_app = app.handle().clone();
      std::thread::spawn(move || {
        cleanup_all_rife_caches_lifecycle(&startup_app);
      });
      Ok(())
    })
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { .. } = event {
        ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst);
        ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
        if has_any_active_cache_job() {
          std::thread::sleep(Duration::from_millis(120));
        }
        cleanup_all_rife_caches_lifecycle(window.app_handle());
      }
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app_handle, event| {
      if let tauri::RunEvent::Exit = event {
        let _ = apply_native_playback_power_state(false, false);
        ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst);
        ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
        if has_any_active_cache_job() {
          std::thread::sleep(Duration::from_millis(120));
        }
        cleanup_all_rife_caches_lifecycle(app_handle);
      }
    });
}
