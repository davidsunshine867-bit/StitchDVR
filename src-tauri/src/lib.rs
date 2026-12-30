use serde::Serialize;
use std::collections::{HashSet, hash_map::DefaultHasher};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{Emitter, Manager};

mod casting;
mod exiftool;
mod filmstrip;
mod mp4_dates;
mod multiscreen;
mod steam_dash;
mod window_watchdog;
mod youtube;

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
  #[serde(skip_serializing_if = "Option::is_none")]
  pub entry_type: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_folder: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_duration_sec: Option<f64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_min_chunk: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_max_chunk: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_chunk_count: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_has_audio: Option<bool>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_app_id: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_kind: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub steam_dash_nominal_seg_sec: Option<f64>,
}

static ACTIVE_LIQUIDFLOW_JOB_GEN: AtomicU64 = AtomicU64::new(0);
static CAPTION_PRIORITY_BOOST: AtomicBool = AtomicBool::new(false);
static ACTIVE_CAPTION_PIDS: OnceLock<Mutex<Vec<u32>>> = OnceLock::new();

fn active_caption_pids() -> &'static Mutex<Vec<u32>> {
  ACTIVE_CAPTION_PIDS.get_or_init(|| Mutex::new(Vec::new()))
}

#[cfg(target_os = "windows")]
fn set_windows_process_priority(pid: u32, high: bool) {
  #[link(name = "kernel32")]
  unsafe extern "system" {
    fn OpenProcess(
      dw_desired_access: u32,
      b_inherit_handle: i32,
      dw_process_id: u32,
    ) -> *mut std::ffi::c_void;
    fn SetPriorityClass(h_process: *mut std::ffi::c_void, dw_priority_class: u32) -> i32;
    fn CloseHandle(h_object: *mut std::ffi::c_void) -> i32;
  }

  const PROCESS_SET_INFORMATION: u32 = 0x0200;
  const HIGH_PRIORITY_CLASS: u32 = 0x0000_0080;
  const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
  let flag = if high {
    HIGH_PRIORITY_CLASS
  } else {
    ABOVE_NORMAL_PRIORITY_CLASS
  };
  unsafe {
    let handle = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
    if !handle.is_null() {
      let _ = SetPriorityClass(handle, flag);
      let _ = CloseHandle(handle);
    }
  }
}

#[cfg(not(target_os = "windows"))]
fn set_windows_process_priority(_pid: u32, _high: bool) {}

fn apply_caption_priority_flags(cmd: &mut Command) {
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const HIGH_PRIORITY_CLASS: u32 = 0x0000_0080;
    const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
    let boost = CAPTION_PRIORITY_BOOST.load(Ordering::SeqCst);
    let prio = if boost {
      HIGH_PRIORITY_CLASS
    } else {
      ABOVE_NORMAL_PRIORITY_CLASS
    };
    cmd.creation_flags(CREATE_NO_WINDOW | prio);
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = cmd;
  }
}

fn run_caption_command_with_output(mut cmd: Command) -> Option<std::process::Output> {
  apply_caption_priority_flags(&mut cmd);
  cmd.stdin(Stdio::null());
  cmd.stdout(Stdio::piped());
  cmd.stderr(Stdio::piped());

  let child = cmd.spawn().ok()?;
  let pid = child.id();
  if let Ok(mut pids) = active_caption_pids().lock() {
    pids.push(pid);
  }
  // Re-apply in case hover boost flipped true right between spawn setup and registration
  if CAPTION_PRIORITY_BOOST.load(Ordering::SeqCst) {
    set_windows_process_priority(pid, true);
  }

  let out = child.wait_with_output().ok();
  if let Ok(mut pids) = active_caption_pids().lock() {
    pids.retain(|&id| id != pid);
  }
  out
}

fn subtitle_cache_file_path(clean: &str, stream_index: u32) -> Option<PathBuf> {
  let meta = fs::metadata(clean).ok()?;
  let mtime = meta
    .modified()
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_secs())
    .unwrap_or(0);
  let mut hash: u64 = 0xcbf29ce484222325;
  for b in format!("{clean}|{}|{mtime}|{stream_index}", meta.len()).as_bytes() {
    hash ^= *b as u64;
    hash = hash.wrapping_mul(0x100000001b3);
  }
  let cache_dir = std::env::temp_dir().join("stitchdvr-subtitle-cache");
  let _ = fs::create_dir_all(&cache_dir);
  Some(cache_dir.join(format!("sub_{hash:016x}_s{stream_index}.vtt")))
}

fn read_cached_subtitle_vtt(cache_path: &Path) -> Option<String> {
  let meta = fs::metadata(cache_path).ok()?;
  if meta.len() == 0 || meta.len() > 8 * 1024 * 1024 {
    return None;
  }
  fs::read_to_string(cache_path).ok().filter(|s| !s.trim().is_empty())
}

#[tauri::command]
fn set_caption_priority_boost(boost: bool) -> bool {
  CAPTION_PRIORITY_BOOST.store(boost, Ordering::SeqCst);
  let pids: Vec<u32> = active_caption_pids()
    .lock()
    .map(|guard| guard.clone())
    .unwrap_or_default();
  for pid in pids {
    set_windows_process_priority(pid, boost);
  }
  boost
}

fn terminate_active_caption_pids() {
  let pids: Vec<u32> = active_caption_pids()
    .lock()
    .map(|guard| guard.clone())
    .unwrap_or_default();
  for pid in pids {
    win_instance_isolation::terminate_pid(pid);
  }
}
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

#[tauri::command(async)]
fn list_system_drives() -> Vec<SystemDriveInfo> {
  enumerate_windows_drives()
}

#[tauri::command(async)]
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
      let media_type = if steam_dash::detect_steam_dash_folder(&entry_path).is_some() {
        "steam_dash".to_string()
      } else {
        "folder".to_string()
      };
      entries.push(DirEntryInfo {
        name,
        path: entry_path.to_string_lossy().to_string(),
        is_dir: true,
        size: 0,
        modified_ms: modified_ms_from_meta(&meta),
        media_type,
      });
    } else if meta.is_file() {
      if steam_dash::is_steam_dash_fragment_name(&name) {
        continue;
      }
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

// Tauri runs plain (non-async) commands on the window's own thread, so any command that touches
// the disk or starts a process must be `async`; otherwise the whole window freezes until it returns.
// Walking a large library can take many seconds, so it gets a dedicated blocking thread.
#[tauri::command]
async fn scan_native_paths(
  paths: Vec<String>,
  include_photos: bool,
  include_videos: bool,
  include_subfolders: bool,
) -> Result<Vec<NativeMediaEntry>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    scan_native_paths_blocking(paths, include_photos, include_videos, include_subfolders)
  })
  .await
  .map_err(|e| format!("Folder scan failed: {e}"))?
}

fn scan_native_paths_blocking(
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
      let file_name = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
      // Never index raw Steam DASH fragment files (.m4s) as standalone items
      if steam_dash::is_steam_dash_fragment_name(&file_name) {
        continue;
      }
      // If user explicitly picked session.mpd inside a Steam recording folder, emit the bundle entry
      if file_name.eq_ignore_ascii_case("session.mpd") && include_videos {
        if let Some(parent) = root.parent() {
          if let Some(info) = steam_dash::detect_steam_dash_folder(parent) {
            let rel_name = parent
              .file_name()
              .and_then(|n| n.to_str())
              .unwrap_or("session")
              .to_string();
            results.push(NativeMediaEntry {
              path: info.mpd_path.clone(),
              relative_path: format!("{rel_name}/session.mpd"),
              name: info.display_name,
              size: info.total_bytes,
              modified_ms: info.start_timestamp_ms,
              entry_type: Some("steam_dash".to_string()),
              steam_dash_folder: Some(info.folder_path),
              steam_dash_duration_sec: Some(info.duration_sec),
              steam_dash_min_chunk: Some(info.min_chunk),
              steam_dash_max_chunk: Some(info.max_chunk),
              steam_dash_chunk_count: Some(info.video_chunk_count),
              steam_dash_has_audio: Some(info.has_audio),
              steam_dash_app_id: info.app_id,
              steam_dash_kind: Some(info.kind),
              steam_dash_nominal_seg_sec: Some(info.nominal_segment_sec),
            });
            continue;
          }
        }
      }
      let ext = extension_lower(&root);
      let is_pic = include_photos && is_photo_ext(&ext);
      let is_vid = include_videos && is_video_ext(&ext);
      if is_pic || is_vid {
        let parent_name = root
          .parent()
          .and_then(|p| p.file_name())
          .and_then(|n| n.to_str())
          .unwrap_or("");
        let relative_path = if parent_name.is_empty() {
          file_name.clone()
        } else {
          format!("{}/{}", parent_name, file_name)
        };
        results.push(NativeMediaEntry {
          path: root.to_string_lossy().to_string(),
          relative_path,
          name: file_name,
          size: root_meta.len(),
          modified_ms: modified_ms_from_meta(&root_meta),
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
    while let Some((dir_path, _is_root)) = stack.pop() {
      // Detect Steam Game Recording MPEG-DASH bundle folders (session.mpd + init-stream0.m4s)
      if let Some(info) = steam_dash::detect_steam_dash_folder(&dir_path) {
        if include_videos {
          let rel_from_root = dir_path
            .strip_prefix(&root)
            .ok()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
          let relative_path = if rel_from_root.is_empty() {
            format!("{}/session.mpd", root_folder_name)
          } else if root_folder_name.is_empty() {
            format!("{}/session.mpd", rel_from_root)
          } else {
            format!("{}/{}/session.mpd", root_folder_name, rel_from_root)
          };
          results.push(NativeMediaEntry {
            path: info.mpd_path.clone(),
            relative_path,
            name: info.display_name,
            size: info.total_bytes,
            modified_ms: info.start_timestamp_ms,
            entry_type: Some("steam_dash".to_string()),
            steam_dash_folder: Some(info.folder_path),
            steam_dash_duration_sec: Some(info.duration_sec),
            steam_dash_min_chunk: Some(info.min_chunk),
            steam_dash_max_chunk: Some(info.max_chunk),
            steam_dash_chunk_count: Some(info.video_chunk_count),
            steam_dash_has_audio: Some(info.has_audio),
            steam_dash_app_id: info.app_id,
            steam_dash_kind: Some(info.kind),
            steam_dash_nominal_seg_sec: Some(info.nominal_segment_sec),
          });
        }
        // Never emit raw .m4s fragments from inside a Steam DASH bundle
        continue;
      }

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
          if include_subfolders {
            stack.push((entry_path, false));
          }
        } else if meta.is_file() {
          if steam_dash::is_steam_dash_fragment_name(&file_name) {
            continue;
          }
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
          });
        }
      }
    }
  }

  Ok(results)
}

/// For each group of paths, the position of the first file that exists, or 0 if none does.
#[tauri::command(async)]
fn first_existing_paths(groups: Vec<Vec<String>>) -> Vec<usize> {
  groups
    .iter()
    .map(|paths| paths.iter().position(|p| Path::new(p).is_file()).unwrap_or(0))
    .collect()
}

#[tauri::command(async)]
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
  pub persisted_webview2_preset: Option<String>,
  pub webview2_preset_effective: String,
  pub windows_build_number: Option<u32>,
  pub ffmpeg_sidecar_available: bool,
  pub ffmpeg_hw_accels: Vec<String>,
  pub recommended_restart_mode: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OsPowerThrottlingProbe {
  pub supported: bool,
  pub ac_line_status: Option<String>,
  pub battery_flag: Option<String>,
  pub battery_life_percent: Option<u8>,
  pub system_status_saver: Option<bool>,
  pub active_power_scheme: Option<String>,
  pub windows_build_number: Option<u32>,
  pub priority_class: String,
  pub eco_qos_disabled: bool,
  pub display_wake_lock: bool,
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

fn webview2_preset_config_path() -> Option<PathBuf> {
  #[cfg(target_os = "windows")]
  {
    let base = std::env::var_os("LOCALAPPDATA")?;
    return Some(
      PathBuf::from(base)
        .join("com.ds867.stitchdvr")
        .join("webview2_compositor_preset.txt"),
    );
  }
  #[cfg(not(target_os = "windows"))]
  {
    let base = std::env::var_os("XDG_CONFIG_HOME")
      .map(PathBuf::from)
      .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(
      base
        .join("com.ds867.stitchdvr")
        .join("webview2_compositor_preset.txt"),
    )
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

fn read_persisted_webview2_preset() -> Option<String> {
  let path = webview2_preset_config_path()?;
  let raw = fs::read_to_string(path).ok()?;
  let trimmed = raw.trim().to_ascii_lowercase();
  match trimmed.as_str() {
    "win10-auto" | "native-dcomp" | "compat-no-dcomp" => Some(trimmed),
    _ => None,
  }
}

fn detect_windows_build_number() -> Option<u32> {
  #[cfg(target_os = "windows")]
  {
    #[repr(C)]
    struct OsVersionInfoExW {
      dw_os_version_info_size: u32,
      dw_major_version: u32,
      dw_minor_version: u32,
      dw_build_number: u32,
      dw_platform_id: u32,
      sz_csd_version: [u16; 128],
      w_service_pack_major: u16,
      w_service_pack_minor: u16,
      w_suite_mask: u16,
      w_product_type: u8,
      w_reserved: u8,
    }
    #[link(name = "ntdll")]
    unsafe extern "system" {
      fn RtlGetVersion(lp_version_information: *mut OsVersionInfoExW) -> i32;
    }
    let mut info: OsVersionInfoExW = unsafe { std::mem::zeroed() };
    info.dw_os_version_info_size = std::mem::size_of::<OsVersionInfoExW>() as u32;
    let status = unsafe { RtlGetVersion(&mut info) };
    if status == 0 && info.dw_build_number > 0 {
      return Some(info.dw_build_number);
    }
    None
  }
  #[cfg(not(target_os = "windows"))]
  {
    None
  }
}

fn resolve_effective_webview2_preset(persisted: Option<&str>) -> String {
  match persisted.unwrap_or("win10-auto") {
    "native-dcomp" => "native-dcomp".to_string(),
    "compat-no-dcomp" => "compat-no-dcomp".to_string(),
    _ => {
      // Default Windows 10/11 to compat-no-dcomp so DirectComposition Video Overlays / DCompPresenter
      // cannot promote 10-bit HEVC/4K streams into an isolated Windows MPO plane that stalls when controls
      // and cursor auto-hide in fullscreen. Users can still explicitly A/B test native-dcomp in Settings.
      "compat-no-dcomp".to_string()
    }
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
    if preserve_active {
      if let Ok(meta) = entry.metadata() {
        if let Ok(modified) = meta.modified() {
          if let Ok(age) = modified.elapsed() {
            if age < Duration::from_secs(60) {
              skipped_active = skipped_active.saturating_add(1);
              continue;
            }
          }
        }
      }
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

/// Safely deletes leftover StitchDVR-owned temp files/folders from the OS temp directory
/// (e.g. C:\Users\<user>\AppData\Local\Temp) while ignoring non-StitchDVR files and any
/// files currently locked by an active process or installer.
fn cleanup_stitch_temp_dir_files() {
  let temp_root = std::env::temp_dir();
  let Ok(entries) = fs::read_dir(&temp_root) else {
    return;
  };
  for entry in entries.flatten() {
    let raw_name = entry.file_name().to_string_lossy().to_string();
    let lower = raw_name.to_ascii_lowercase();
    // Preserve persistent rolling diagnostic log directories across closes/restarts
    // (oldest files are already rotated cleanly by diag_append_rolling_log).
    if lower == "stitchdvr-diagnostics"
      || lower == "stitchdvr-rolling-diagnostics"
      || lower.starts_with("stitchdvr-diagnostics")
    {
      continue;
    }
    let is_stitch_temp =
      lower.starts_with("stitchdvr") ||
      lower.starts_with("stitch-dvr") ||
      lower.starts_with("stitch_dvr") ||
      lower.starts_with("stitch_rife") ||
      lower.starts_with("liquidflow");
    if !is_stitch_temp {
      continue;
    }
    let path = entry.path();
    // Skip very recent files (< 60s old) so an in-flight download or active updater installer isn't disrupted
    if let Ok(meta) = entry.metadata() {
      if let Ok(modified) = meta.modified() {
        if let Ok(age) = modified.elapsed() {
          if age < std::time::Duration::from_secs(60) {
            continue;
          }
        }
      }
      if meta.is_file() {
        let _ = fs::remove_file(&path);
      } else if meta.is_dir() {
        let _ = fs::remove_dir_all(&path);
      }
    }
  }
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
      if let Ok(meta) = fs::metadata(&legacy_selftest) {
        let recent = meta.modified().ok().and_then(|t| t.elapsed().ok()).map(|a| a < Duration::from_secs(60)).unwrap_or(false);
        if !recent {
          let _ = fs::remove_dir_all(&legacy_selftest);
        }
      }
    }
  }
  for dir in dirs {
    let _ = cleanup_rife_cache_dir(&dir, true);
  }
  cleanup_stitch_temp_dir_files();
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

    #[repr(C)]
    struct ProcessEntry32W {
      dw_size: u32,
      cnt_usage: u32,
      th32_process_id: u32,
      th32_default_heap_id: usize,
      th32_module_id: u32,
      cnt_threads: u32,
      th32_parent_process_id: u32,
      pc_pri_class_base: i32,
      dw_flags: u32,
      sz_exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
      fn GetCurrentProcess() -> *mut std::ffi::c_void;
      fn GetCurrentProcessId() -> u32;
      fn OpenProcess(
        dw_desired_access: u32,
        b_inherit_handle: i32,
        dw_process_id: u32,
      ) -> *mut std::ffi::c_void;
      fn CloseHandle(h_object: *mut std::ffi::c_void) -> i32;
      fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut std::ffi::c_void;
      fn Process32FirstW(h_snapshot: *mut std::ffi::c_void, lppe: *mut ProcessEntry32W) -> i32;
      fn Process32NextW(h_snapshot: *mut std::ffi::c_void, lppe: *mut ProcessEntry32W) -> i32;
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
    const NORMAL_PRIORITY_CLASS: u32 = 0x0000_0020;
    const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const PROCESS_SET_INFORMATION: u32 = 0x0200;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    let invalid_handle_value = (-1isize) as *mut std::ffi::c_void;

    let _ = fullscreen;
    let host_priority_flag = ABOVE_NORMAL_PRIORITY_CLASS;
    let child_priority_flag = if active {
      ABOVE_NORMAL_PRIORITY_CLASS
    } else {
      NORMAL_PRIORITY_CLASS
    };
    let priority_label = if active && fullscreen {
      "ABOVE_NORMAL_PRIORITY_CLASS (Host + WebView2 EcoQoS Off)".to_string()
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
      let _ = SetPriorityClass(proc_handle, host_priority_flag);
      let self_ok = SetProcessInformation(
        proc_handle,
        PROCESS_POWER_THROTTLING,
        (&throttling as *const ProcessPowerThrottlingState).cast::<std::ffi::c_void>(),
        std::mem::size_of::<ProcessPowerThrottlingState>() as u32,
      ) != 0;

      // Also opt all descendant WebView2 processes (GPU, Renderer, MediaFoundation utility decoders)
      // out of Windows Efficiency Mode (EcoQoS) and elevate them during active playback so fullscreen
      // idle cursor/controls never cause OS background throttling of child decoder processes.
      let root_pid = GetCurrentProcessId();
      let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
      if !snap.is_null() && snap != invalid_handle_value {
        let mut edges: Vec<(u32, u32)> = Vec::new();
        let mut entry: ProcessEntry32W = std::mem::zeroed();
        entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        if Process32FirstW(snap, &mut entry) != 0 {
          loop {
            if entry.th32_process_id != 0 {
              edges.push((entry.th32_process_id, entry.th32_parent_process_id));
            }
            entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
            if Process32NextW(snap, &mut entry) == 0 {
              break;
            }
          }
        }
        CloseHandle(snap);

        let mut descendant_pids: Vec<u32> = Vec::new();
        let mut frontier: Vec<u32> = vec![root_pid];
        let mut seen: HashSet<u32> = HashSet::new();
        seen.insert(root_pid);
        while let Some(parent_pid) = frontier.pop() {
          for &(pid, ppid) in &edges {
            if ppid == parent_pid && seen.insert(pid) {
              descendant_pids.push(pid);
              frontier.push(pid);
              if descendant_pids.len() >= 128 {
                break;
              }
            }
          }
          if descendant_pids.len() >= 128 {
            break;
          }
        }

        for child_pid in descendant_pids {
          let mut child_h = OpenProcess(
            PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            child_pid,
          );
          if child_h.is_null() {
            child_h = OpenProcess(PROCESS_SET_INFORMATION, 0, child_pid);
          }
          if !child_h.is_null() {
            let _ = SetPriorityClass(child_h, child_priority_flag);
            let _ = SetProcessInformation(
              child_h,
              PROCESS_POWER_THROTTLING,
              (&throttling as *const ProcessPowerThrottlingState).cast::<std::ffi::c_void>(),
              std::mem::size_of::<ProcessPowerThrottlingState>() as u32,
            );
            CloseHandle(child_h);
          }
        }
      }

      self_ok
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
async fn set_playback_power_priority(
  app: tauri::AppHandle,
  active: bool,
  fullscreen: bool,
) -> Result<PlaybackPowerPriorityStatus, String> {
  window_watchdog::run_off_window_thread(app, "set_playback_power_priority", move || {
    apply_native_playback_power_state(active, fullscreen)
  })
  .await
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
        "ABOVE_NORMAL_PRIORITY_CLASS (Fullscreen Balanced)".to_string()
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

// Launches powercfg.exe and waits for it, so it must never run on the window thread.
#[tauri::command]
async fn get_os_power_throttling_probe(app: tauri::AppHandle) -> Result<OsPowerThrottlingProbe, String> {
  window_watchdog::run_off_window_thread(app, "get_os_power_throttling_probe", os_power_throttling_probe).await
}

fn os_power_throttling_probe() -> OsPowerThrottlingProbe {
  let prio = get_playback_power_priority_status();
  let win_build = detect_windows_build_number();
  #[cfg(target_os = "windows")]
  {
    #[repr(C)]
    struct SystemPowerStatus {
      ac_line_status: u8,
      battery_flag: u8,
      battery_life_percent: u8,
      system_status_flag: u8,
      battery_life_time: u32,
      battery_full_life_time: u32,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
      fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> i32;
    }

    let mut sps: SystemPowerStatus = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetSystemPowerStatus(&mut sps) } != 0;
    let ac_line_status = if ok {
      Some(
        match sps.ac_line_status {
          0 => "battery",
          1 => "AC",
          _ => "unknown",
        }
        .to_string(),
      )
    } else {
      None
    };
    let battery_flag = if ok {
      Some(
        if sps.battery_flag == 128 {
          "no-battery"
        } else if sps.battery_flag == 255 {
          "unknown"
        } else if (sps.battery_flag & 8) != 0 {
          "charging"
        } else {
          "present"
        }
        .to_string(),
      )
    } else {
      None
    };
    let battery_life_percent = if ok && sps.battery_life_percent <= 100 {
      Some(sps.battery_life_percent)
    } else {
      None
    };
    let system_status_saver = if ok {
      Some(sps.system_status_flag == 1)
    } else {
      None
    };

    let active_power_scheme = {
      let mut cmd = Command::new("powercfg");
      cmd.arg("/getactivescheme");
      apply_no_window_flags(&mut cmd);
      cmd.output().ok().and_then(|out| {
        if !out.status.success() {
          return None;
        }
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(s) }
      })
    };

    return OsPowerThrottlingProbe {
      supported: true,
      ac_line_status,
      battery_flag,
      battery_life_percent,
      system_status_saver,
      active_power_scheme,
      windows_build_number: win_build,
      priority_class: prio.priority_class,
      eco_qos_disabled: prio.eco_qos_disabled,
      display_wake_lock: prio.display_wake_lock,
    };
  }
  #[cfg(not(target_os = "windows"))]
  {
    OsPowerThrottlingProbe {
      supported: false,
      ac_line_status: None,
      battery_flag: None,
      battery_life_percent: None,
      system_status_saver: None,
      active_power_scheme: None,
      windows_build_number: win_build,
      priority_class: prio.priority_class,
      eco_qos_disabled: prio.eco_qos_disabled,
      display_wake_lock: prio.display_wake_lock,
    }
  }
}

#[cfg(target_os = "windows")]
mod win_kiosk_lock {
  use std::ffi::c_void;
  use std::sync::OnceLock;
  use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
  use std::time::Duration;
  use tauri::Manager;

  pub static LOCK_GUARD_ACTIVE: AtomicBool = AtomicBool::new(false);
  pub static MAINTAIN_FULLSCREEN_ACTIVE: AtomicBool = AtomicBool::new(false);
  static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
  static HOOK_THREAD_STARTED: OnceLock<()> = OnceLock::new();
  static RECOVERY_THREAD_RUNNING: AtomicBool = AtomicBool::new(false);
  static OUR_MAIN_HWND: AtomicUsize = AtomicUsize::new(0);

  const WH_KEYBOARD_LL: i32 = 13;
  const WM_KEYDOWN: usize = 0x0100;
  const WM_KEYUP: usize = 0x0101;
  const WM_SYSKEYDOWN: usize = 0x0104;
  const WM_SYSKEYUP: usize = 0x0105;
  const WM_APP_SYNC_HOOK: u32 = 0x8001;

  const VK_TAB: u32 = 0x09;
  const VK_CONTROL: i32 = 0x11;
  const VK_LCONTROL: i32 = 0xA2;
  const VK_RCONTROL: i32 = 0xA3;
  const VK_ESCAPE: u32 = 0x1B;
  const VK_LWIN: u32 = 0x5B;
  const VK_RWIN: u32 = 0x5C;
  const VK_APPS: u32 = 0x5D;
  const VK_F4: u32 = 0x73;
  const VK_F11: u32 = 0x7A;
  const LLKHF_ALTDOWN: u32 = 0x20;
  const LLKHF_INJECTED: u32 = 0x10;
  const KEYEVENTF_KEYUP: u32 = 0x0002;
  const DESKTOP_READOBJECTS: u32 = 0x0001;
  const STITCH_INJECTED_ESC_MAGIC: usize = 0x5354_4954_4348_4553;

  type HookProc = unsafe extern "system" fn(code: i32, w_param: usize, l_param: isize) -> isize;

  #[repr(C)]
  struct KbdLlHookStruct {
    vk_code: u32,
    _scan_code: u32,
    flags: u32,
    _time: u32,
    dw_extra_info: usize,
  }

  #[repr(C)]
  struct Point {
    _x: i32,
    _y: i32,
  }

  #[repr(C)]
  struct Msg {
    _hwnd: *mut c_void,
    message: u32,
    _w_param: usize,
    _l_param: isize,
    _time: u32,
    _pt: Point,
  }

  #[link(name = "kernel32")]
  unsafe extern "system" {
    fn GetCurrentThreadId() -> u32;
    fn GetCurrentProcessId() -> u32;
    fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
  }

  #[link(name = "user32")]
  unsafe extern "system" {
    fn SetWindowsHookExW(
      id_hook: i32,
      lpfn: Option<HookProc>,
      hmod: *mut c_void,
      dw_thread_id: u32,
    ) -> *mut c_void;
    fn UnhookWindowsHookEx(hhk: *mut c_void) -> i32;
    fn CallNextHookEx(
      hhk: *mut c_void,
      n_code: i32,
      w_param: usize,
      l_param: isize,
    ) -> isize;
    fn GetAsyncKeyState(v_key: i32) -> i16;
    fn PeekMessageW(
      lp_msg: *mut Msg,
      h_wnd: *mut c_void,
      w_msg_filter_min: u32,
      w_msg_filter_max: u32,
      w_remove_msg: u32,
    ) -> i32;
    fn GetMessageW(
      lp_msg: *mut Msg,
      h_wnd: *mut c_void,
      w_msg_filter_min: u32,
      w_msg_filter_max: u32,
    ) -> i32;
    fn TranslateMessage(lp_msg: *const Msg) -> i32;
    fn DispatchMessageW(lp_msg: *const Msg) -> isize;
    fn PostThreadMessageW(
      id_thread: u32,
      msg: u32,
      w_param: usize,
      l_param: isize,
    ) -> i32;
    fn GetForegroundWindow() -> *mut c_void;
    fn GetWindowThreadProcessId(
      h_wnd: *mut c_void,
      lpdw_process_id: *mut u32,
    ) -> u32;
    fn GetClassNameW(
      h_wnd: *mut c_void,
      lp_class_name: *mut u16,
      n_max_count: i32,
    ) -> i32;
    fn AttachThreadInput(
      id_attach: u32,
      id_attach_to: u32,
      f_attach: i32,
    ) -> i32;
    fn SetForegroundWindow(h_wnd: *mut c_void) -> i32;
    fn BringWindowToTop(h_wnd: *mut c_void) -> i32;
    fn OpenInputDesktop(dw_flags: u32, f_inherit: i32, dw_desired_access: u32) -> *mut c_void;
    fn CloseDesktop(h_desktop: *mut c_void) -> i32;
    fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: u32, dw_extra_info: usize);
  }

  unsafe extern "system" fn low_level_keyboard_proc(
    code: i32,
    w_param: usize,
    l_param: isize,
  ) -> isize {
    if code < 0 || !LOCK_GUARD_ACTIVE.load(Ordering::SeqCst) {
      return unsafe { CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param) };
    }

    let is_key_msg =
      w_param == WM_KEYDOWN || w_param == WM_KEYUP || w_param == WM_SYSKEYDOWN || w_param == WM_SYSKEYUP;
    if !is_key_msg || l_param == 0 {
      return unsafe { CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param) };
    }

    let kb = unsafe { &*(l_param as *const KbdLlHookStruct) };

    if (kb.flags & LLKHF_INJECTED) != 0
      && kb.vk_code == VK_ESCAPE
      && kb.dw_extra_info == STITCH_INJECTED_ESC_MAGIC
    {
      return unsafe { CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param) };
    }

    let alt_down = (kb.flags & LLKHF_ALTDOWN) != 0;
    let ctrl_down = unsafe {
      GetAsyncKeyState(VK_CONTROL) < 0
        || GetAsyncKeyState(VK_LCONTROL) < 0
        || GetAsyncKeyState(VK_RCONTROL) < 0
    };

    let should_block = matches!(kb.vk_code, VK_LWIN | VK_RWIN | VK_APPS | VK_ESCAPE | VK_F11)
      || (alt_down && matches!(kb.vk_code, VK_TAB | VK_F4))
      || (ctrl_down && kb.vk_code == VK_ESCAPE);

    if should_block {
      return 1;
    }

    unsafe { CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param) }
  }

  fn ensure_hook_thread_started() {
    HOOK_THREAD_STARTED.get_or_init(|| {
      let _ = std::thread::Builder::new()
        .name("stitch-win-lock-hook".to_string())
        .spawn(|| unsafe {
          let mut msg = std::mem::zeroed::<Msg>();
          // Ensure message queue is initialized before publishing thread ID
          let _ = PeekMessageW(&mut msg as *mut Msg, std::ptr::null_mut(), 0, 0, 0);
          let tid = GetCurrentThreadId();
          HOOK_THREAD_ID.store(tid, Ordering::SeqCst);

          let mut hhook: *mut c_void = std::ptr::null_mut();
          if LOCK_GUARD_ACTIVE.load(Ordering::SeqCst) {
            let hmod = GetModuleHandleW(std::ptr::null());
            hhook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(low_level_keyboard_proc), hmod, 0);
          }

          while GetMessageW(&mut msg as *mut Msg, std::ptr::null_mut(), 0, 0) > 0 {
            if msg.message == WM_APP_SYNC_HOOK {
              let should_lock = LOCK_GUARD_ACTIVE.load(Ordering::SeqCst);
              if should_lock && hhook.is_null() {
                let hmod = GetModuleHandleW(std::ptr::null());
                hhook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(low_level_keyboard_proc), hmod, 0);
              } else if !should_lock && !hhook.is_null() {
                let _ = UnhookWindowsHookEx(hhook);
                hhook = std::ptr::null_mut();
              }
              continue;
            }
            let _ = TranslateMessage(&msg as *const Msg);
            let _ = DispatchMessageW(&msg as *const Msg);
          }

          if !hhook.is_null() {
            let _ = UnhookWindowsHookEx(hhook);
          }
        });
    });
  }

  fn sync_hook_state() {
    ensure_hook_thread_started();
    let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
    if tid != 0 {
      unsafe {
        let _ = PostThreadMessageW(tid, WM_APP_SYNC_HOOK, 0, 0);
      }
    }
  }

  pub fn capture_main_hwnd_if_foreground() {
    unsafe {
      let fg = GetForegroundWindow();
      if fg.is_null() {
        return;
      }
      let mut fg_pid: u32 = 0;
      let _ = GetWindowThreadProcessId(fg, &mut fg_pid as *mut u32);
      if fg_pid == GetCurrentProcessId() {
        OUR_MAIN_HWND.store(fg as usize, Ordering::SeqCst);
      }
    }
  }

  fn foreground_class_name(hwnd: *mut c_void) -> String {
    if hwnd.is_null() {
      return String::new();
    }
    let mut buf = [0u16; 128];
    let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if len > 0 {
      String::from_utf16_lossy(&buf[..len as usize])
    } else {
      String::new()
    }
  }

  fn is_shell_popup_class(class_name: &str) -> bool {
    matches!(
      class_name,
      "Windows.UI.Core.CoreWindow"
        | "Shell_TrayWnd"
        | "NotifyIconOverflowWindow"
        | "TaskListThumbnailWnd"
        | "XamlExplorerHostWindow"
        | "TopLevelWindowForOverflowXamlIsland"
        | "StartMenuSizingFrame"
    )
  }

  fn is_secure_desktop_active() -> bool {
    unsafe {
      let h_desk = OpenInputDesktop(0, 0, DESKTOP_READOBJECTS);
      if h_desk.is_null() {
        return true;
      }
      let _ = CloseDesktop(h_desk);
      false
    }
  }

  fn spawn_recovery_loop(app: tauri::AppHandle) {
    if !LOCK_GUARD_ACTIVE.load(Ordering::SeqCst) || !MAINTAIN_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) {
      return;
    }
    if RECOVERY_THREAD_RUNNING
      .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
      .is_err()
    {
      return;
    }

    let _ = std::thread::Builder::new()
      .name("stitch-kiosk-focus-recovery".to_string())
      .spawn(move || {
        loop {
          if !LOCK_GUARD_ACTIVE.load(Ordering::SeqCst)
            || !MAINTAIN_FULLSCREEN_ACTIVE.load(Ordering::SeqCst)
          {
            break;
          }

          let Some(win) = app.get_webview_window("main") else {
            break;
          };

          let is_focused = win.is_focused().unwrap_or(false);
          let is_fs = win.is_fullscreen().unwrap_or(false);
          let our_pid = unsafe { GetCurrentProcessId() };
          let mut fg_pid: u32 = 0;
          let fg_hwnd = unsafe {
            let hwnd = GetForegroundWindow();
            if !hwnd.is_null() {
              let _ = GetWindowThreadProcessId(hwnd, &mut fg_pid as *mut u32);
            }
            hwnd
          };

          if is_focused && is_fs && fg_pid == our_pid {
            break;
          }

          if is_secure_desktop_active() {
            std::thread::sleep(Duration::from_millis(25));
            continue;
          }

          let _ = win.set_always_on_top(true);
          if !is_fs {
            let _ = win.set_fullscreen(true);
          }

          if fg_hwnd.is_null() || fg_pid != our_pid {
            let cls = foreground_class_name(fg_hwnd);
            if is_shell_popup_class(&cls) {
              unsafe {
                keybd_event(VK_ESCAPE as u8, 0, 0, STITCH_INJECTED_ESC_MAGIC);
                keybd_event(VK_ESCAPE as u8, 0, KEYEVENTF_KEYUP, STITCH_INJECTED_ESC_MAGIC);
              }
            }

            let our_hwnd = OUR_MAIN_HWND.load(Ordering::SeqCst) as *mut c_void;
            if !our_hwnd.is_null() {
              unsafe {
                let our_tid = GetCurrentThreadId();
                let mut attached = false;
                let mut fg_tid: u32 = 0;
                if !fg_hwnd.is_null() {
                  fg_tid = GetWindowThreadProcessId(fg_hwnd, std::ptr::null_mut());
                  if fg_tid != 0 && fg_tid != our_tid {
                    attached = AttachThreadInput(our_tid, fg_tid, 1) != 0;
                  }
                }
                let _ = BringWindowToTop(our_hwnd);
                let _ = SetForegroundWindow(our_hwnd);
                if attached {
                  let _ = AttachThreadInput(our_tid, fg_tid, 0);
                }
              }
            }
          }

          let _ = win.set_focus();
          std::thread::sleep(Duration::from_millis(25));
        }
        RECOVERY_THREAD_RUNNING.store(false, Ordering::SeqCst);
      });
  }

  pub fn apply_guard(app: &tauri::AppHandle, locked: bool, maintain_fullscreen: bool) {
    if locked {
      capture_main_hwnd_if_foreground();
    }
    LOCK_GUARD_ACTIVE.store(locked, Ordering::SeqCst);
    MAINTAIN_FULLSCREEN_ACTIVE.store(locked && maintain_fullscreen, Ordering::SeqCst);
    sync_hook_state();

    if let Some(win) = app.get_webview_window("main") {
      if locked && maintain_fullscreen {
        let _ = win.set_always_on_top(true);
        if !win.is_fullscreen().unwrap_or(true) {
          let _ = win.set_fullscreen(true);
        }
        spawn_recovery_loop(app.clone());
      } else {
        let _ = win.set_always_on_top(false);
      }
    }
  }

  pub fn on_main_window_focus_lost(app: &tauri::AppHandle) {
    if LOCK_GUARD_ACTIVE.load(Ordering::SeqCst) && MAINTAIN_FULLSCREEN_ACTIVE.load(Ordering::SeqCst) {
      spawn_recovery_loop(app.clone());
    }
  }

  pub fn force_release_guard() {
    LOCK_GUARD_ACTIVE.store(false, Ordering::SeqCst);
    MAINTAIN_FULLSCREEN_ACTIVE.store(false, Ordering::SeqCst);
    sync_hook_state();
  }
}

#[cfg(not(target_os = "windows"))]
mod win_kiosk_lock {
  use tauri::Manager;

  pub fn capture_main_hwnd_if_foreground() {}

  pub fn apply_guard(app: &tauri::AppHandle, locked: bool, maintain_fullscreen: bool) {
    if let Some(win) = app.get_webview_window("main") {
      if locked && maintain_fullscreen {
        let _ = win.set_always_on_top(true);
        if !win.is_fullscreen().unwrap_or(true) {
          let _ = win.set_fullscreen(true);
        }
      } else {
        let _ = win.set_always_on_top(false);
      }
    }
  }

  pub fn on_main_window_focus_lost(app: &tauri::AppHandle) {
    let _ = app;
  }

  pub fn force_release_guard() {}
}

#[tauri::command]
fn set_pin_lock_kiosk_guard(app: tauri::AppHandle, locked: bool, maintain_fullscreen: bool) {
  win_kiosk_lock::apply_guard(&app, locked, maintain_fullscreen);
}

#[cfg(target_os = "windows")]
mod win_instance_isolation {
  use std::collections::HashSet;
  use std::ffi::c_void;
  use std::fs;
  use std::path::{Path, PathBuf};
  use std::sync::OnceLock;
  use std::time::{Duration, Instant, UNIX_EPOCH};

  #[repr(C)]
  struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
  }

  #[link(name = "kernel32")]
  unsafe extern "system" {
    fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
    fn GetExitCodeProcess(h_process: *mut c_void, lp_exit_code: *mut u32) -> i32;
    fn TerminateProcess(h_process: *mut c_void, u_exit_code: u32) -> i32;
    fn CloseHandle(h_object: *mut c_void) -> i32;
    fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
    fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
  }

  const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
  const PROCESS_TERMINATE: u32 = 0x0001;
  const STILL_ACTIVE: u32 = 259;
  const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;

  #[derive(Clone, Debug)]
  struct InstanceMarker {
    pid: u32,
    state: String,
    updated_ms: u64,
    isolated: bool,
  }

  static SESSION_DISK_CACHE_DIR: OnceLock<PathBuf> = OnceLock::new();
  static CURRENT_ISOLATED: OnceLock<bool> = OnceLock::new();

  fn now_ms() -> u64 {
    std::time::SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .map(|d| d.as_millis() as u64)
      .unwrap_or(0)
  }

  fn app_local_root() -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    Some(PathBuf::from(base).join("com.ds867.stitchdvr"))
  }

  fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
      return false;
    }
    unsafe {
      let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
      if h.is_null() {
        return false;
      }
      let mut code: u32 = 0;
      let ok = GetExitCodeProcess(h, &mut code as *mut u32);
      let _ = CloseHandle(h);
      ok != 0 && code == STILL_ACTIVE
    }
  }

  pub fn terminate_pid(pid: u32) {
    if pid == 0 || pid == std::process::id() {
      return;
    }
    unsafe {
      let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
      if !h.is_null() {
        let _ = TerminateProcess(h, 1);
        let _ = CloseHandle(h);
      }
    }
  }

  fn snapshot_processes() -> Vec<(u32, u32, String)> {
    let mut out = Vec::new();
    let invalid_handle_value = (-1isize) as *mut c_void;
    unsafe {
      let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
      if snap.is_null() || snap == invalid_handle_value {
        return out;
      }
      let mut entry: ProcessEntry32W = std::mem::zeroed();
      entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
      if Process32FirstW(snap, &mut entry) != 0 {
        loop {
          let len = entry
            .sz_exe_file
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.sz_exe_file.len());
          let exe = String::from_utf16_lossy(&entry.sz_exe_file[..len]).to_ascii_lowercase();
          out.push((entry.th32_process_id, entry.th32_parent_process_id, exe));
          entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
          if Process32NextW(snap, &mut entry) == 0 {
            break;
          }
        }
      }
      let _ = CloseHandle(snap);
    }
    out
  }

  fn find_webview_descendants(root_pid: u32, procs: &[(u32, u32, String)]) -> Vec<u32> {
    let mut result = Vec::new();
    let mut frontier = vec![root_pid];
    let mut seen = HashSet::new();
    seen.insert(root_pid);
    while let Some(parent) = frontier.pop() {
      for (pid, ppid, exe) in procs {
        if *ppid == parent && *pid != 0 && seen.insert(*pid) {
          if exe.contains("msedgewebview2") || exe.contains("ffmpeg") || exe.contains("rife-ncnn") || exe.contains("yt-dlp") {
            result.push(*pid);
          }
          frontier.push(*pid);
        }
      }
    }
    result
  }

  fn marker_path(root: &Path, pid: u32) -> PathBuf {
    root.join("instances").join(format!("inst_{pid}.txt"))
  }

  fn read_markers(root: &Path) -> Vec<InstanceMarker> {
    let dir = root.join("instances");
    let Ok(entries) = fs::read_dir(&dir) else {
      return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
      let Ok(raw) = fs::read_to_string(entry.path()) else {
        continue;
      };
      let mut pid: u32 = 0;
      let mut state = String::new();
      let mut updated_ms: u64 = 0;
      let mut isolated = false;
      for line in raw.lines() {
        if let Some((k, v)) = line.split_once('=') {
          match k.trim() {
            "pid" => pid = v.trim().parse::<u32>().unwrap_or(0),
            "state" => state = v.trim().to_string(),
            "updated_ms" => updated_ms = v.trim().parse::<u64>().unwrap_or(0),
            "isolated" => isolated = v.trim() == "1",
            _ => {}
          }
        }
      }
      if pid != 0 {
        out.push(InstanceMarker {
          pid,
          state,
          updated_ms,
          isolated,
        });
      }
    }
    out
  }

  fn write_marker(state: &str, isolated: bool) {
    let Some(root) = app_local_root() else {
      return;
    };
    let instances_dir = root.join("instances");
    let _ = fs::create_dir_all(&instances_dir);
    let pid = std::process::id();
    let payload = format!(
      "pid={pid}\nstate={state}\nupdated_ms={}\nisolated={}\n",
      now_ms(),
      if isolated { "1" } else { "0" }
    );
    let _ = fs::write(marker_path(&root, pid), payload);
  }

  fn copy_dir_recursive_skip_locks(src: &Path, dst: &Path) {
    let Ok(entries) = fs::read_dir(src) else {
      return;
    };
    let _ = fs::create_dir_all(dst);
    for entry in entries.flatten() {
      let name = entry.file_name().to_string_lossy().to_string();
      if name.eq_ignore_ascii_case("LOCK") || name.ends_with(".tmp") {
        continue;
      }
      let src_path = entry.path();
      let dst_path = dst.join(entry.file_name());
      if src_path.is_dir() {
        copy_dir_recursive_skip_locks(&src_path, &dst_path);
      } else if src_path.is_file() {
        let _ = fs::copy(&src_path, &dst_path);
      }
    }
  }

  fn seed_isolated_profile(primary_ebwebview: &Path, isolated_dir: &Path) {
    let _ = fs::create_dir_all(isolated_dir.join("Default").join("Local Storage").join("leveldb"));
    let copy_if_exists = |src: PathBuf, dst: PathBuf| {
      if src.is_file() {
        if let Some(p) = dst.parent() {
          let _ = fs::create_dir_all(p);
        }
        let _ = fs::copy(src, dst);
      }
    };
    copy_if_exists(primary_ebwebview.join("Local State"), isolated_dir.join("Local State"));
    copy_if_exists(
      primary_ebwebview.join("Default").join("Preferences"),
      isolated_dir.join("Default").join("Preferences"),
    );

    copy_dir_recursive_skip_locks(
      &primary_ebwebview.join("Default").join("Local Storage").join("leveldb"),
      &isolated_dir.join("Default").join("Local Storage").join("leveldb"),
    );
    copy_dir_recursive_skip_locks(
      &primary_ebwebview.join("Default").join("IndexedDB"),
      &isolated_dir.join("Default").join("IndexedDB"),
    );
  }

  fn is_file_exclusively_locked(path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    if !path.is_file() {
      return false;
    }
    match fs::OpenOptions::new()
      .read(true)
      .write(true)
      .share_mode(0)
      .open(path)
    {
      Ok(_) => false,
      Err(e) => e.raw_os_error() == Some(32), // ERROR_SHARING_VIOLATION
    }
  }

  fn is_webview_profile_locked(ebwebview_dir: &Path) -> bool {
    is_file_exclusively_locked(&ebwebview_dir.join("lockfile"))
      || is_file_exclusively_locked(
        &ebwebview_dir
          .join("Default")
          .join("Local Storage")
          .join("leveldb")
          .join("LOCK"),
      )
  }

  fn clear_stale_webview_lockfiles(ebwebview_dir: &Path) {
    for fname in ["SingletonLock", "SingletonCookie", "SingletonSocket", "lockfile"] {
      let p = ebwebview_dir.join(fname);
      if p.exists() {
        let _ = fs::remove_file(&p);
      }
    }
  }

  pub fn session_disk_cache_dir() -> Option<PathBuf> {
    SESSION_DISK_CACHE_DIR.get().cloned()
  }

  pub fn is_isolated() -> bool {
    CURRENT_ISOLATED.get().copied().unwrap_or(false)
  }

  pub fn prepare_on_launch() {
    let Some(root) = app_local_root() else {
      return;
    };
    let my_pid = std::process::id();
    let launch_ms = now_ms();
    let run_tag = format!("run_{my_pid}_{launch_ms}");

    // Always isolate Chromium's HTTP/Code/Media disk cache per launch so rapid close/reopen never collides on cache files
    let my_cache_dir = root.join("session_caches").join(&run_tag);
    let _ = fs::create_dir_all(&my_cache_dir);
    let _ = SESSION_DISK_CACHE_DIR.set(my_cache_dir);

    let primary_ebwebview = root.join("EBWebView");
    let my_exe_lower = std::env::current_exe()
      .ok()
      .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()))
      .unwrap_or_else(|| "stitchdvr.exe".to_string());

    let markers = read_markers(&root);
    let other_primary: Vec<InstanceMarker> = markers
      .into_iter()
      .filter(|m| m.pid != my_pid && !m.isolated)
      .collect();

    // Always prefer the user's real persistent EBWebView profile.
    // On rapid close/reopen, updates, or orphaned WebView2 subprocesses, wait patiently (up to 8s)
    // and clear stuck orphans instead of silently diverting to a fresh temporary profile.
    let start_instant = Instant::now();
    let closing_deadline = start_instant + Duration::from_millis(8000);
    let running_host_deadline = start_instant + Duration::from_millis(2500);
    let mut primary_busy_by_live_app = false;

    loop {
      let procs = snapshot_processes();
      let mut any_host_alive = false;
      let mut any_running_host_alive = false;
      let mut any_webview_descendant = false;
      let mut orphan_webview_pids: Vec<(u32, u64)> = Vec::new();

      for m in &other_primary {
        let host_alive = procs.iter().any(|(pid, _, exe)| {
          *pid == m.pid && (exe == &my_exe_lower || exe.contains("stitchdvr"))
        }) && is_pid_alive(m.pid);

        let desc = find_webview_descendants(m.pid, &procs);
        if host_alive {
          any_host_alive = true;
          if m.state == "running" {
            any_running_host_alive = true;
          }
        }
        if !desc.is_empty() {
          any_webview_descendant = true;
          if !host_alive {
            let age_ms = now_ms().saturating_sub(m.updated_ms);
            for dpid in desc {
              orphan_webview_pids.push((dpid, age_ms));
            }
          }
        }
      }

      let profile_locked = is_webview_profile_locked(&primary_ebwebview);

      // Primary profile is completely free — always reuse it!
      if !any_host_alive && !any_webview_descendant && !profile_locked {
        break;
      }

      // If parent StitchDVR already exited and its orphaned msedgewebview2.exe subprocesses have
      // had >600ms to flush and are still holding EBWebView locks, clear them cleanly.
      if !any_host_alive && !orphan_webview_pids.is_empty() {
        let mut terminated_any = false;
        for (dpid, age_ms) in &orphan_webview_pids {
          if *age_ms >= 600 || start_instant.elapsed() >= Duration::from_millis(1200) {
            terminate_pid(*dpid);
            terminated_any = true;
          }
        }
        if terminated_any {
          std::thread::sleep(Duration::from_millis(120));
          continue;
        }
      }

      // Even if another host still has state="running" (e.g. rapid Alt+F4/reopen before CloseRequested
      // flushed, or NSIS updater restarting StitchDVR), still wait briefly before assuming true dual-instance.
      if any_running_host_alive && Instant::now() >= running_host_deadline {
        primary_busy_by_live_app = true;
        break;
      }

      if Instant::now() >= closing_deadline {
        // Only divert to an isolated session if another StitchDVR host process is genuinely still alive
        // or the primary WebView2 profile is actively locked.
        primary_busy_by_live_app = any_host_alive || profile_locked;
        break;
      }

      std::thread::sleep(Duration::from_millis(35));
    }

    let mut use_isolated = false;
    if primary_busy_by_live_app && std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
      let isolated_dir = root.join("EBWebView_sessions").join(&run_tag);
      seed_isolated_profile(&primary_ebwebview, &isolated_dir);
      unsafe {
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &isolated_dir);
      }
      use_isolated = true;
    } else if !primary_busy_by_live_app {
      clear_stale_webview_lockfiles(&primary_ebwebview);
    }

    let _ = CURRENT_ISOLATED.set(use_isolated);
    write_marker("running", use_isolated);
  }

  pub fn mark_closing() {
    let isolated = CURRENT_ISOLATED.get().copied().unwrap_or(false);
    write_marker("closing", isolated);
  }

  pub fn mark_exited() {
    let isolated = CURRENT_ISOLATED.get().copied().unwrap_or(false);
    write_marker("exited", isolated);
  }

  pub fn has_other_live_primary_instance() -> bool {
    let Some(root) = app_local_root() else {
      return false;
    };
    let my_pid = std::process::id();
    let procs = snapshot_processes();
    for m in read_markers(&root) {
      if m.pid == my_pid || m.isolated {
        continue;
      }
      let alive = procs.iter().any(|(pid, _, exe)| *pid == m.pid && exe.contains("stitchdvr")) && is_pid_alive(m.pid);
      if alive {
        return true;
      }
    }
    false
  }

  fn parse_run_pid(folder_name: &str) -> Option<u32> {
    let rest = folder_name.strip_prefix("run_")?;
    let (pid_str, _) = rest.split_once('_')?;
    pid_str.parse::<u32>().ok()
  }

  pub fn prune_stale_sessions() {
    let Some(root) = app_local_root() else {
      return;
    };
    let my_pid = std::process::id();
    let procs = snapshot_processes();

    // 1. Clean dead inst_<pid>.txt markers older than 20s whose descendants are gone
    let markers_dir = root.join("instances");
    if let Ok(entries) = fs::read_dir(&markers_dir) {
      for entry in entries.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let pid_opt = name
          .strip_prefix("inst_")
          .and_then(|s| s.strip_suffix(".txt"))
          .and_then(|s| s.parse::<u32>().ok());
        let Some(pid) = pid_opt else {
          continue;
        };
        if pid == my_pid {
          continue;
        }
        let host_alive = procs.iter().any(|(p_id, _, exe)| *p_id == pid && exe.contains("stitchdvr")) && is_pid_alive(pid);
        let desc = find_webview_descendants(pid, &procs);
        if host_alive || !desc.is_empty() {
          continue;
        }
        if let Ok(meta) = entry.metadata() {
          if let Ok(modified) = meta.modified() {
            if let Ok(age) = modified.elapsed() {
              if age >= Duration::from_secs(20) {
                let _ = fs::remove_file(&p);
              }
            }
          }
        }
      }
    }

    // 2. Clean old per-run session_caches & fallback EBWebView_sessions for exited PIDs
    for sub in ["session_caches", "EBWebView_sessions"] {
      let dir = root.join(sub);
      let Ok(entries) = fs::read_dir(&dir) else {
        continue;
      };
      for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
          continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(pid) = parse_run_pid(&name) else {
          continue;
        };
        if pid == my_pid {
          continue;
        }
        let host_alive = is_pid_alive(pid);
        let desc = find_webview_descendants(pid, &procs);
        if host_alive || !desc.is_empty() {
          continue;
        }
        if let Ok(meta) = entry.metadata() {
          if let Ok(modified) = meta.modified() {
            if let Ok(age) = modified.elapsed() {
              if age >= Duration::from_secs(10) {
                let _ = fs::remove_dir_all(&p);
              }
            }
          }
        }
      }
    }
  }
}

#[cfg(not(target_os = "windows"))]
mod win_instance_isolation {
  use std::path::PathBuf;
  pub fn terminate_pid(_pid: u32) {}
  pub fn session_disk_cache_dir() -> Option<PathBuf> { None }
  pub fn is_isolated() -> bool { false }
  pub fn prepare_on_launch() {}
  pub fn mark_closing() {}
  pub fn mark_exited() {}
  pub fn has_other_live_primary_instance() -> bool { false }
  pub fn prune_stale_sessions() {}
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
    let persisted_preset = read_persisted_webview2_preset();
    let effective_preset = resolve_effective_webview2_preset(persisted_preset.as_deref());
    let anti_throttle_base = "--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding";
    let mut args = if mode == "software" {
      let compat_disable = "CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,UseEcoQoSForBackgroundProcess,DirectCompositionPreferOverlays,DCompPresenter,DirectCompositionLetterboxVideoOptimization";
      format!("--disable-gpu --disable-gpu-compositing {anti_throttle_base} --disable-features={compat_disable}")
    } else if effective_preset == "native-dcomp" {
      // A/B preset: keep DirectComposition video overlays, DCompPresenter, and letterbox optimizations
      // enabled so Windows 10/11 can use hardware overlay scanout without extra full-frame GPU copies.
      let native_disable = "CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,UseEcoQoSForBackgroundProcess";
      format!("--ignore-gpu-blocklist --use-angle=d3d11 --enable-gpu-rasterization --enable-features=D3D11VideoDecoder,PlatformHEVCDecoderSupport,CanvasOopRasterization {anti_throttle_base} --disable-features={native_disable}")
    } else {
      // Legacy compat preset: disable DirectComposition Video Overlays & DCompPresenter.
      let compat_disable = "CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,UseEcoQoSForBackgroundProcess,DirectCompositionPreferOverlays,DCompPresenter,DirectCompositionLetterboxVideoOptimization";
      format!("--ignore-gpu-blocklist --use-angle=d3d11 --enable-gpu-rasterization --disable-direct-composition-video-overlays --enable-features=D3D11VideoDecoder,PlatformHEVCDecoderSupport,CanvasOopRasterization {anti_throttle_base} --disable-features={compat_disable}")
    };

    if let Some(cache_dir) = win_instance_isolation::session_disk_cache_dir() {
      let clean_cache = normalize_win_path_str(&cache_dir);
      let trimmed = clean_cache.trim_end_matches('\\');
      if !trimmed.is_empty() {
        args.push_str(&format!(" --disk-cache-dir=\"{trimmed}\""));
      }
    }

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

#[tauri::command(async)]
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

#[tauri::command(async)]
fn set_webview2_compositor_preset(preset: String) -> Result<(), String> {
  let normalized = preset.trim().to_ascii_lowercase();
  if !matches!(
    normalized.as_str(),
    "win10-auto" | "native-dcomp" | "compat-no-dcomp"
  ) {
    return Err("Invalid WebView2 compositor preset".to_string());
  }
  if let Some(path) = webview2_preset_config_path() {
    if let Some(parent) = path.parent() {
      fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {}", e))?;
    }
    fs::write(&path, normalized)
      .map_err(|e| format!("Failed to persist WebView2 compositor preset: {}", e))?;
  }
  Ok(())
}

#[tauri::command(async)]
fn get_desktop_gpu_capabilities() -> DesktopNativeProbeResult {
  let persisted_gpu_mode = read_persisted_gpu_mode();
  let persisted_webview2_preset = read_persisted_webview2_preset();
  let webview2_preset_effective =
    resolve_effective_webview2_preset(persisted_webview2_preset.as_deref());
  let windows_build_number = detect_windows_build_number();
  let webview2_args_applied = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok();
  let (ffmpeg_sidecar_available, ffmpeg_hw_accels) = probe_ffmpeg_hw_accels();
  DesktopNativeProbeResult {
    os: std::env::consts::OS.to_string(),
    webview2_args_applied,
    persisted_gpu_mode: persisted_gpu_mode.clone(),
    persisted_webview2_preset,
    webview2_preset_effective,
    windows_build_number,
    ffmpeg_sidecar_available,
    ffmpeg_hw_accels,
    recommended_restart_mode: persisted_gpu_mode,
  }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemResourceUsage {
  pub supported: bool,
  pub cpu_usage_pct: Option<f64>,
  pub gpu_usage_pct: Option<f64>,
  pub gpu_mem_used_mb: Option<f64>,
  pub gpu_mem_total_mb: Option<f64>,
  pub gpu_name: Option<String>,
  pub ram_used_mb: Option<f64>,
  pub ram_total_mb: Option<f64>,
  pub note: Option<String>,
}

static LAST_CPU_TIMES: OnceLock<Mutex<Option<(u64, u64)>>> = OnceLock::new();
static CACHED_GPU_TELEMETRY: OnceLock<Mutex<(u64, bool, Option<f64>, Option<f64>, Option<f64>, Option<String>)>> = OnceLock::new();

fn now_epoch_ms() -> u64 {
  std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn sample_windows_cpu_and_ram() -> (Option<f64>, Option<f64>, Option<f64>) {
  #[repr(C)]
  #[derive(Clone, Copy)]
  struct FileTime {
    low: u32,
    high: u32,
  }
  #[repr(C)]
  struct MemoryStatusEx {
    length: u32,
    memory_load: u32,
    total_phys: u64,
    avail_phys: u64,
    total_page_file: u64,
    avail_page_file: u64,
    total_virtual: u64,
    avail_virtual: u64,
    avail_extended_virtual: u64,
  }
  #[link(name = "kernel32")]
  unsafe extern "system" {
    fn GetSystemTimes(
      idle_time: *mut FileTime,
      kernel_time: *mut FileTime,
      user_time: *mut FileTime,
    ) -> i32;
    fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
  }

  let mut idle = FileTime { low: 0, high: 0 };
  let mut kernel = FileTime { low: 0, high: 0 };
  let mut user = FileTime { low: 0, high: 0 };
  let cpu_pct = if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } != 0 {
    let ft_to_u64 = |ft: FileTime| ((ft.high as u64) << 32) | (ft.low as u64);
    let idle_u = ft_to_u64(idle);
    let total_u = ft_to_u64(kernel).saturating_add(ft_to_u64(user));
    let lock = LAST_CPU_TIMES.get_or_init(|| Mutex::new(None));
    if let Ok(mut prev) = lock.lock() {
      let pct = if let Some((prev_idle, prev_total)) = *prev {
        let d_idle = idle_u.saturating_sub(prev_idle);
        let d_total = total_u.saturating_sub(prev_total);
        if d_total > 0 {
          let busy = d_total.saturating_sub(d_idle) as f64;
          Some((busy / d_total as f64 * 100.0).clamp(0.0, 100.0))
        } else {
          None
        }
      } else {
        None
      };
      *prev = Some((idle_u, total_u));
      pct
    } else {
      None
    }
  } else {
    None
  };

  let mut mem = MemoryStatusEx {
    length: std::mem::size_of::<MemoryStatusEx>() as u32,
    memory_load: 0,
    total_phys: 0,
    avail_phys: 0,
    total_page_file: 0,
    avail_page_file: 0,
    total_virtual: 0,
    avail_virtual: 0,
    avail_extended_virtual: 0,
  };
  let (ram_used_mb, ram_total_mb) = if unsafe { GlobalMemoryStatusEx(&mut mem) } != 0 {
    let total = mem.total_phys as f64 / (1024.0 * 1024.0);
    let avail = mem.avail_phys as f64 / (1024.0 * 1024.0);
    (Some((total - avail).max(0.0)), Some(total))
  } else {
    (None, None)
  };

  (cpu_pct, ram_used_mb, ram_total_mb)
}

fn sample_nvidia_gpu_cached() -> (bool, Option<f64>, Option<f64>, Option<f64>, Option<String>) {
  let lock = CACHED_GPU_TELEMETRY.get_or_init(|| Mutex::new((0, true, None, None, None, None)));
  let now = now_epoch_ms();
  if let Ok(guard) = lock.lock() {
    let (checked_at, available, u, used, total, ref name) = *guard;
    let min_gap = if available { 1500 } else { 60_000 };
    if checked_at > 0 && now.saturating_sub(checked_at) < min_gap {
      return (available, u, used, total, name.clone());
    }
  }

  let mut cmd = Command::new("nvidia-smi");
  cmd.args([
    "--query-gpu=utilization.gpu,memory.used,memory.total,name",
    "--format=csv,noheader,nounits",
  ]);
  apply_no_window_flags(&mut cmd);

  let parsed = match cmd.output() {
    Ok(out) if out.status.success() => {
      let stdout = String::from_utf8_lossy(&out.stdout);
      let first_line = stdout.lines().next().unwrap_or("").trim();
      if first_line.is_empty() {
        (false, None, None, None, None)
      } else {
        let parts: Vec<&str> = first_line.split(',').map(|s| s.trim()).collect();
        let util = parts.first().and_then(|s| s.parse::<f64>().ok());
        let used = parts.get(1).and_then(|s| s.parse::<f64>().ok());
        let total = parts.get(2).and_then(|s| s.parse::<f64>().ok());
        let name = parts.get(3).map(|s| s.to_string()).filter(|s| !s.is_empty());
        (true, util, used, total, name)
      }
    }
    _ => (false, None, None, None, None),
  };

  if let Ok(mut guard) = lock.lock() {
    *guard = (now, parsed.0, parsed.1, parsed.2, parsed.3, parsed.4.clone());
  }
  parsed
}

#[tauri::command(async)]
fn get_system_resource_usage() -> SystemResourceUsage {
  #[cfg(target_os = "windows")]
  let (cpu_usage_pct, ram_used_mb, ram_total_mb) = sample_windows_cpu_and_ram();
  #[cfg(not(target_os = "windows"))]
  let (cpu_usage_pct, ram_used_mb, ram_total_mb): (Option<f64>, Option<f64>, Option<f64>) = (None, None, None);

  let (nv_ok, gpu_usage_pct, gpu_mem_used_mb, gpu_mem_total_mb, gpu_name) =
    sample_nvidia_gpu_cached();

  let note = if cfg!(target_os = "windows") && nv_ok {
    Some("Win32 GetSystemTimes + nvidia-smi (NVML)".to_string())
  } else if cfg!(target_os = "windows") {
    Some("Win32 GetSystemTimes · GPU % requires nvidia-smi".to_string())
  } else if nv_ok {
    Some("nvidia-smi GPU probe active".to_string())
  } else {
    Some("Native CPU/GPU probe not available on this OS".to_string())
  };

  SystemResourceUsage {
    supported: cfg!(target_os = "windows") || nv_ok,
    cpu_usage_pct,
    gpu_usage_pct,
    gpu_mem_used_mb,
    gpu_mem_total_mb,
    gpu_name,
    ram_used_mb,
    ram_total_mb,
    note,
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
        summary: "FFmpeg binary is missing from this desktop build.".into(),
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
        summary: "rife-ncnn-vulkan binary is missing from this desktop build.".into(),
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
        "RIFE Vulkan passed on GPU {gpu}: synthesized {produced} test frames in {:.2}s ({synth_fps:.1} frames/sec).",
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
    .ok_or_else(|| "Could not locate ffmpeg binary.".to_string())?;

    let rife = find_sidecar_binary(&[
      "rife-ncnn-vulkan-x86_64-pc-windows-msvc.exe",
      "rife-ncnn-vulkan.exe",
      "rife-ncnn-vulkan",
    ])
    .ok_or_else(|| "Could not locate rife-ncnn-vulkan binary.".to_string())?;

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

#[tauri::command(async)]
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

#[tauri::command(async)]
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DrivePropertiesInfo {
  root_path: String,
  label: String,
  file_system: String,
  drive_type: String,
  total_bytes: u64,
  free_bytes: u64,
  available_bytes: u64,
  is_removable: bool,
  is_accessible: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PathMediaSummary {
  path: String,
  video_count: u64,
  photo_count: u64,
  media_count: u64,
  folder_count: u64,
  total_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaFileDetailsInfo {
  path: String,
  name: String,
  extension: String,
  is_photo: bool,
  size_bytes: u64,
  modified_ms: u64,
  created_ms: u64,
  width: Option<u32>,
  height: Option<u32>,
  fps: Option<f64>,
  codec: Option<String>,
  bitrate_kbps: Option<u64>,
  duration_sec: Option<f64>,
  creation_time_tag: Option<String>,
  gps_coordinates: Option<String>,
  camera_model: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RenameEntryResult {
  old_path: String,
  new_path: String,
  new_name: String,
  is_dir: bool,
}

fn decode_file_url_percent(input: &str) -> String {
  let bytes = input.as_bytes();
  let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
  let mut i = 0;
  while i < bytes.len() {
    if bytes[i] == b'%' && i + 2 < bytes.len() {
      let hi = (bytes[i + 1] as char).to_digit(16);
      let lo = (bytes[i + 2] as char).to_digit(16);
      if let (Some(h), Some(l)) = (hi, lo) {
        out.push(((h << 4) | l) as u8);
        i += 3;
        continue;
      }
    }
    out.push(bytes[i]);
    i += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

fn clean_explorer_path(raw: &str) -> Result<String, String> {
  let mut s = raw.trim().trim_matches('"').trim().to_string();
  if s.is_empty() {
    return Err("Path is empty.".into());
  }

  let lower = s.to_ascii_lowercase();
  if lower.starts_with("file:///") {
    let rest = &s[8..];
    s = decode_file_url_percent(rest);
  } else if lower.starts_with("file://") {
    let rest = &s[5..];
    s = decode_file_url_percent(rest);
  }

  s = normalize_win_cli_str(s.trim().trim_matches('"').trim());
  if s.is_empty() {
    return Err("Path is empty.".into());
  }
  if s.contains('\0') || s.contains('"') {
    return Err("Path contains invalid characters.".into());
  }

  #[cfg(target_os = "windows")]
  {
    let bytes = s.as_bytes();
    if bytes.len() == 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
      s = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
    } else if bytes.len() >= 3 && bytes[1] == b':' && bytes[2] == b'\\' && bytes[0].is_ascii_alphabetic() {
      let drive = (bytes[0] as char).to_ascii_uppercase();
      s = format!("{drive}{}", &s[1..]);
    }
    // Trim redundant trailing backslashes on non-root paths so Explorer doesn't choke on `"C:\Dir\"`.
    while s.len() > 3 && s.ends_with('\\') {
      // Keep UNC share root intact (e.g. \\server\share)
      let trimmed = &s[..s.len() - 1];
      if trimmed.is_empty() || trimmed == r"\\" {
        break;
      }
      s = trimmed.to_string();
    }
  }

  Ok(s)
}

#[tauri::command(async)]
fn open_in_explorer(path: String, select: Option<bool>) -> Result<(), String> {
  let clean = clean_explorer_path(&path)?;
  let should_select = select.unwrap_or(false);

  #[cfg(target_os = "windows")]
  {
    use std::ffi::c_void;
    use std::os::windows::process::CommandExt;

    const ASFW_ANY: u32 = 0xFFFF_FFFF;
    const SW_RESTORE: i32 = 9;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    #[link(name = "user32")]
    unsafe extern "system" {
      fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
      fn EnumWindows(lp_enum_func: unsafe extern "system" fn(*mut c_void, isize) -> i32, l_param: isize) -> i32;
      fn GetClassNameW(h_wnd: *mut c_void, lp_class_name: *mut u16, n_max_count: i32) -> i32;
      fn GetWindowTextW(h_wnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
      fn IsWindowVisible(h_wnd: *mut c_void) -> i32;
      fn IsIconic(h_wnd: *mut c_void) -> i32;
      fn ShowWindow(h_wnd: *mut c_void, n_cmd_show: i32) -> i32;
      fn GetForegroundWindow() -> *mut c_void;
      fn GetWindowThreadProcessId(h_wnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
      fn AttachThreadInput(id_attach: u32, id_attach_to: u32, f_attach: i32) -> i32;
      fn SetForegroundWindow(h_wnd: *mut c_void) -> i32;
      fn BringWindowToTop(h_wnd: *mut c_void) -> i32;
      fn SetWindowPos(h_wnd: *mut c_void, h_wnd_insert_after: *mut c_void, x: i32, y: i32, cx: i32, cy: i32, u_flags: u32) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
      fn GetCurrentThreadId() -> u32;
    }

    fn snapshot_explorer_hwnds() -> Vec<(isize, String)> {
      struct CollectCtx {
        list: Vec<(isize, String)>,
      }
      unsafe extern "system" fn enum_proc(hwnd: *mut c_void, l_param: isize) -> i32 {
        unsafe {
          if IsWindowVisible(hwnd) == 0 {
            return 1;
          }
          let mut cls = [0u16; 64];
          let clen = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
          if clen <= 0 {
            return 1;
          }
          let cls_name = String::from_utf16_lossy(&cls[..clen as usize]);
          if cls_name == "CabinetWClass" {
            let mut title_buf = [0u16; 260];
            let tlen = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            let title = if tlen > 0 {
              String::from_utf16_lossy(&title_buf[..tlen as usize])
            } else {
              String::new()
            };
            let ctx = &mut *(l_param as *mut CollectCtx);
            ctx.list.push((hwnd as isize, title));
          }
        }
        1
      }
      let mut ctx = CollectCtx { list: Vec::new() };
      unsafe {
        let _ = EnumWindows(enum_proc, (&mut ctx as *mut CollectCtx) as isize);
      }
      ctx.list
    }

    fn bring_explorer_to_front_async(before: Vec<(isize, String)>, folder_hint: String) {
      std::thread::spawn(move || {
        let before_set: std::collections::HashSet<isize> = before.into_iter().map(|(h, _)| h).collect();
        let hint_lower = folder_hint.to_lowercase();
        let mut target_hwnd: isize = 0;

        for attempt in 0..16 {
          std::thread::sleep(std::time::Duration::from_millis(if attempt == 0 { 160 } else { 85 }));
          let current = snapshot_explorer_hwnds();
          if current.is_empty() {
            continue;
          }
          if let Some((h, _)) = current.iter().find(|(h, _)| !before_set.contains(h)) {
            target_hwnd = *h;
            break;
          }
          if !hint_lower.is_empty() {
            if let Some((h, _)) = current
              .iter()
              .find(|(_, title)| title.to_lowercase().contains(&hint_lower))
            {
              target_hwnd = *h;
              break;
            }
          }
          if attempt >= 5 {
            target_hwnd = current[0].0;
            break;
          }
        }

        if target_hwnd == 0 {
          return;
        }

        unsafe {
          let hwnd = target_hwnd as *mut c_void;
          if IsIconic(hwnd) != 0 {
            let _ = ShowWindow(hwnd, SW_RESTORE);
          }
          let fg = GetForegroundWindow();
          let cur_tid = GetCurrentThreadId();
          let fg_tid = if !fg.is_null() {
            GetWindowThreadProcessId(fg, std::ptr::null_mut())
          } else {
            0
          };
          let exp_tid = GetWindowThreadProcessId(hwnd, std::ptr::null_mut());
          if fg_tid != 0 && fg_tid != cur_tid {
            let _ = AttachThreadInput(cur_tid, fg_tid, 1);
          }
          if exp_tid != 0 && exp_tid != cur_tid {
            let _ = AttachThreadInput(cur_tid, exp_tid, 1);
          }
          let _ = BringWindowToTop(hwnd);
          let _ = SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
          );
          let _ = SetForegroundWindow(hwnd);
          if exp_tid != 0 && exp_tid != cur_tid {
            let _ = AttachThreadInput(cur_tid, exp_tid, 0);
          }
          if fg_tid != 0 && fg_tid != cur_tid {
            let _ = AttachThreadInput(cur_tid, fg_tid, 0);
          }
        }
      });
    }

    let explorer_exe = std::env::var_os("WINDIR")
      .map(|w| PathBuf::from(w).join("explorer.exe"))
      .filter(|candidate| candidate.is_file())
      .unwrap_or_else(|| PathBuf::from("explorer.exe"));

    let check_entry = |candidate: &str| -> (bool, bool) {
      let cp = Path::new(candidate);
      if cp.exists() {
        return (cp.is_file(), cp.is_dir());
      }
      if !candidate.starts_with(r"\\") && candidate.len() >= 3 && candidate.as_bytes()[1] == b':' {
        let ext = format!(r"\\?\{candidate}");
        let ep = Path::new(&ext);
        if ep.exists() {
          return (ep.is_file(), ep.is_dir());
        }
      }
      (false, false)
    };

    let (is_file, is_dir) = check_entry(&clean);
    let before_hwnds = snapshot_explorer_hwnds();
    let folder_hint = if is_dir {
      Path::new(&clean)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string()
    } else {
      Path::new(&clean)
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string()
    };

    unsafe {
      let _ = AllowSetForegroundWindow(ASFW_ANY);
    }

    // IMPORTANT: Never pass `format!("/select,{clean}")` via Command::arg().
    // Rust wraps the entire arg in quotes when `clean` contains spaces, producing
    // `"/select,C:\My Videos\file.mp4"`, which explorer.exe ignores (opening Home/Documents).
    // CommandExt::raw_arg emits the exact documented syntax: `/select,"C:\My Videos\file.mp4"`.
    if should_select && is_file {
      Command::new(&explorer_exe)
        .raw_arg(format!("/select,\"{clean}\""))
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {e}"))?;
      bring_explorer_to_front_async(before_hwnds, folder_hint);
      return Ok(());
    }

    let format_dir_arg = |dir: &str| -> String {
      if dir.len() == 3 && dir.as_bytes()[1] == b':' && dir.ends_with('\\') {
        dir.to_string()
      } else {
        format!("\"{dir}\"")
      }
    };

    if is_dir {
      Command::new(&explorer_exe)
        .raw_arg(format_dir_arg(&clean))
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {e}"))?;
      bring_explorer_to_front_async(before_hwnds, folder_hint);
      return Ok(());
    }

    if is_file {
      // File exists, caller asked to open its containing folder without selecting.
      if let Some(parent) = Path::new(&clean).parent() {
        let parent_clean = clean_explorer_path(&normalize_win_path_str(parent))?;
        Command::new(&explorer_exe)
          .raw_arg(format_dir_arg(&parent_clean))
          .spawn()
          .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        bring_explorer_to_front_async(before_hwnds, folder_hint);
        return Ok(());
      }
    }

    // Fallback: walk up ancestor directories until an existing folder is found.
    let mut cursor = Path::new(&clean).parent();
    while let Some(parent) = cursor {
      let parent_str = normalize_win_path_str(parent);
      if !parent_str.is_empty() {
        let (_, parent_is_dir) = check_entry(&parent_str);
        if parent_is_dir {
          let parent_clean = clean_explorer_path(&parent_str)?;
          Command::new(&explorer_exe)
            .raw_arg(format_dir_arg(&parent_clean))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
          bring_explorer_to_front_async(before_hwnds, folder_hint);
          return Ok(());
        }
      }
      cursor = parent.parent();
    }

    return Err(format!("Path does not exist: {clean}"));
  }

  #[cfg(not(target_os = "windows"))]
  {
    let p = Path::new(&clean);
    let target = if p.is_file() {
      p.parent().unwrap_or(p)
    } else {
      p
    };
    #[cfg(target_os = "macos")]
    {
      let arg = if should_select && p.is_file() {
        vec!["-R", &clean]
      } else {
        vec![target.to_str().unwrap_or("")]
      };
      Command::new("open")
        .args(arg)
        .spawn()
        .map_err(|e| format!("Failed to open Finder: {e}"))?;
      return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
      Command::new("xdg-open")
        .arg(target)
        .spawn()
        .map_err(|e| format!("Failed to open file manager: {e}"))?;
      Ok(())
    }
  }
}

#[tauri::command(async)]
fn reveal_in_file_explorer(path: String) -> Result<(), String> {
  open_in_explorer(path, Some(true))
}

#[tauri::command(async)]
fn get_drive_properties(path: String) -> Result<DrivePropertiesInfo, String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("Drive path is empty.".into());
  }

  #[cfg(target_os = "windows")]
  {
    let root_path = if clean.len() >= 2 && clean.as_bytes()[1] == b':' {
      format!("{}:\\", &clean[0..1].to_ascii_uppercase())
    } else if clean.ends_with('\\') {
      clean.clone()
    } else {
      format!("{clean}\\")
    };

    let mut wide_root: Vec<u16> = root_path.encode_utf16().collect();
    wide_root.push(0);

    unsafe {
      let mut prev_mode: u32 = 0;
      SetThreadErrorMode(1, &mut prev_mode);

      let dt = GetDriveTypeW(wide_root.as_ptr());
      if dt <= 1 {
        SetThreadErrorMode(prev_mode, std::ptr::null_mut());
        return Err(format!("Drive '{root_path}' is not mounted or unavailable."));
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
      let mut fs_name_buf = [0u16; 65];
      let ok_vol = GetVolumeInformationW(
        wide_root.as_ptr(),
        vol_name_buf.as_mut_ptr(),
        vol_name_buf.len() as u32,
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        fs_name_buf.as_mut_ptr(),
        fs_name_buf.len() as u32,
      );

      let label = if ok_vol != 0 {
        let len = vol_name_buf.iter().position(|&c| c == 0).unwrap_or(vol_name_buf.len());
        String::from_utf16_lossy(&vol_name_buf[..len])
      } else {
        String::new()
      };

      let file_system = if ok_vol != 0 {
        let len = fs_name_buf.iter().position(|&c| c == 0).unwrap_or(fs_name_buf.len());
        String::from_utf16_lossy(&fs_name_buf[..len])
      } else {
        String::new()
      };

      let mut avail_bytes: u64 = 0;
      let mut total_bytes: u64 = 0;
      let mut free_bytes: u64 = 0;
      let ok_space = GetDiskFreeSpaceExW(
        wide_root.as_ptr(),
        &mut avail_bytes,
        &mut total_bytes,
        &mut free_bytes,
      );

      SetThreadErrorMode(prev_mode, std::ptr::null_mut());

      let is_accessible = fs::read_dir(&root_path).is_ok();
      Ok(DrivePropertiesInfo {
        root_path,
        label,
        file_system,
        drive_type: drive_type.to_string(),
        total_bytes: if ok_space != 0 { total_bytes } else { 0 },
        free_bytes: if ok_space != 0 { free_bytes } else { 0 },
        available_bytes: if ok_space != 0 { avail_bytes } else { 0 },
        is_removable,
        is_accessible,
      })
    }
  }

  #[cfg(not(target_os = "windows"))]
  {
    let is_accessible = fs::read_dir(&clean).is_ok();
    Ok(DrivePropertiesInfo {
      root_path: clean,
      label: "Drive".into(),
      file_system: "POSIX".into(),
      drive_type: "Fixed".into(),
      total_bytes: 0,
      free_bytes: 0,
      available_bytes: 0,
      is_removable: false,
      is_accessible,
    })
  }
}

#[tauri::command]
async fn scan_path_media_summary(
  path: String,
  include_subfolders: Option<bool>,
) -> Result<PathMediaSummary, String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("Path is empty.".into());
  }
  let recursive = include_subfolders.unwrap_or(true);

  tauri::async_runtime::spawn_blocking(move || {
    let root = PathBuf::from(&clean);
    if !root.exists() {
      return Err(format!("Path does not exist: {clean}"));
    }

    let mut video_count = 0u64;
    let mut photo_count = 0u64;
    let mut folder_count = 0u64;
    let mut total_bytes = 0u64;

    if root.is_file() {
      let ext = extension_lower(&root);
      let size = fs::metadata(&root).map(|m| m.len()).unwrap_or(0);
      if is_photo_ext(&ext) {
        photo_count = 1;
      } else if is_video_ext(&ext) {
        video_count = 1;
      }
      total_bytes = size;
      return Ok(PathMediaSummary {
        path: clean,
        video_count,
        photo_count,
        media_count: video_count + photo_count,
        folder_count: 0,
        total_bytes,
      });
    }

    let mut stack: Vec<(PathBuf, bool)> = vec![(root, true)];
    let mut dirs_visited = 0usize;
    while let Some((dir, _is_root)) = stack.pop() {
      dirs_visited += 1;
      if dirs_visited > 25000 {
        break;
      }
      if let Some(info) = steam_dash::detect_steam_dash_folder(&dir) {
        video_count += 1;
        total_bytes = total_bytes.saturating_add(info.total_bytes);
        continue;
      }
      let Ok(rd) = fs::read_dir(&dir) else {
        continue;
      };
      for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('$') || name.eq_ignore_ascii_case("System Volume Information") {
          continue;
        }
        let Ok(meta) = entry.metadata() else {
          continue;
        };
        if meta.is_dir() {
          folder_count += 1;
          if recursive {
            stack.push((entry.path(), false));
          }
        } else if meta.is_file() {
          if steam_dash::is_steam_dash_fragment_name(&name) {
            continue;
          }
          let ext = extension_lower(&entry.path());
          if is_photo_ext(&ext) {
            photo_count += 1;
            total_bytes = total_bytes.saturating_add(meta.len());
          } else if is_video_ext(&ext) {
            video_count += 1;
            total_bytes = total_bytes.saturating_add(meta.len());
          }
        }
      }
    }

    Ok(PathMediaSummary {
      path: clean,
      video_count,
      photo_count,
      media_count: video_count + photo_count,
      folder_count,
      total_bytes,
    })
  })
  .await
  .map_err(|e| format!("Path media scan worker failed: {e}"))?
}

fn validate_lat_lng(lat: f64, lng: f64) -> Option<(f64, f64)> {
  if !lat.is_finite() || !lng.is_finite() {
    return None;
  }
  if lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0 {
    return None;
  }
  if lat.abs() < 0.00001 && lng.abs() < 0.00001 {
    return None;
  }
  Some((lat, lng))
}

fn parse_iso6709_or_coords(raw: &str) -> Option<(f64, f64)> {
  let clean = raw.trim().trim_end_matches('/').trim();
  if clean.is_empty() {
    return None;
  }

  // Case 1: ISO 6709 concatenated string, e.g. "+49.2855-123.1116+023.816"
  if clean.starts_with('+') || clean.starts_with('-') {
    let bytes = clean.as_bytes();
    let mut splits: Vec<usize> = Vec::new();
    for (idx, &b) in bytes.iter().enumerate() {
      if (b == b'+' || b == b'-') && (idx == 0 || (bytes[idx - 1] != b'e' && bytes[idx - 1] != b'E')) {
        splits.push(idx);
      }
    }
    if splits.len() >= 2 {
      let lat_str = &clean[splits[0]..splits[1]];
      let lng_end = if splits.len() >= 3 { splits[2] } else { clean.len() };
      let lng_str = &clean[splits[1]..lng_end];
      if let (Ok(lat), Ok(lng)) = (lat_str.parse::<f64>(), lng_str.parse::<f64>()) {
        return validate_lat_lng(lat, lng);
      }
    }
  }

  // Case 2: Comma or whitespace separated signed decimals (e.g. "49.2855, -123.1116")
  let normalized = clean.replace(',', " ");
  let nums: Vec<f64> = normalized
    .split_whitespace()
    .filter_map(|tok| tok.trim_end_matches('°').parse::<f64>().ok())
    .collect();
  if nums.len() >= 2 {
    return validate_lat_lng(nums[0], nums[1]);
  }

  None
}

fn scan_slice_for_iso6709_gps(buf: &[u8]) -> Option<(f64, f64)> {
  // 1. Scan QuickTime ©xyz atom ([0xA9, 'x', 'y', 'z'] + 2-byte str len + 2-byte lang + string)
  if buf.len() >= 16 {
    for i in 0..buf.len().saturating_sub(14) {
      if buf[i] == 0xA9 && buf[i + 1] == b'x' && buf[i + 2] == b'y' && buf[i + 3] == b'z' {
        let slen = u16::from_be_bytes([buf[i + 4], buf[i + 5]]) as usize;
        if slen >= 10 && slen <= 96 && i + 8 + slen <= buf.len() {
          let s = String::from_utf8_lossy(&buf[i + 8..i + 8 + slen]);
          if let Some(coords) = parse_iso6709_or_coords(&s) {
            return Some(coords);
          }
        }
      }
    }
  }

  // 2. Scan for explicit ISO 6709 patterns "+DD.DDD...-DDD.DDD.../"
  for i in 0..buf.len().saturating_sub(12) {
    if buf[i] == b'+' || buf[i] == b'-' {
      if i + 1 < buf.len() && buf[i + 1].is_ascii_digit() {
        let max_end = (i + 64).min(buf.len());
        let mut end = i + 1;
        while end < max_end {
          let c = buf[end];
          if c.is_ascii_digit() || c == b'.' || c == b'+' || c == b'-' || c == b'/' {
            end += 1;
            if c == b'/' {
              break;
            }
          } else {
            break;
          }
        }
        if end - i >= 12 {
          if let Ok(candidate) = std::str::from_utf8(&buf[i..end]) {
            if candidate.ends_with('/') && candidate.matches('.').count() >= 2 {
              if let Some(coords) = parse_iso6709_or_coords(candidate) {
                return Some(coords);
              }
            }
          }
        }
      }
    }
  }

  None
}

fn scan_video_atoms_for_gps(path: &Path) -> Option<String> {
  let mut f = fs::File::open(path).ok()?;
  let total_len = f.metadata().ok()?.len();
  let head_len = total_len.min(512 * 1024) as usize;
  let mut head_buf = vec![0u8; head_len];
  if head_len > 0 && f.read_exact(&mut head_buf).is_ok() {
    if let Some((lat, lng)) = scan_slice_for_iso6709_gps(&head_buf) {
      return Some(format!("{lat:.6}, {lng:.6}"));
    }
  }

  if total_len > head_len as u64 {
    let tail_start = total_len.saturating_sub(1024 * 1024);
    let tail_len = (total_len - tail_start) as usize;
    if tail_len > 0 && f.seek(SeekFrom::Start(tail_start)).is_ok() {
      let mut tail_buf = vec![0u8; tail_len];
      if f.read_exact(&mut tail_buf).is_ok() {
        if let Some((lat, lng)) = scan_slice_for_iso6709_gps(&tail_buf) {
          return Some(format!("{lat:.6}, {lng:.6}"));
        }
      }
    }
  }

  None
}

#[tauri::command]
async fn get_media_file_details(path: String) -> Result<MediaFileDetailsInfo, String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("File path is empty.".into());
  }

  tauri::async_runtime::spawn_blocking(move || {
    let p = Path::new(&clean);
    if !p.exists() {
      return Err(format!("File not found: {clean}"));
    }
    let meta = fs::metadata(p).map_err(|e| format!("Unable to read metadata: {e}"))?;
    let name = p
      .file_name()
      .and_then(|n| n.to_str())
      .unwrap_or(&clean)
      .to_string();
    let ext = extension_lower(p);
    let is_photo_file = is_photo_ext(&ext);
    let size_bytes = meta.len();
    let modified_ms = modified_ms_from_meta(&meta);
    let created_ms = meta
      .created()
      .ok()
      .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
      .map(|d| d.as_millis() as u64)
      .unwrap_or(modified_ms);

    let mut width: Option<u32> = None;
    let mut height: Option<u32> = None;
    let mut fps: Option<f64> = None;
    let mut codec: Option<String> = None;
    let mut bitrate_kbps: Option<u64> = None;
    let mut duration_sec: Option<f64> = None;
    let mut creation_time_tag: Option<String> = None;
    let mut gps_coordinates: Option<String> = None;
    let mut camera_model: Option<String> = None;

    if let Some(ffmpeg) = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ]) {
      let mut cmd = Command::new(&ffmpeg);
      cmd.args(["-hide_banner", "-i", &clean]);
      apply_no_window_flags(&mut cmd);
      if let Ok(output) = cmd.output() {
        let text = format!(
          "{}\n{}",
          String::from_utf8_lossy(&output.stdout),
          String::from_utf8_lossy(&output.stderr)
        );
        for line in text.lines() {
          let trimmed = line.trim();
          let lower = trimmed.to_ascii_lowercase();

          if duration_sec.is_none() && trimmed.contains("Duration:") {
            if let Some(pos) = trimmed.find("Duration:") {
              let token = trimmed[pos + 9..].split(',').next().unwrap_or("").trim();
              if let Some(secs) = parse_hms_seconds(token) {
                if secs > 0.0 {
                  duration_sec = Some(secs);
                }
              }
            }
          }

          if bitrate_kbps.is_none() && lower.contains("bitrate:") {
            if let Some(pos) = lower.find("bitrate:") {
              let after = trimmed[pos + 8..].trim();
              let num_str: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
              if let Ok(kb) = num_str.parse::<u64>() {
                if kb > 0 {
                  bitrate_kbps = Some(kb);
                }
              }
            }
          }

          if trimmed.contains("Video:") {
            if let Some(vpos) = trimmed.find("Video:") {
              let vrest = trimmed[vpos + 6..].trim();
              let parts: Vec<&str> = vrest.split(',').collect();
              if let Some(first) = parts.first() {
                let c = first.split_whitespace().next().unwrap_or("").trim();
                if !c.is_empty() {
                  codec = Some(c.to_string());
                }
              }
              for seg in parts {
                let s = seg.trim();
                if width.is_none() {
                  for token in s.split_whitespace() {
                    if let Some((w_str, h_str)) = token.split_once('x') {
                      if let (Ok(w), Ok(h)) = (w_str.parse::<u32>(), h_str.parse::<u32>()) {
                        if w >= 32 && h >= 32 && w <= 16384 && h <= 16384 {
                          width = Some(w);
                          height = Some(h);
                          break;
                        }
                      }
                    }
                  }
                }
                if fps.is_none() {
                  if let Some(num_str) = s.strip_suffix(" fps") {
                    if let Ok(val) = num_str.trim().parse::<f64>() {
                      if val >= 1.0 && val <= 480.0 {
                        fps = Some(val);
                      }
                    }
                  }
                }
              }
            }
          }

          if creation_time_tag.is_none() && lower.starts_with("creation_time") {
            if let Some((_, val)) = trimmed.split_once(':') {
              let clean_val = val.trim();
              if !clean_val.is_empty() {
                creation_time_tag = Some(clean_val.to_string());
              }
            }
          }

          if gps_coordinates.is_none() {
            if let Some((k, val)) = trimmed.split_once(':') {
              let k_lower = k.trim().to_ascii_lowercase();
              if k_lower == "location"
                || k_lower == "location-eng"
                || k_lower.starts_with("com.apple.quicktime.location")
                || k_lower == "xyz"
                || k_lower == "©xyz"
                || k_lower == "gpscoordinates"
                || k_lower == "gps_coordinates"
                || k_lower.contains("gps")
              {
                if let Some((lat, lng)) = parse_iso6709_or_coords(val.trim()) {
                  gps_coordinates = Some(format!("{lat:.6}, {lng:.6}"));
                }
              }
            }
          }

          if camera_model.is_none()
            && (lower.starts_with("com.apple.quicktime.model")
              || lower.starts_with("model ")
              || lower.starts_with("model:")
              || lower.starts_with("device_model"))
          {
            if let Some((_, val)) = trimmed.split_once(':') {
              let clean_val = val.trim();
              if !clean_val.is_empty() {
                camera_model = Some(clean_val.to_string());
              }
            }
          }
        }
      }
    }

    if !is_photo_file && gps_coordinates.is_none() {
      gps_coordinates = scan_video_atoms_for_gps(p);
    }

    Ok(MediaFileDetailsInfo {
      path: clean,
      name,
      extension: ext,
      is_photo: is_photo_file,
      size_bytes,
      modified_ms,
      created_ms,
      width,
      height,
      fps,
      codec,
      bitrate_kbps,
      duration_sec,
      creation_time_tag,
      gps_coordinates,
      camera_model,
    })
  })
  .await
  .map_err(|e| format!("Media details probe worker failed: {e}"))?
}

fn validate_entry_filename(name: &str) -> Result<String, String> {
  let trimmed = name.trim();
  if trimmed.is_empty() {
    return Err("Name cannot be empty.".into());
  }
  if trimmed == "." || trimmed == ".." {
    return Err("Invalid folder or file name.".into());
  }
  let invalid_chars = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
  if trimmed.chars().any(|c| c.is_control() || invalid_chars.contains(&c)) {
    return Err("Name contains invalid filename characters (< > : \" / \\ | ? *).".into());
  }
  if trimmed.ends_with('.') || trimmed.ends_with(' ') {
    return Err("Name cannot end with a period or space.".into());
  }
  Ok(trimmed.to_string())
}

#[tauri::command(async)]
fn rename_filesystem_entry(path: String, new_name: String) -> Result<RenameEntryResult, String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("Path is empty.".into());
  }
  let valid_name = validate_entry_filename(&new_name)?;
  let src = PathBuf::from(&clean);
  if !src.exists() {
    return Err(format!("Item not found: {clean}"));
  }
  let Some(parent) = src.parent() else {
    return Err("Cannot rename a root drive.".into());
  };
  if src.file_name().is_none() || clean.len() <= 3 && clean.ends_with(":\\") {
    return Err("Cannot rename a root drive.".into());
  }

  let dst = parent.join(&valid_name);
  let is_case_only_rename = clean.eq_ignore_ascii_case(&dst.to_string_lossy());
  if dst.exists() && !is_case_only_rename {
    return Err(format!("An item named \"{valid_name}\" already exists in this folder."));
  }

  let is_dir = src.is_dir();
  fs::rename(&src, &dst).map_err(|e| {
    format!(
      "Failed to rename \"{}\" to \"{valid_name}\": {e}",
      src.file_name().and_then(|n| n.to_str()).unwrap_or(&clean)
    )
  })?;

  Ok(RenameEntryResult {
    old_path: clean,
    new_path: normalize_win_path_str(&dst),
    new_name: valid_name,
    is_dir,
  })
}

#[cfg(target_os = "windows")]
fn send_to_windows_recycle_bin(target: &Path) -> Result<(), String> {
  #[repr(C)]
  struct ShFileOpStructW {
    hwnd: *mut std::ffi::c_void,
    w_func: u32,
    p_from: *const u16,
    p_to: *const u16,
    f_flags: u16,
    f_any_operations_aborted: i32,
    h_name_mappings: *mut std::ffi::c_void,
    lpsz_progress_title: *const u16,
  }

  #[link(name = "shell32")]
  unsafe extern "system" {
    fn SHFileOperationW(lp_file_op: *mut ShFileOpStructW) -> i32;
  }

  const FO_DELETE: u32 = 3;
  const FOF_SILENT: u16 = 0x0004;
  const FOF_NOCONFIRMATION: u16 = 0x0010;
  const FOF_ALLOWUNDO: u16 = 0x0040;
  const FOF_NOERRORUI: u16 = 0x0400;

  let path_str = normalize_win_path_str(target);
  let mut wide: Vec<u16> = path_str.encode_utf16().collect();
  wide.push(0);
  wide.push(0); // double-null terminated

  let mut op = ShFileOpStructW {
    hwnd: std::ptr::null_mut(),
    w_func: FO_DELETE,
    p_from: wide.as_ptr(),
    p_to: std::ptr::null(),
    f_flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT,
    f_any_operations_aborted: 0,
    h_name_mappings: std::ptr::null_mut(),
    lpsz_progress_title: std::ptr::null(),
  };

  let res = unsafe { SHFileOperationW(&mut op) };
  if res != 0 {
    return Err(format!("Recycle Bin operation failed (code {res})."));
  }
  if op.f_any_operations_aborted != 0 {
    return Err("Recycle Bin operation was aborted.".into());
  }
  Ok(())
}

#[tauri::command(async)]
fn delete_filesystem_entry(path: String, move_to_recycle_bin: Option<bool>) -> Result<(), String> {
  let clean = normalize_win_cli_str(path.trim());
  if clean.is_empty() {
    return Err("Path is empty.".into());
  }
  let p = Path::new(&clean);
  if !p.exists() {
    return Err(format!("Item does not exist: {clean}"));
  }
  if p.parent().is_none() || p.file_name().is_none() || (clean.len() <= 3 && clean.ends_with(":\\")) {
    return Err("Refusing to delete a root drive.".into());
  }

  let use_recycle = move_to_recycle_bin.unwrap_or(true);
  #[cfg(target_os = "windows")]
  if use_recycle {
    return send_to_windows_recycle_bin(p);
  }

  if p.is_dir() {
    fs::remove_dir_all(p).map_err(|e| format!("Failed to delete folder: {e}"))?;
  } else {
    fs::remove_file(p).map_err(|e| format!("Failed to delete file: {e}"))?;
  }
  Ok(())
}

#[tauri::command(async)]
fn check_paths_exist(paths: Vec<String>) -> Vec<bool> {
  paths
    .into_iter()
    .map(|raw| {
      let clean = normalize_win_cli_str(raw.trim());
      if clean.is_empty() {
        false
      } else {
        Path::new(&clean).exists()
      }
    })
    .collect()
}

fn percent_encode_query_component(input: &str) -> String {
  let mut out = String::with_capacity(input.len());
  for b in input.as_bytes() {
    match b {
      b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
        out.push(*b as char);
      }
      _ => {
        out.push_str(&format!("%{:02X}", b));
      }
    }
  }
  out
}

#[tauri::command]
fn open_media_window(
  app: tauri::AppHandle,
  media_path: String,
  title: Option<String>,
) -> Result<(), String> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() {
    return Err("Media path is empty.".into());
  }
  if !Path::new(&clean).exists() {
    return Err(format!("Media file not found: {clean}"));
  }
  let mut hasher = DefaultHasher::new();
  clean.hash(&mut hasher);
  let ts = std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  let label = format!("media-{:x}-{}", hasher.finish() & 0xFFFFFF, ts % 10000);
  let url_str = format!(
    "index.html?standaloneMedia={}",
    percent_encode_query_component(&clean)
  );
  let win_title = title
    .filter(|t| !t.trim().is_empty())
    .unwrap_or_else(|| {
      Path::new(&clean)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("StitchDVR Media Player")
        .to_string()
    });

  tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(url_str.into()))
    .title(&format!("{win_title} — StitchDVR"))
    .inner_size(1120.0, 720.0)
    .min_inner_size(480.0, 320.0)
    .build()
    .map_err(|e| format!("Failed to open new player window: {e}"))?;

  Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSubtitleFile {
  pub path: String,
  pub file_name: String,
  pub content: String,
  pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedSubtitleTrack {
  pub stream_index: u32,
  pub language: String,
  pub title: String,
  pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedAudioTrackInfo {
  pub stream_index: u32,
  pub audio_ordinal: u32,
  pub codec: String,
  pub language: String,
  pub title: String,
  pub channels: u32,
  pub channel_layout: String,
  pub sample_rate_hz: Option<u32>,
  pub bit_rate_kbps: Option<u32>,
  pub is_default: bool,
  pub is_forced: bool,
  pub is_commentary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedSubtitleTrackInfo {
  pub stream_index: u32,
  pub subtitle_ordinal: u32,
  pub codec: String,
  pub language: String,
  pub title: String,
  pub is_default: bool,
  pub is_forced: bool,
  pub is_sdh: bool,
  pub is_bitmap: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaTracksProbeResult {
  pub audio_tracks: Vec<EmbeddedAudioTrackInfo>,
  pub subtitle_tracks: Vec<EmbeddedSubtitleTrackInfo>,
  pub ffprobe_available: bool,
  pub ffmpeg_available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedAudioTrackResult {
  pub path: String,
  pub stream_index: u32,
  pub cached: bool,
}

fn is_allowed_subtitle_ext(path: &Path) -> bool {
  matches!(
    path
      .extension()
      .and_then(|e| e.to_str())
      .map(|s| s.to_ascii_lowercase())
      .as_deref(),
    Some("srt" | "vtt" | "ass" | "ssa" | "lrc")
  )
}

fn read_subtitle_file_limited(path: &Path) -> Option<String> {
  const MAX_BYTES: u64 = 4 * 1024 * 1024;
  let meta = fs::metadata(path).ok()?;
  if !meta.is_file() || meta.len() > MAX_BYTES {
    return None;
  }
  let bytes = fs::read(path).ok()?;
  Some(String::from_utf8_lossy(&bytes).to_string())
}

fn subtitle_stem_matches(media_stem: &str, candidate_file_name: &str) -> bool {
  let cand_lower = candidate_file_name.to_ascii_lowercase();
  let stem_lower = media_stem.to_ascii_lowercase();
  if stem_lower.is_empty() {
    return false;
  }
  let without_ext = Path::new(&cand_lower)
    .file_stem()
    .and_then(|s| s.to_str())
    .unwrap_or(&cand_lower);
  if without_ext == stem_lower {
    return true;
  }
  if let Some(rest) = without_ext.strip_prefix(&stem_lower) {
    return rest.starts_with('.') || rest.starts_with('_') || rest.starts_with('-');
  }
  false
}

#[tauri::command(async)]
fn discover_local_subtitles(media_path: String) -> Vec<DiscoveredSubtitleFile> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() {
    return Vec::new();
  }
  let media = Path::new(&clean);
  let Some(stem) = media.file_stem().and_then(|s| s.to_str()) else {
    return Vec::new();
  };

  let mut search_dirs: Vec<PathBuf> = Vec::new();
  if let Some(parent) = media.parent() {
    search_dirs.push(parent.to_path_buf());
  }
  // Scoped local-only subtitles folder: $DOWNLOAD/StitchDVR/Subtitles
  if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
    let dl_sub = PathBuf::from(home).join("Downloads").join("StitchDVR").join("Subtitles");
    if dl_sub.is_dir() {
      search_dirs.push(dl_sub);
    }
  }

  let mut results: Vec<DiscoveredSubtitleFile> = Vec::new();
  let mut seen: HashSet<String> = HashSet::new();

  for dir in search_dirs {
    let Ok(entries) = fs::read_dir(&dir) else {
      continue;
    };
    for entry in entries.flatten() {
      let p = entry.path();
      if !is_allowed_subtitle_ext(&p) {
        continue;
      }
      let Some(file_name) = p.file_name().and_then(|n| n.to_str()) else {
        continue;
      };
      if !subtitle_stem_matches(stem, file_name) {
        continue;
      }
      let p_str = normalize_win_path_str(&p);
      let key = p_str.to_ascii_lowercase();
      if !seen.insert(key) {
        continue;
      }
      if let Some(content) = read_subtitle_file_limited(&p) {
        results.push(DiscoveredSubtitleFile {
          path: p_str,
          file_name: file_name.to_string(),
          content,
          source: "sidecar".to_string(),
        });
      }
      if results.len() >= 12 {
        return results;
      }
    }
  }
  results
}

fn is_bitmap_subtitle_codec(codec: &str) -> bool {
  matches!(
    codec,
    "hdmv_pgs_subtitle" | "dvd_subtitle" | "dvb_subtitle" | "pgssub" | "xsub" | "vobsub"
  )
}

fn ffprobe_json_streams(clean: &str) -> Option<serde_json::Value> {
  let ffprobe = find_sidecar_binary(&[
    "ffprobe-x86_64-pc-windows-msvc.exe",
    "ffprobe.exe",
    "ffprobe",
  ])?;
  let mut probe_cmd = Command::new(&ffprobe);
  probe_cmd.args([
    "-v",
    "error",
    "-probesize",
    "10M",
    "-analyzeduration",
    "5M",
    "-print_format",
    "json",
    "-show_streams",
    "-show_format",
    clean,
  ]);
  let out = run_caption_command_with_output(probe_cmd)?;
  if !out.status.success() {
    return None;
  }
  serde_json::from_slice(&out.stdout).ok()
}

fn format_channel_label(channels: u32, layout: &str) -> String {
  if !layout.is_empty() {
    return layout.to_string();
  }
  match channels {
    1 => "mono".to_string(),
    2 => "stereo".to_string(),
    6 => "5.1".to_string(),
    8 => "7.1".to_string(),
    0 => "".to_string(),
    n => format!("{n}ch"),
  }
}

fn parse_ffmpeg_stream_header(line: &str) -> Option<(u32, String, String, String)> {
  // Expected shape:
  //   Stream #0:2(eng): Subtitle: subrip (srt) (default)
  //   Stream #0:1[0x2](eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
  //   Stream #0:3: Subtitle: ass
  let rest = line.trim().strip_prefix("Stream #0:")?;
  let mut idx_end = 0;
  for (i, ch) in rest.char_indices() {
    if ch.is_ascii_digit() {
      idx_end = i + ch.len_utf8();
    } else {
      break;
    }
  }
  if idx_end == 0 {
    return None;
  }
  let stream_index = rest[..idx_end].parse::<u32>().ok()?;
  let mut tail = &rest[idx_end..];

  // Skip optional PID marker like [0x1a]
  if tail.starts_with('[') {
    if let Some(close) = tail.find(']') {
      tail = &tail[close + 1..];
    }
  }

  // Parse optional language tag like (eng) or (und)
  let mut language = "und".to_string();
  if tail.starts_with('(') {
    if let Some(close) = tail.find(')') {
      let lang_raw = tail[1..close].trim();
      if !lang_raw.is_empty() {
        language = lang_raw.to_string();
      }
      tail = &tail[close + 1..];
    }
  }

  // Expect ": <Kind>: <details>"
  let after_colon = tail.trim_start().strip_prefix(':')?;
  let after_colon = after_colon.trim_start();
  let (kind, details) = if let Some(d) = after_colon.strip_prefix("Audio:") {
    ("audio", d.trim())
  } else if let Some(d) = after_colon.strip_prefix("Subtitle:") {
    ("subtitle", d.trim())
  } else if after_colon.starts_with("Video:") {
    ("video", "")
  } else {
    ("other", "")
  };

  Some((stream_index, language, kind.to_string(), details.to_string()))
}

fn parse_ffmpeg_i_streams(
  text: &str,
) -> (Vec<EmbeddedAudioTrackInfo>, Vec<EmbeddedSubtitleTrackInfo>) {
  let mut audio_tracks: Vec<EmbeddedAudioTrackInfo> = Vec::new();
  let mut subtitle_tracks: Vec<EmbeddedSubtitleTrackInfo> = Vec::new();

  // Track which newly added stream should receive subsequent Metadata: lines
  #[derive(Clone, Copy)]
  enum LastStreamTarget {
    Audio(usize),
    Subtitle(usize),
  }
  let mut last_target: Option<LastStreamTarget> = None;
  let mut in_metadata = false;

  for raw_line in text.lines() {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
      continue;
    }

    if trimmed.starts_with("Stream #0:") {
      in_metadata = false;
      last_target = None;
      let Some((stream_index, language, kind, details)) = parse_ffmpeg_stream_header(trimmed) else {
        continue;
      };
      let details_lower = details.to_ascii_lowercase();
      let is_default = details_lower.contains("(default)");
      let is_forced = details_lower.contains("(forced)");
      let is_hi = details_lower.contains("(hearing impaired)")
        || details_lower.contains("(sdh)")
        || details_lower.contains("hearing impaired");
      let is_comment = details_lower.contains("(comment)")
        || details_lower.contains("commentary");

      if kind == "audio" {
        let codec = details
          .split(|c: char| c == ',' || c == ' ' || c == '(')
          .next()
          .unwrap_or("unknown")
          .trim()
          .to_ascii_lowercase();

        let mut sample_rate_hz: Option<u32> = None;
        let mut bit_rate_kbps: Option<u32> = None;
        let mut channels: u32 = 0;
        let mut channel_layout = String::new();

        for seg in details.split(',') {
          let s = seg.trim();
          let sl = s.to_ascii_lowercase();
          if sample_rate_hz.is_none() {
            if let Some(hz_str) = sl.strip_suffix(" hz") {
              sample_rate_hz = hz_str.trim().parse::<u32>().ok();
              continue;
            }
          }
          if bit_rate_kbps.is_none() && sl.contains("kb/s") {
            let digits: String = sl
              .chars()
              .skip_while(|c| !c.is_ascii_digit())
              .take_while(|c| c.is_ascii_digit())
              .collect();
            if let Ok(v) = digits.parse::<u32>() {
              bit_rate_kbps = Some(v);
              continue;
            }
          }
          if channel_layout.is_empty() {
            if sl.starts_with("mono") {
              channels = 1;
              channel_layout = "mono".to_string();
            } else if sl.starts_with("stereo") {
              channels = 2;
              channel_layout = "stereo".to_string();
            } else if sl.starts_with("7.1") {
              channels = 8;
              channel_layout = s.split(' ').next().unwrap_or("7.1").to_string();
            } else if sl.starts_with("6.1") {
              channels = 7;
              channel_layout = s.split(' ').next().unwrap_or("6.1").to_string();
            } else if sl.starts_with("5.1") {
              channels = 6;
              channel_layout = s.split(' ').next().unwrap_or("5.1").to_string();
            } else if sl.starts_with("5.0") {
              channels = 5;
              channel_layout = "5.0".to_string();
            } else if sl.starts_with("4.0") {
              channels = 4;
              channel_layout = "4.0".to_string();
            } else if sl.starts_with("2.1") {
              channels = 3;
              channel_layout = "2.1".to_string();
            } else if let Some(ch_str) = sl.strip_suffix(" channels") {
              if let Ok(n) = ch_str.trim().parse::<u32>() {
                channels = n;
                channel_layout = format!("{n}ch");
              }
            }
          }
        }

        let title = if !channel_layout.is_empty() {
          format!("{} ({codec} {channel_layout})", language.to_ascii_uppercase())
        } else {
          format!("Audio #{} ({codec})", audio_tracks.len() + 1)
        };
        let idx = audio_tracks.len();
        audio_tracks.push(EmbeddedAudioTrackInfo {
          stream_index,
          audio_ordinal: idx as u32,
          codec,
          language,
          title,
          channels,
          channel_layout,
          sample_rate_hz,
          bit_rate_kbps,
          is_default,
          is_forced,
          is_commentary: is_comment,
        });
        last_target = Some(LastStreamTarget::Audio(idx));
      } else if kind == "subtitle" {
        let codec = details
          .split(|c: char| c == ',' || c == ' ' || c == '(')
          .next()
          .unwrap_or("unknown")
          .trim()
          .to_ascii_lowercase();
        let is_bitmap = is_bitmap_subtitle_codec(&codec);
        let title = if is_hi {
          "SDH".to_string()
        } else {
          language.to_ascii_uppercase()
        };
        let idx = subtitle_tracks.len();
        subtitle_tracks.push(EmbeddedSubtitleTrackInfo {
          stream_index,
          subtitle_ordinal: idx as u32,
          codec,
          language,
          title,
          is_default,
          is_forced,
          is_sdh: is_hi,
          is_bitmap,
        });
        last_target = Some(LastStreamTarget::Subtitle(idx));
      }
      continue;
    }

    if trimmed == "Metadata:" {
      in_metadata = last_target.is_some();
      continue;
    }

    // Any top-level section header ends stream metadata parsing
    if trimmed.starts_with("Chapter #")
      || trimmed.starts_with("At least one output")
      || trimmed.starts_with("Output #")
      || trimmed.starts_with("Duration:")
      || trimmed.starts_with("Input #")
      || trimmed.starts_with("Program ")
    {
      in_metadata = false;
      last_target = None;
      continue;
    }

    if in_metadata {
      if let (Some(target), Some((key_raw, val_raw))) = (last_target, trimmed.split_once(':')) {
        let key = key_raw.trim().to_ascii_lowercase();
        let val = val_raw.trim();
        if val.is_empty() {
          continue;
        }
        match target {
          LastStreamTarget::Audio(i) => {
            if let Some(track) = audio_tracks.get_mut(i) {
              if key == "title" {
                track.title = val.to_string();
                if val.to_ascii_lowercase().contains("commentary") {
                  track.is_commentary = true;
                }
              } else if key == "language" && track.language == "und" {
                track.language = val.to_string();
              } else if (key == "bps" || key.starts_with("bps-")) && track.bit_rate_kbps.is_none() {
                if let Ok(bps) = val.parse::<u64>() {
                  if bps > 0 {
                    track.bit_rate_kbps = Some((bps / 1000) as u32);
                  }
                }
              }
            }
          }
          LastStreamTarget::Subtitle(i) => {
            if let Some(track) = subtitle_tracks.get_mut(i) {
              if key == "title" {
                track.title = val.to_string();
                let vl = val.to_ascii_lowercase();
                if vl.contains("sdh") || vl.contains("hearing impaired") {
                  track.is_sdh = true;
                }
                if vl.contains("forced") {
                  track.is_forced = true;
                }
              } else if key == "language" && track.language == "und" {
                track.language = val.to_string();
              }
            }
          }
        }
      }
    }
  }

  (audio_tracks, subtitle_tracks)
}

fn probe_streams_with_ffmpeg(
  ffmpeg: &Path,
  clean: &str,
) -> (Vec<EmbeddedAudioTrackInfo>, Vec<EmbeddedSubtitleTrackInfo>) {
  let mut cmd = Command::new(ffmpeg);
  cmd.args([
    "-hide_banner",
    "-probesize",
    "10M",
    "-analyzeduration",
    "5M",
    "-i",
    clean,
  ]);

  let Some(output) = run_caption_command_with_output(cmd) else {
    return (Vec::new(), Vec::new());
  };
  let combined = format!(
    "{}\n{}",
    String::from_utf8_lossy(&output.stdout),
    String::from_utf8_lossy(&output.stderr)
  );
  parse_ffmpeg_i_streams(&combined)
}

fn parse_ffprobe_json_tracks(
  json: &serde_json::Value,
) -> (Vec<EmbeddedAudioTrackInfo>, Vec<EmbeddedSubtitleTrackInfo>) {
  let mut audio_tracks: Vec<EmbeddedAudioTrackInfo> = Vec::new();
  let mut subtitle_tracks: Vec<EmbeddedSubtitleTrackInfo> = Vec::new();

  if let Some(streams) = json.get("streams").and_then(|s| s.as_array()) {
    for stream in streams {
      let codec_type = stream
        .get("codec_type")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
      let stream_index = stream
        .get("index")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
      let codec = stream
        .get("codec_name")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_ascii_lowercase();
      let tags = stream.get("tags");
      let language = tags
        .and_then(|t| t.get("language"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("und")
        .to_string();
      let raw_title = tags
        .and_then(|t| t.get("title"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .unwrap_or("")
        .to_string();
      let disp = stream.get("disposition");
      let is_default = disp
        .and_then(|d| d.get("default"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0)
        != 0;
      let is_forced = disp
        .and_then(|d| d.get("forced"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0)
        != 0;
      let is_comment = disp
        .and_then(|d| d.get("comment"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0)
        != 0
        || raw_title.to_ascii_lowercase().contains("commentary");
      let is_hi = disp
        .and_then(|d| d.get("hearing_impaired"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0)
        != 0
        || raw_title.to_ascii_lowercase().contains("sdh")
        || raw_title.to_ascii_lowercase().contains("hearing impaired");

      if codec_type == "audio" {
        let channels = stream
          .get("channels")
          .and_then(|v| v.as_u64())
          .unwrap_or(0) as u32;
        let raw_layout = stream
          .get("channel_layout")
          .and_then(|v| v.as_str())
          .unwrap_or("");
        let channel_layout = format_channel_label(channels, raw_layout);
        let sample_rate_hz = stream
          .get("sample_rate")
          .and_then(|v| v.as_str())
          .and_then(|s| s.parse::<u32>().ok());
        let bit_rate_kbps = stream
          .get("bit_rate")
          .and_then(|v| v.as_str())
          .and_then(|s| s.parse::<u64>().ok())
          .map(|bps| (bps / 1000) as u32);
        let title = if !raw_title.is_empty() {
          raw_title
        } else if !channel_layout.is_empty() {
          format!("{} ({codec} {channel_layout})", language.to_ascii_uppercase())
        } else {
          format!("Audio #{} ({codec})", audio_tracks.len() + 1)
        };
        audio_tracks.push(EmbeddedAudioTrackInfo {
          stream_index,
          audio_ordinal: audio_tracks.len() as u32,
          codec,
          language,
          title,
          channels,
          channel_layout,
          sample_rate_hz,
          bit_rate_kbps,
          is_default,
          is_forced,
          is_commentary: is_comment,
        });
      } else if codec_type == "subtitle" {
        let is_bitmap = is_bitmap_subtitle_codec(&codec);
        let title = if !raw_title.is_empty() {
          raw_title
        } else if is_hi {
          "SDH".to_string()
        } else {
          language.to_ascii_uppercase()
        };
        subtitle_tracks.push(EmbeddedSubtitleTrackInfo {
          stream_index,
          subtitle_ordinal: subtitle_tracks.len() as u32,
          codec,
          language,
          title,
          is_default,
          is_forced,
          is_sdh: is_hi,
          is_bitmap,
        });
      }
    }
  }

  (audio_tracks, subtitle_tracks)
}

#[tauri::command]
async fn probe_media_tracks(media_path: String) -> MediaTracksProbeResult {
  let clean = normalize_win_cli_str(media_path.trim());
  let ffprobe_available = find_sidecar_binary(&[
    "ffprobe-x86_64-pc-windows-msvc.exe",
    "ffprobe.exe",
    "ffprobe",
  ])
  .is_some();
  let ffmpeg_bin = find_sidecar_binary(&[
    "ffmpeg-x86_64-pc-windows-msvc.exe",
    "ffmpeg.exe",
    "ffmpeg",
  ]);
  let ffmpeg_available = ffmpeg_bin.is_some();

  if clean.is_empty() || !Path::new(&clean).is_file() || (!ffprobe_available && !ffmpeg_available) {
    return MediaTracksProbeResult {
      audio_tracks: Vec::new(),
      subtitle_tracks: Vec::new(),
      ffprobe_available,
      ffmpeg_available,
    };
  }

  tauri::async_runtime::spawn_blocking(move || {
    if let Some(json) = ffprobe_json_streams(&clean) {
      let (audio_tracks, subtitle_tracks) = parse_ffprobe_json_tracks(&json);
      return MediaTracksProbeResult {
        audio_tracks,
        subtitle_tracks,
        ffprobe_available,
        ffmpeg_available,
      };
    }

    if let Some(ffmpeg) = ffmpeg_bin {
      let (audio_tracks, subtitle_tracks) = probe_streams_with_ffmpeg(&ffmpeg, &clean);
      return MediaTracksProbeResult {
        audio_tracks,
        subtitle_tracks,
        ffprobe_available,
        ffmpeg_available,
      };
    }

    MediaTracksProbeResult {
      audio_tracks: Vec::new(),
      subtitle_tracks: Vec::new(),
      ffprobe_available,
      ffmpeg_available,
    }
  })
  .await
  .unwrap_or(MediaTracksProbeResult {
    audio_tracks: Vec::new(),
    subtitle_tracks: Vec::new(),
    ffprobe_available,
    ffmpeg_available,
  })
}

fn run_ffmpeg_extract_subtitle_vtt(ffmpeg: &Path, clean: &str, stream_index: u32) -> Option<String> {
  if let Some(cache_path) = subtitle_cache_file_path(clean, stream_index) {
    if let Some(cached) = read_cached_subtitle_vtt(&cache_path) {
      return Some(cached);
    }
  }

  let mut ext_cmd = Command::new(ffmpeg);
  ext_cmd.args([
    "-v",
    "error",
    "-threads",
    "0",
    "-i",
    clean,
    "-vn",
    "-an",
    "-dn",
    "-map",
    &format!("0:{stream_index}"),
    "-f",
    "webvtt",
    "pipe:1",
  ]);

  let ext_out = run_caption_command_with_output(ext_cmd)?;
  if ext_out.status.success()
    && !ext_out.stdout.is_empty()
    && ext_out.stdout.len() <= 8 * 1024 * 1024
  {
    let content = String::from_utf8_lossy(&ext_out.stdout).to_string();
    if let Some(cache_path) = subtitle_cache_file_path(clean, stream_index) {
      let tmp_path = cache_path.with_extension("tmp.vtt");
      if fs::write(&tmp_path, content.as_bytes()).is_ok() {
        let _ = fs::rename(&tmp_path, &cache_path);
      }
    }
    Some(content)
  } else {
    None
  }
}

/// Extracts all uncached text subtitle streams in ONE single FFmpeg demux pass
/// so large MKV files are read off disk once instead of up to 12 times.
fn run_ffmpeg_extract_all_subtitles_single_pass(
  ffmpeg: &Path,
  clean: &str,
  metas: &[EmbeddedSubtitleTrackInfo],
) -> Vec<ExtractedSubtitleTrack> {
  let mut tracks: Vec<ExtractedSubtitleTrack> = Vec::new();
  let mut uncached: Vec<(&EmbeddedSubtitleTrackInfo, PathBuf, PathBuf)> = Vec::new();

  for meta in metas.iter().filter(|m| !m.is_bitmap).take(12) {
    if let Some(cache_path) = subtitle_cache_file_path(clean, meta.stream_index) {
      if let Some(cached) = read_cached_subtitle_vtt(&cache_path) {
        tracks.push(ExtractedSubtitleTrack {
          stream_index: meta.stream_index,
          language: meta.language.clone(),
          title: meta.title.clone(),
          content: cached,
        });
        continue;
      }
      let tmp_path = cache_path.with_extension("tmp.vtt");
      uncached.push((meta, cache_path, tmp_path));
    } else if let Some(content) = run_ffmpeg_extract_subtitle_vtt(ffmpeg, clean, meta.stream_index) {
      tracks.push(ExtractedSubtitleTrack {
        stream_index: meta.stream_index,
        language: meta.language.clone(),
        title: meta.title.clone(),
        content,
      });
    }
  }

  if !uncached.is_empty() {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-v", "error", "-y", "-threads", "0", "-i", clean, "-vn", "-an", "-dn"]);
    for (meta, _cache, tmp) in &uncached {
      cmd.args([
        "-map",
        &format!("0:{}", meta.stream_index),
        "-f",
        "webvtt",
        &normalize_win_path_str(tmp),
      ]);
    }
    let _ = run_caption_command_with_output(cmd);

    for (meta, cache_path, tmp_path) in uncached {
      let mut loaded: Option<String> = None;
      if let Ok(m) = fs::metadata(&tmp_path) {
        if m.len() > 0 && m.len() <= 8 * 1024 * 1024 {
          let _ = fs::rename(&tmp_path, &cache_path);
          loaded = read_cached_subtitle_vtt(&cache_path);
        } else {
          let _ = fs::remove_file(&tmp_path);
        }
      }
      if loaded.is_none() {
        loaded = run_ffmpeg_extract_subtitle_vtt(ffmpeg, clean, meta.stream_index);
      }
      if let Some(content) = loaded {
        tracks.push(ExtractedSubtitleTrack {
          stream_index: meta.stream_index,
          language: meta.language.clone(),
          title: meta.title.clone(),
          content,
        });
      }
    }
  }

  tracks.sort_by_key(|t| t.stream_index);
  tracks
}

#[tauri::command]
async fn extract_single_embedded_subtitle(
  media_path: String,
  stream_index: u32,
) -> Result<ExtractedSubtitleTrack, String> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() || !Path::new(&clean).is_file() {
    return Err("Media file does not exist.".into());
  }

  tauri::async_runtime::spawn_blocking(move || {
    let ffmpeg = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ])
    .ok_or_else(|| "FFmpeg binary not found.".to_string())?;

    let content = run_ffmpeg_extract_subtitle_vtt(&ffmpeg, &clean, stream_index)
      .ok_or_else(|| format!("Failed to extract subtitle stream #{stream_index}."))?;

    Ok(ExtractedSubtitleTrack {
      stream_index,
      language: "und".to_string(),
      title: format!("Subtitle #{stream_index}"),
      content,
    })
  })
  .await
  .map_err(|e| format!("Subtitle extraction task failed: {e}"))?
}

#[tauri::command]
async fn probe_and_extract_embedded_subtitles(
  media_path: String,
) -> Vec<ExtractedSubtitleTrack> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() || !Path::new(&clean).is_file() {
    return Vec::new();
  }

  tauri::async_runtime::spawn_blocking(move || {
    let Some(ffmpeg) = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ]) else {
      return Vec::new();
    };

    // Prefer ffprobe JSON when available, otherwise fall back seamlessly to bundled ffmpeg -i!
    let subtitle_metas = if let Some(json) = ffprobe_json_streams(&clean) {
      parse_ffprobe_json_tracks(&json).1
    } else {
      probe_streams_with_ffmpeg(&ffmpeg, &clean).1
    };

    run_ffmpeg_extract_all_subtitles_single_pass(&ffmpeg, &clean, &subtitle_metas)
  })
  .await
  .unwrap_or_default()
}

#[tauri::command]
async fn extract_embedded_audio_track(
  media_path: String,
  stream_index: u32,
) -> Result<ExtractedAudioTrackResult, String> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() || !Path::new(&clean).is_file() {
    return Err("Media file does not exist.".into());
  }

  tauri::async_runtime::spawn_blocking(move || {
    let ffmpeg = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ])
    .ok_or_else(|| "FFmpeg binary is required to decode/switch embedded MKV audio tracks.".to_string())?;

    let meta = fs::metadata(&clean).map_err(|e| format!("Cannot read file metadata: {e}"))?;
    let mtime = meta
      .modified()
      .ok()
      .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
      .map(|d| d.as_secs())
      .unwrap_or(0);

    // Deterministic FNV-1a 64-bit cache key based on path + size + mtime + stream_index
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in format!("{clean}|{}|{mtime}|{stream_index}", meta.len()).as_bytes() {
      hash ^= *b as u64;
      hash = hash.wrapping_mul(0x100000001b3);
    }

    let cache_dir = std::env::temp_dir().join("stitchdvr-audio-cache");
    let _ = fs::create_dir_all(&cache_dir);
    let out_path = cache_dir.join(format!("track_{hash:016x}_s{stream_index}.m4a"));

    if out_path.is_file() {
      if let Ok(cm) = fs::metadata(&out_path) {
        if cm.len() > 256 {
          return Ok(ExtractedAudioTrackResult {
            path: normalize_win_path_str(&out_path),
            stream_index,
            cached: true,
          });
        }
      }
    }

    let tmp_path = cache_dir.join(format!("track_{hash:016x}_s{stream_index}.tmp.m4a"));
    let mut cmd = Command::new(&ffmpeg);
    cmd.args([
      "-v",
      "error",
      "-y",
      "-i",
      &clean,
      "-map",
      &format!("0:{stream_index}"),
      "-vn",
      "-sn",
      "-dn",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      tmp_path.to_str().unwrap_or(""),
    ]);
    apply_no_window_flags(&mut cmd);

    let out = cmd.output().map_err(|e| format!("Failed to start FFmpeg: {e}"))?;
    if !out.status.success() {
      let _ = fs::remove_file(&tmp_path);
      let stderr = String::from_utf8_lossy(&out.stderr);
      return Err(format!("FFmpeg failed to extract audio stream #{stream_index}: {}", stderr.trim()));
    }

    if let Err(e) = fs::rename(&tmp_path, &out_path) {
      let _ = fs::copy(&tmp_path, &out_path).map_err(|ce| format!("Failed to cache audio track: {e} / {ce}"))?;
      let _ = fs::remove_file(&tmp_path);
    }

    Ok(ExtractedAudioTrackResult {
      path: normalize_win_path_str(&out_path),
      stream_index,
      cached: false,
    })
  })
  .await
  .map_err(|e| format!("Audio extraction task failed: {e}"))?
}

#[tauri::command]
async fn generate_whisper_subtitles(
  media_path: String,
  language: Option<String>,
) -> Result<ExtractedSubtitleTrack, String> {
  let clean = normalize_win_cli_str(media_path.trim());
  if clean.is_empty() || !Path::new(&clean).is_file() {
    return Err("Media file not found.".to_string());
  }

  let lang_clean = language
    .as_deref()
    .map(|l| l.trim().to_ascii_lowercase())
    .filter(|l| !l.is_empty() && l.len() <= 10 && l.chars().all(|c| c.is_ascii_alphabetic() || c == '-'));

  tauri::async_runtime::spawn_blocking(move || {
    let Some(whisper) = find_sidecar_binary(&[
      "whisper-cli.exe",
      "whisper-cli",
      "whisper.exe",
      "whisper",
    ]) else {
      return Err(
        "No local whisper.cpp binary found (place whisper-cli in binaries/ for offline caption generation)."
          .to_string(),
      );
    };

    let Some(ffmpeg) = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ]) else {
      return Err("FFmpeg binary is required to extract 16kHz audio for local Whisper.".to_string());
    };

    let model_dir = whisper.parent().unwrap_or_else(|| Path::new("."));
    let model_candidates = [
      "ggml-base.en.bin",
      "ggml-base.bin",
      "ggml-small.en.bin",
      "ggml-small.bin",
      "ggml-tiny.en.bin",
      "ggml-tiny.bin",
    ];
    let model_path = model_candidates
      .iter()
      .map(|name| model_dir.join(name))
      .find(|p| p.is_file())
      .ok_or_else(|| "No local Whisper model (e.g. ggml-base.bin) found beside whisper-cli.".to_string())?;

    let ts = std::time::SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .map(|d| d.as_millis())
      .unwrap_or(0);
    let temp_wav = std::env::temp_dir().join(format!("stitchdvr_whisper_{ts}.wav"));
    let temp_out_base = std::env::temp_dir().join(format!("stitchdvr_whisper_{ts}"));
    let temp_srt = std::env::temp_dir().join(format!("stitchdvr_whisper_{ts}.srt"));

    let mut wav_cmd = Command::new(&ffmpeg);
    wav_cmd.args([
      "-y",
      "-v",
      "error",
      "-i",
      &clean,
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
    ]);
    wav_cmd.arg(&temp_wav);
    apply_no_window_flags(&mut wav_cmd);
    let wav_ok = wav_cmd.output().map(|o| o.status.success()).unwrap_or(false);
    if !wav_ok {
      let _ = fs::remove_file(&temp_wav);
      return Err("Failed to extract audio track for local Whisper.".to_string());
    }

    let mut w_cmd = Command::new(&whisper);
    w_cmd.arg("-m").arg(&model_path);
    w_cmd.arg("-f").arg(&temp_wav);
    w_cmd.arg("-osrt");
    w_cmd.arg("-of").arg(&temp_out_base);
    if let Some(ref lang) = lang_clean {
      w_cmd.arg("-l").arg(lang);
    }
    apply_no_window_flags(&mut w_cmd);
    let w_res = w_cmd.output();
    let _ = fs::remove_file(&temp_wav);

    let ok = w_res.map(|o| o.status.success()).unwrap_or(false);
    if !ok || !temp_srt.is_file() {
      let _ = fs::remove_file(&temp_srt);
      return Err("Local Whisper exited without producing an SRT transcript.".to_string());
    }

    let content = fs::read_to_string(&temp_srt)
      .map_err(|e| format!("Failed reading Whisper SRT output: {e}"))?;
    let _ = fs::remove_file(&temp_srt);

    Ok(ExtractedSubtitleTrack {
      stream_index: 0,
      language: lang_clean.unwrap_or_else(|| "Auto".to_string()),
      title: "Offline Whisper Captions".to_string(),
      content,
    })
  })
  .await
  .map_err(|e| format!("Whisper background task failed: {e}"))?
}

#[tauri::command]
async fn open_detached_captions_window(app: tauri::AppHandle) -> Result<(), String> {
  if let Some(existing) = app.get_webview_window("detached-captions") {
    let _ = existing.unminimize();
    let _ = existing.show();
    let _ = existing.set_focus();
    return Ok(());
  }
  tauri::WebviewWindowBuilder::new(
    &app,
    "detached-captions",
    tauri::WebviewUrl::App("index.html?detachedCaptions=1".into()),
  )
  .title("Closed Captions — StitchDVR")
  .inner_size(520.0, 420.0)
  .min_inner_size(280.0, 180.0)
  .resizable(true)
  .always_on_top(false)
  .build()
  .map_err(|e| format!("Failed to open detached captions window: {e}"))?;
  Ok(())
}

#[tauri::command]
async fn set_detached_captions_always_on_top(
  app: tauri::AppHandle,
  always_on_top: bool,
) -> Result<(), String> {
  if let Some(win) = app.get_webview_window("detached-captions") {
    win
      .set_always_on_top(always_on_top)
      .map_err(|e| format!("Failed to update always-on-top: {e}"))?;
  }
  Ok(())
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
    .ok_or_else(|| "Could not locate ffmpeg binary.".to_string())?;

    let rife = find_sidecar_binary(&[
      "rife-ncnn-vulkan-x86_64-pc-windows-msvc.exe",
      "rife-ncnn-vulkan.exe",
      "rife-ncnn-vulkan",
    ])
    .ok_or_else(|| "Could not locate rife-ncnn-vulkan binary.".to_string())?;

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

// ============================================================================
// Crash-Safe Rolling Diagnostics Log File Engine
// ============================================================================

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DiagLogWriteResult {
  temp_status: Option<DiagTempStatus>,
  temp_error: Option<String>,
  live_file: Option<String>,
  live_file_bytes: Option<u64>,
  live_file_error: Option<String>,
}

const DEFAULT_LIVE_LOG_NAME: &str = "stitch-dvr-live-diagnostics.txt";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DiagTempStatus {
  temp_dir: String,
  file_count: u32,
  total_bytes: u64,
  active_file: Option<String>,
  active_file_bytes: u64,
  files: Vec<String>,
}

fn resolve_diag_temp_dir(custom_dir: Option<&str>) -> Result<std::path::PathBuf, String> {
  let target = match custom_dir.map(|s| s.trim()).filter(|s| !s.is_empty()) {
    Some(dir) => std::path::PathBuf::from(normalize_win_cli_str(dir)),
    None => std::env::temp_dir().join("stitchdvr-diagnostics"),
  };
  fs::create_dir_all(&target)
    .map_err(|e| format!("Failed to create temp diagnostics folder '{}': {e}", target.display()))?;
  Ok(target)
}

fn list_sorted_diag_files(dir: &Path) -> Vec<(std::path::PathBuf, u64, u128)> {
  let mut items: Vec<(std::path::PathBuf, u64, u128)> = Vec::new();
  if let Ok(entries) = fs::read_dir(dir) {
    for entry in entries.flatten() {
      let path = entry.path();
      if !path.is_file() {
        continue;
      }
      let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_lowercase();
      if !name.starts_with("stitch-dvr-diag-") || !name.ends_with(".txt") {
        continue;
      }
      let meta = match entry.metadata() {
        Ok(m) => m,
        Err(_) => continue,
      };
      let mod_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
      items.push((path, meta.len(), mod_ms));
    }
  }
  items.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));
  items
}

fn make_diag_filename(dir: &Path) -> std::path::PathBuf {
  let now_ms = std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  let secs = now_ms / 1000;
  let ms = now_ms % 1000;
  let base = format!("stitch-dvr-diag-{secs}-{ms:03}.txt");
  let candidate = dir.join(&base);
  if !candidate.exists() {
    return candidate;
  }
  for idx in 1..1000 {
    let alt = dir.join(format!("stitch-dvr-diag-{secs}-{ms:03}-{idx}.txt"));
    if !alt.exists() {
      return alt;
    }
  }
  candidate
}

#[tauri::command(async)]
fn diag_get_default_temp_dir() -> Result<String, String> {
  let dir = resolve_diag_temp_dir(None)?;
  Ok(normalize_win_path_str(&dir))
}

#[tauri::command]
async fn diag_pick_folder(default_dir: Option<String>) -> Result<Option<String>, String> {
  let start_dir = default_dir.or_else(|| resolve_diag_temp_dir(None).ok().map(|p| normalize_win_path_str(&p)));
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
         $dlg.Description = 'Select Temp Diagnostics Log Folder'; \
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
        .map_err(|e| format!("Failed to open diagnostics folder dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Diagnostics folder dialog failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = start_dir;
    Ok(None)
  }
}

#[tauri::command]
async fn diag_pick_log_file(default_path: Option<String>) -> Result<Option<String>, String> {
  #[cfg(target_os = "windows")]
  {
    let init_path = default_path
      .as_deref()
      .map(|s| normalize_win_cli_str(s.trim()))
      .filter(|s| !s.is_empty());

    return tauri::async_runtime::spawn_blocking(move || {
      let esc = |s: &str| s.replace('\'', "''");
      let mut init_lines = String::from("$dlg.FileName = 'stitch-dvr-live-diagnostics.txt';");
      if let Some(p) = init_path {
        let pb = Path::new(&p);
        if let Some(parent) = pb.parent().filter(|d| d.is_dir()) {
          init_lines.push_str(&format!(
            " $dlg.InitialDirectory = '{}';",
            esc(&normalize_win_cli_str(&parent.to_string_lossy()))
          ));
        }
        if let Some(fname) = pb.file_name().and_then(|n| n.to_str()) {
          init_lines = format!("$dlg.FileName = '{}';", esc(fname));
          if let Some(parent) = pb.parent().filter(|d| d.is_dir()) {
            init_lines.push_str(&format!(
              " $dlg.InitialDirectory = '{}';",
              esc(&normalize_win_cli_str(&parent.to_string_lossy()))
            ));
          }
        }
      }
      let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.SaveFileDialog; \
         $dlg.Title = 'Select Live Rolling Diagnostics Log File'; \
         $dlg.Filter = 'Text Log Files (*.txt;*.log)|*.txt;*.log|All Files (*.*)|*.*'; \
         $dlg.DefaultExt = 'txt'; \
         $dlg.OverwritePrompt = $false; \
         {} \
         if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ \
           [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
           [Console]::Out.Write($dlg.FileName) \
         }}",
        init_lines
      );

      let mut cmd = Command::new("powershell");
      cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", &ps_script]);
      apply_no_window_flags(&mut cmd);
      let output = cmd
        .output()
        .map_err(|e| format!("Failed to open live log file dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Live log file dialog failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = default_path;
    Ok(None)
  }
}

#[tauri::command(async)]
fn diag_get_temp_status(temp_dir: Option<String>) -> Result<DiagTempStatus, String> {
  Ok(read_diag_temp_status(&resolve_diag_temp_dir(temp_dir.as_deref())?))
}

fn read_diag_temp_status(dir: &Path) -> DiagTempStatus {
  let files = list_sorted_diag_files(dir);
  let active = files.last();
  DiagTempStatus {
    temp_dir: normalize_win_path_str(dir),
    file_count: files.len() as u32,
    total_bytes: files.iter().map(|(_, len, _)| *len).sum(),
    active_file: active.map(|(p, _, _)| normalize_win_path_str(p)),
    active_file_bytes: active.map(|(_, len, _)| *len).unwrap_or(0),
    files: files
      .iter()
      .filter_map(|(p, _, _)| p.file_name().and_then(|n| n.to_str()).map(|s| s.to_string()))
      .collect(),
  }
}

#[tauri::command(async)]
fn diag_open_temp_folder(temp_dir: Option<String>) -> Result<String, String> {
  let dir = resolve_diag_temp_dir(temp_dir.as_deref())?;
  let dir_str = normalize_win_path_str(&dir);
  open_in_explorer(dir_str.clone(), Some(false))?;
  Ok(dir_str)
}

#[tauri::command(async)]
fn diag_clear_temp_folder(temp_dir: Option<String>) -> Result<(), String> {
  let dir = resolve_diag_temp_dir(temp_dir.as_deref())?;
  for (path, _, _) in list_sorted_diag_files(&dir) {
    let _ = fs::remove_file(path);
  }
  Ok(())
}

/// Appends to the live log. When it would pass `max_bytes`, the oldest entries are dropped and the
/// newest are kept in the same file.
fn append_live_log(path: &Path, chunk: &[u8], max_bytes: u64) -> std::io::Result<u64> {
  use std::io::Write;
  let len = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
  if len > 0 && len.saturating_add(chunk.len() as u64) > max_bytes {
    if is_stitch_log(path)? {
      // Cut to 75% so a full log is not rewritten on every append.
      let keep = (max_bytes / 4 * 3).saturating_sub(chunk.len() as u64);
      trim_live_log(path, len, keep)?;
    } else {
      // Not one of our logs: never delete someone's own text, move it aside instead.
      let stamp = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
      fs::rename(path, path.with_extension(format!("{stamp}.bak.txt")))?;
    }
  }
  let mut file = fs::OpenOptions::new().create(true).append(true).open(path)?;
  file.write_all(chunk)?;
  file.flush()?;
  Ok(file.metadata()?.len())
}

fn is_stitch_log(path: &Path) -> std::io::Result<bool> {
  let mut head = Vec::new();
  fs::File::open(path)?.take(4096).read_to_end(&mut head)?;
  Ok(String::from_utf8_lossy(&head).contains("STITCH DVR"))
}

fn trim_live_log(path: &Path, len: u64, keep: u64) -> std::io::Result<()> {
  let mut tail = Vec::new();
  let mut file = fs::File::open(path)?;
  file.seek(SeekFrom::Start(len.saturating_sub(keep)))?;
  file.read_to_end(&mut tail)?;
  drop(file);
  // Start on a whole line.
  let start = tail.iter().position(|b| *b == b'\n').map(|i| i + 1).unwrap_or(tail.len());
  let mut out = b"==== STITCH DVR LIVE DIAGNOSTICS (older entries removed to stay within the size limit) ====\n".to_vec();
  out.extend_from_slice(&tail[start..]);

  // Write a copy and swap it in, so a crash midway cannot lose the log.
  let mut tmp_name = path.as_os_str().to_os_string();
  tmp_name.push(".tmp");
  let tmp = PathBuf::from(tmp_name);
  fs::write(&tmp, &out)?;
  if fs::rename(&tmp, path).is_err() {
    // Another program has the log open: rewrite it in place.
    let res = fs::write(path, &out);
    let _ = fs::remove_file(&tmp);
    res?;
  }
  Ok(())
}

fn append_temp_logs(dir: &Path, chunk: &[u8], max_bytes: u64, keep_files: usize) -> Result<(), String> {
  use std::io::Write;
  let mut files = list_sorted_diag_files(dir);
  let active_path = match files.last() {
    Some((p, len, _)) if (*len + chunk.len() as u64) <= max_bytes => p.clone(),
    _ => {
      let created = make_diag_filename(dir);
      files.push((created.clone(), 0, 0));
      created
    }
  };
  let mut active_file = fs::OpenOptions::new()
    .create(true)
    .append(true)
    .open(&active_path)
    .map_err(|e| format!("Failed to open temp diag log '{}': {e}", active_path.display()))?;
  active_file
    .write_all(chunk)
    .and_then(|_| active_file.flush())
    .map_err(|e| format!("Failed to write temp diag log '{}': {e}", active_path.display()))?;

  // Active file is last in the list, so the oldest go first.
  while files.len() > keep_files {
    let _ = fs::remove_file(files.remove(0).0);
  }
  Ok(())
}

#[tauri::command(async)]
fn diag_append_rolling_log(
  chunk: String,
  temp_enabled: bool,
  temp_dir: Option<String>,
  max_file_bytes: u64,
  max_files: u32,
  live_enabled: bool,
  live_file_path: Option<String>,
  live_max_bytes: u64,
) -> Result<DiagLogWriteResult, String> {
  // Appends run off the window thread: keep them in order and rotation single-file.
  static LOG_WRITE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
  let _guard = LOG_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
  let chunk_bytes = chunk.as_bytes();

  // The two logs are independent: a failure in one must not stop the other.
  let mut live_file_bytes: Option<u64> = None;
  let mut live_file_error: Option<String> = None;
  let mut live_file: Option<String> = None;
  if live_enabled {
    let target = match live_file_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
      Some(raw) => Ok(PathBuf::from(normalize_win_cli_str(raw))),
      None => resolve_diag_temp_dir(None).map(|d| d.join(DEFAULT_LIVE_LOG_NAME)),
    };
    match target {
      Ok(path) => {
        if let Some(parent) = path.parent() {
          let _ = fs::create_dir_all(parent);
        }
        live_file = Some(normalize_win_path_str(&path));
        match append_live_log(&path, chunk_bytes, live_max_bytes.max(102_400)) {
          Ok(len) => live_file_bytes = Some(len),
          Err(e) => live_file_error = Some(format!("Live log write failed: {e}")),
        }
      }
      Err(e) => live_file_error = Some(e),
    }
  }

  let mut temp_error: Option<String> = None;
  let mut temp_status: Option<DiagTempStatus> = None;
  if temp_enabled {
    let result = resolve_diag_temp_dir(temp_dir.as_deref()).and_then(|dir| {
      let keep = max_files.clamp(1, 200) as usize;
      append_temp_logs(&dir, chunk_bytes, max_file_bytes.max(102_400), keep)?;
      Ok(read_diag_temp_status(&dir))
    });
    match result {
      Ok(st) => temp_status = Some(st),
      Err(e) => temp_error = Some(e),
    }
  }

  Ok(DiagLogWriteResult {
    temp_status,
    temp_error,
    live_file,
    live_file_bytes,
    live_file_error,
  })
}

#[cfg(test)]
mod diag_log_tests {
  use super::*;

  fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("stitch-diag-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn live_log_stays_within_limit_and_keeps_newest() {
    let path = scratch("live").join("live.txt");
    let max = 100_000u64;
    append_live_log(&path, b"STITCH DVR session\n", max).unwrap();
    for i in 0..5000 {
      let len = append_live_log(&path, format!("line {i:05} {}\n", "x".repeat(60)).as_bytes(), max).unwrap();
      assert!(len <= max, "log grew to {len}");
    }
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.starts_with("==== STITCH DVR LIVE"));
    assert!(text.trim_end().lines().last().unwrap().starts_with("line 04999"));
    assert!(!text.contains("line 00000"));
    // Whole, consecutive lines after the marker.
    let nums: Vec<u32> = text.lines().skip(1).map(|l| l[5..10].parse().unwrap()).collect();
    assert!(nums.windows(2).all(|w| w[1] == w[0] + 1));
    assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
  }

  #[test]
  fn live_log_shrinks_when_limit_is_lowered() {
    let path = scratch("shrink").join("live.txt");
    fs::write(&path, format!("STITCH DVR\n{}", "old line\n".repeat(100_000))).unwrap();
    let len = append_live_log(&path, b"newest\n", 102_400).unwrap();
    assert!(len <= 102_400);
    assert!(fs::read_to_string(&path).unwrap().ends_with("newest\n"));
  }

  #[test]
  fn live_log_never_deletes_a_foreign_file() {
    let dir = scratch("foreign");
    let path = dir.join("notes.txt");
    fs::write(&path, "my notes\n".repeat(20_000)).unwrap();
    append_live_log(&path, b"log\n", 102_400).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "log\n");
    let kept = fs::read_dir(&dir).unwrap().flatten().find(|e| e.path() != path).unwrap();
    assert_eq!(fs::read_to_string(kept.path()).unwrap(), "my notes\n".repeat(20_000));
  }

  #[test]
  fn temp_logs_rotate() {
    let dir = scratch("temp");
    for _ in 0..40 {
      append_temp_logs(&dir, &[b'a'; 40_000], 102_400, 3).unwrap();
    }
    let files = list_sorted_diag_files(&dir);
    assert_eq!(files.len(), 3);
    assert!(files.iter().all(|f| f.1 <= 102_400));
  }
}

// ============================================================================
// Remix Studio Native Export (Multi-Clip Montage + DJ Crossfaded Soundtrack)
// ============================================================================

static ACTIVE_REMIX_EXPORT_GEN: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemixExportSegment {
  source_path: String,
  is_photo: bool,
  start_offset_sec: f64,
  duration_sec: f64,
  transition: String,
  volume: f64,
  muted: bool,
  ken_burns_direction: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemixExportAudioTrack {
  file_path: String,
  keep_duration_sec: f64,
  crossfade_out_sec: f64,
  volume: f64,
  playback_rate: f64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RemixExportProgressPayload {
  stage: String,
  percent: u8,
  current_step: usize,
  total_steps: usize,
  message: String,
  output_path: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RemixExportResult {
  output_path: String,
  duration_sec: f64,
  clip_count: usize,
  encoder_used: String,
  elapsed_ms: u64,
}

fn emit_remix_progress(
  app: &tauri::AppHandle,
  stage: &str,
  percent: u8,
  current_step: usize,
  total_steps: usize,
  message: String,
  output_path: &str,
) {
  let _ = app.emit(
    "remix-export-progress",
    RemixExportProgressPayload {
      stage: stage.to_string(),
      percent: percent.min(100),
      current_step,
      total_steps,
      message,
      output_path: output_path.to_string(),
    },
  );
}

#[tauri::command]
fn cancel_remix_export_job() -> Result<(), String> {
  ACTIVE_REMIX_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
  Ok(())
}

#[tauri::command]
async fn remix_pick_save_path(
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
      .unwrap_or_else(|| "StitchDVR_Remix.mp4".to_string());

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
         $dlg.Title = 'Save Remix Video'; \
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
        .map_err(|e| format!("Failed to open Remix Save dialog: {e}"))?;
      let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
      if chosen.is_empty() {
        Ok(None)
      } else {
        Ok(Some(normalize_win_cli_str(&chosen)))
      }
    })
    .await
    .map_err(|e| format!("Remix Save dialog worker failed: {e}"))?;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let _ = (default_dir, default_name);
    Ok(None)
  }
}

#[tauri::command(async)]
fn remix_write_temp_audio(filename: String, bytes: Vec<u8>) -> Result<String, String> {
  let clean_name: String = filename
    .chars()
    .map(|c| {
      if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
        c
      } else {
        '_'
      }
    })
    .collect();
  let safe_name = if clean_name.is_empty() {
    "track.mp3".to_string()
  } else {
    clean_name
  };
  let dir = std::env::temp_dir().join("stitchdvr_remix_audio");
  fs::create_dir_all(&dir).map_err(|e| format!("Failed to create remix temp audio dir: {e}"))?;
  let stamp = std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis())
    .unwrap_or(0);
  let target = normalize_win_pathbuf(dir.join(format!("{stamp}_{safe_name}")));
  fs::write(&target, &bytes).map_err(|e| format!("Failed to write temp audio file: {e}"))?;
  Ok(normalize_win_path_str(&target))
}

#[tauri::command]
async fn remix_export_video(
  app: tauri::AppHandle,
  segments: Vec<RemixExportSegment>,
  audio_tracks: Vec<RemixExportAudioTrack>,
  output_path: String,
  music_volume: f64,
  width: Option<u32>,
  height: Option<u32>,
  fps: Option<u32>,
) -> Result<RemixExportResult, String> {
  if segments.is_empty() {
    return Err("No remix clips provided for export.".into());
  }
  let raw_out = normalize_win_cli_str(output_path.trim());
  if raw_out.is_empty() {
    return Err("Output MP4 path is required.".into());
  }

  let out_w = width.unwrap_or(1920).clamp(640, 3840);
  let out_h = height.unwrap_or(1080).clamp(360, 2160);
  let out_fps = fps.unwrap_or(30).clamp(24, 60);
  let master_music_vol = music_volume.clamp(0.0, 1.5);
  let job_gen = ACTIVE_REMIX_EXPORT_GEN.fetch_add(1, Ordering::SeqCst) + 1;
  let app_clone = app.clone();

  tauri::async_runtime::spawn_blocking(move || {
    let started = Instant::now();
    let final_out = normalize_win_pathbuf(PathBuf::from(&raw_out));
    if let Some(parent) = final_out.parent() {
      fs::create_dir_all(parent).map_err(|e| format!("Failed to create output folder: {e}"))?;
    }
    let final_out_str = normalize_win_path_str(&final_out);

    let ffmpeg = find_sidecar_binary(&[
      "ffmpeg-x86_64-pc-windows-msvc.exe",
      "ffmpeg.exe",
      "ffmpeg",
    ])
    .ok_or_else(|| "Could not locate ffmpeg binary.".to_string())?;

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

    let work_dir = normalize_win_pathbuf(
      std::env::temp_dir().join(format!("stitchdvr_remix_work_{job_gen}")),
    );
    let _ = fs::remove_dir_all(&work_dir);
    fs::create_dir_all(&work_dir).map_err(|e| format!("Failed to create remix workspace: {e}"))?;

    let cleanup_work = |dir: &Path| {
      let _ = fs::remove_dir_all(dir);
    };

    let total_steps = segments.len() + 3;
    let mut rendered_seg_paths: Vec<PathBuf> = Vec::with_capacity(segments.len());
    let mut total_dur_sec = 0.0f64;

    for (idx, seg) in segments.iter().enumerate() {
      if job_gen != ACTIVE_REMIX_EXPORT_GEN.load(Ordering::SeqCst) {
        cleanup_work(&work_dir);
        return Err("Remix video export cancelled.".into());
      }

      let src_cli = normalize_win_cli_str(seg.source_path.trim());
      if src_cli.is_empty() || !Path::new(&src_cli).is_file() {
        continue;
      }

      let seg_dur = seg.duration_sec.clamp(0.25, 120.0);
      total_dur_sec += seg_dur;
      let seg_out = work_dir.join(format!("seg_{idx:04}.mp4"));
      let seg_out_str = normalize_win_path_str(&seg_out);

      let pct = ((idx as f64 / segments.len().max(1) as f64) * 74.0).round() as u8 + 2;
      emit_remix_progress(
        &app_clone,
        "clips",
        pct,
        idx + 1,
        total_steps,
        format!("Rendering clip {}/{} ({:.1}s)...", idx + 1, segments.len(), seg_dur),
        &final_out_str,
      );

      let mut vfilter = if seg.is_photo {
        let frames = ((seg_dur * out_fps as f64).round().max(10.0)) as u32;
        let zoom_expr = match seg.ken_burns_direction.as_str() {
          "out" => format!("z='max(1.0,1.12-0.12*(on/{frames}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"),
          "pan_left" => format!("z='1.08':x='max(0,(iw-iw/zoom)*(1-on/{frames}))':y='ih/2-(ih/zoom/2)'"),
          "pan_right" => format!("z='1.08':x='min(iw-iw/zoom,(iw-iw/zoom)*(on/{frames}))':y='ih/2-(ih/zoom/2)'"),
          _ => format!("z='min(1.12,1.0+0.12*(on/{frames}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"),
        };
        format!(
          "scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,zoompan={zoom_expr}:d={frames}:s={out_w}x{out_h}:fps={out_fps},format=yuv420p"
        )
      } else {
        format!(
          "scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps={out_fps},format=yuv420p"
        )
      };

      // Entry visual transition baked cleanly into clip start so concat stays fast & rock solid
      let tr_dur = (seg_dur * 0.35).clamp(0.12, 0.38);
      if idx > 0 {
        match seg.transition.as_str() {
          "flash_white" => {
            vfilter.push_str(&format!(",fade=t=in:st=0:d={tr_dur:.2}:color=white"));
          }
          "dip_black" | "crossfade" | "blur_dissolve" => {
            vfilter.push_str(&format!(",fade=t=in:st=0:d={tr_dur:.2}:color=black"));
          }
          "slide_left" | "slide_right" | "zoom_punch" | "wipe_up" => {
            vfilter.push_str(&format!(",fade=t=in:st=0:d={:.2}:color=black", (tr_dur * 0.65).max(0.1)));
          }
          _ => {}
        }
      }

      let use_audio = !seg.is_photo && !seg.muted && seg.volume > 0.01;
      let clip_vol = seg.volume.clamp(0.0, 1.5);
      let start_ss = seg.start_offset_sec.max(0.0);

      let build_and_run_seg = |force_silent: bool| -> Result<(), String> {
        let mut args: Vec<String> = vec![
          "-y".into(),
          "-hide_banner".into(),
          "-loglevel".into(),
          "error".into(),
        ];

        if seg.is_photo {
          args.extend([
            "-loop".into(),
            "1".into(),
            "-t".into(),
            format!("{seg_dur:.3}"),
            "-i".into(),
            src_cli.clone(),
            "-f".into(),
            "lavfi".into(),
            "-t".into(),
            format!("{seg_dur:.3}"),
            "-i".into(),
            "anullsrc=channel_layout=stereo:sample_rate=48000".into(),
            "-vf".into(),
            vfilter.clone(),
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            "1:a:0".into(),
          ]);
        } else if force_silent || !use_audio {
          args.extend([
            "-ss".into(),
            format!("{start_ss:.3}"),
            "-t".into(),
            format!("{seg_dur:.3}"),
            "-i".into(),
            src_cli.clone(),
            "-f".into(),
            "lavfi".into(),
            "-t".into(),
            format!("{seg_dur:.3}"),
            "-i".into(),
            "anullsrc=channel_layout=stereo:sample_rate=48000".into(),
            "-vf".into(),
            vfilter.clone(),
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            "1:a:0".into(),
          ]);
        } else {
          args.extend([
            "-ss".into(),
            format!("{start_ss:.3}"),
            "-t".into(),
            format!("{seg_dur:.3}"),
            "-i".into(),
            src_cli.clone(),
            "-vf".into(),
            vfilter.clone(),
            "-af".into(),
            format!("aresample=48000,aformat=channel_layouts=stereo,volume={clip_vol:.3}"),
            "-map".into(),
            "0:v:0".into(),
            "-map".into(),
            "0:a:0".into(),
          ]);
        }

        let seg_enc = if preferred_enc == "libx264" { "libx264" } else { preferred_enc };
        args.extend([
          "-c:v".into(),
          seg_enc.into(),
          "-pix_fmt".into(),
          "yuv420p".into(),
        ]);
        if seg_enc == "h264_nvenc" {
          args.extend(["-preset".into(), "p4".into(), "-cq".into(), "18".into()]);
        } else if seg_enc == "h264_amf" {
          args.extend(["-quality".into(), "balanced".into()]);
        } else if seg_enc == "h264_qsv" {
          args.extend(["-preset".into(), "fast".into()]);
        } else {
          args.extend(["-preset".into(), "veryfast".into(), "-crf".into(), "18".into()]);
        }
        args.extend([
          "-c:a".into(),
          "aac".into(),
          "-b:a".into(),
          "192k".into(),
          "-ar".into(),
          "48000".into(),
          "-ac".into(),
          "2".into(),
          "-shortest".into(),
          seg_out_str.clone(),
        ]);

        let mut cmd = Command::new(&ffmpeg);
        cmd.args(&args).stdout(Stdio::null()).stderr(Stdio::piped());
        apply_no_window_flags(&mut cmd);
        let out = cmd.output().map_err(|e| format!("Failed spawning ffmpeg for clip: {e}"))?;
        if !out.status.success() {
          return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(())
      };

      // If source video has no audio track, automatically fall back to silent anullsrc audio stream
      if let Err(first_err) = build_and_run_seg(false) {
        if use_audio {
          if let Err(second_err) = build_and_run_seg(true) {
            cleanup_work(&work_dir);
            return Err(format!("Clip {} render failed: {}", idx + 1, second_err));
          }
        } else {
          cleanup_work(&work_dir);
          return Err(format!("Clip {} render failed: {}", idx + 1, first_err));
        }
      }

      if seg_out.is_file() {
        rendered_seg_paths.push(seg_out);
      }
    }

    if rendered_seg_paths.is_empty() {
      cleanup_work(&work_dir);
      return Err("No valid media files could be rendered for this remix.".into());
    }

    // 2. Concatenate all standardized clip segments using concat demuxer
    emit_remix_progress(
      &app_clone,
      "concat",
      80,
      segments.len() + 1,
      total_steps,
      "Stitching chronological timeline...".into(),
      &final_out_str,
    );

    let concat_list_path = work_dir.join("concat_list.txt");
    let mut concat_txt = String::new();
    for p in &rendered_seg_paths {
      let s = normalize_win_path_str(p).replace('\\', "/").replace('\'', "'\\''");
      concat_txt.push_str(&format!("file '{s}'\n"));
    }
    fs::write(&concat_list_path, concat_txt)
      .map_err(|e| format!("Failed writing concat manifest: {e}"))?;

    let video_only_mp4 = work_dir.join("stitched_video.mp4");
    let mut concat_cmd = Command::new(&ffmpeg);
    concat_cmd.args([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      &normalize_win_path_str(&concat_list_path),
      "-c",
      "copy",
      &normalize_win_path_str(&video_only_mp4),
    ]);
    concat_cmd.stdout(Stdio::null()).stderr(Stdio::piped());
    apply_no_window_flags(&mut concat_cmd);
    let concat_res = concat_cmd
      .output()
      .map_err(|e| format!("Concat ffmpeg failed: {e}"))?;
    if !concat_res.status.success() {
      let err_txt = String::from_utf8_lossy(&concat_res.stderr).to_string();
      cleanup_work(&work_dir);
      return Err(format!("Failed concatenating remix clips: {err_txt}"));
    }

    // 3. Build DJ Crossfaded Music Track (if tracks exist) & mux final MP4
    let part_out = normalize_win_pathbuf(final_out.with_extension("stitch_part.mp4"));
    let _ = fs::remove_file(&part_out);

    let valid_tracks: Vec<&RemixExportAudioTrack> = audio_tracks
      .iter()
      .filter(|t| {
        let p = normalize_win_cli_str(t.file_path.trim());
        !p.is_empty() && Path::new(&p).is_file() && t.keep_duration_sec > 0.2
      })
      .collect();

    if valid_tracks.is_empty() || master_music_vol <= 0.005 {
      emit_remix_progress(
        &app_clone,
        "mux",
        92,
        segments.len() + 2,
        total_steps,
        "Finalizing MP4 video...".into(),
        &final_out_str,
      );
      if let Err(e) = fs::rename(&video_only_mp4, &final_out) {
        fs::copy(&video_only_mp4, &final_out)
          .map_err(|e2| format!("Failed saving final MP4 ({e} / {e2})"))?;
      }
    } else {
      emit_remix_progress(
        &app_clone,
        "music",
        88,
        segments.len() + 2,
        total_steps,
        format!("Mixing {} DJ music track(s)...", valid_tracks.len()),
        &final_out_str,
      );

      let mut music_args: Vec<String> = vec![
        "-y".into(),
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-i".into(),
        normalize_win_path_str(&video_only_mp4),
      ];

      for tr in &valid_tracks {
        music_args.extend(["-i".into(), normalize_win_cli_str(tr.file_path.trim())]);
      }

      let mut filter_parts: Vec<String> = Vec::new();
      for (i, tr) in valid_tracks.iter().enumerate() {
        let in_idx = i + 1;
        let keep = tr.keep_duration_sec.max(0.5);
        let rate = tr.playback_rate.clamp(0.92, 1.08);
        let t_vol = (tr.volume.clamp(0.0, 1.5) * master_music_vol).clamp(0.0, 2.0);
        // Trim from start (0 -> keep), normalize sample rate & stereo, gently match beat rate
        let mut chain = format!(
          "[{in_idx}:a]atrim=start=0:duration={:.3},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo",
          keep * rate
        );
        if (rate - 1.0).abs() > 0.002 {
          chain.push_str(&format!(",atempo={rate:.4}"));
        }
        if i == valid_tracks.len() - 1 {
          let fade_out_st = (keep - 1.8).max(0.0);
          if keep > 2.2 {
            chain.push_str(&format!(",afade=t=out:st={fade_out_st:.3}:d=1.8"));
          }
        }
        chain.push_str(&format!(",volume={t_vol:.3}[m{i}]"));
        filter_parts.push(chain);
      }

      let music_out_label = if valid_tracks.len() == 1 {
        "[m0]".to_string()
      } else {
        let mut cur_label = "[m0]".to_string();
        for i in 1..valid_tracks.len() {
          let cf = valid_tracks[i - 1].crossfade_out_sec.clamp(0.1, 6.0);
          let next_out = format!("[mxf{i}]");
          filter_parts.push(format!(
            "{cur_label}[m{i}]acrossfade=d={cf:.2}:c1=tri:c2=tri{next_out}"
          ));
          cur_label = next_out;
        }
        cur_label
      };

      filter_parts.push(format!(
        "[0:a]{music_out_label}amix=inputs=2:duration=first:dropout_transition=1:normalize=0[aout]"
      ));

      music_args.extend([
        "-filter_complex".into(),
        filter_parts.join(";"),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "[aout]".into(),
        "-c:v".into(),
        "copy".into(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "256k".into(),
        "-movflags".into(),
        "+faststart".into(),
        "-shortest".into(),
        normalize_win_path_str(&part_out),
      ]);

      let mut mux_cmd = Command::new(&ffmpeg);
      mux_cmd
        .args(&music_args)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
      apply_no_window_flags(&mut mux_cmd);
      let mux_out = mux_cmd
        .output()
        .map_err(|e| format!("Failed muxing remix soundtrack: {e}"))?;
      if !mux_out.status.success() {
        let err_txt = String::from_utf8_lossy(&mux_out.stderr).to_string();
        let _ = fs::remove_file(&part_out);
        cleanup_work(&work_dir);
        return Err(format!("Remix DJ audio mix failed: {err_txt}"));
      }

      if let Err(rename_err) = fs::rename(&part_out, &final_out) {
        if let Err(copy_err) = fs::copy(&part_out, &final_out) {
          let _ = fs::remove_file(&part_out);
          cleanup_work(&work_dir);
          return Err(format!("Failed writing final Remix MP4 ({rename_err} / {copy_err})"));
        }
        let _ = fs::remove_file(&part_out);
      }
    }

    cleanup_work(&work_dir);
    emit_remix_progress(
      &app_clone,
      "done",
      100,
      total_steps,
      total_steps,
      "Remix MP4 exported cleanly.".into(),
      &final_out_str,
    );

    Ok(RemixExportResult {
      output_path: final_out_str,
      duration_sec: total_dur_sec,
      clip_count: rendered_seg_paths.len(),
      encoder_used: preferred_enc.to_string(),
      elapsed_ms: started.elapsed().as_millis() as u64,
    })
  })
  .await
  .map_err(|e| format!("Remix export worker failed: {e}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopDiskBucketDto {
  id: String,
  label: String,
  path: String,
  bytes: u64,
  file_count: u64,
  clearable: bool,
  is_subdir_of_app_cache: bool,
  disk_free_bytes: Option<u64>,
  disk_total_bytes: Option<u64>,
  notes: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopStorageOverviewDto {
  buckets: Vec<DesktopDiskBucketDto>,
  total_internal_bytes: u64,
  app_cache_free_bytes: Option<u64>,
  app_cache_total_bytes: Option<u64>,
  rife_free_bytes: Option<u64>,
  rife_total_bytes: Option<u64>,
  temp_root_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClearDiskBucketResult {
  deleted_files: u64,
  freed_bytes: u64,
}

fn dir_stats_recursive_capped(path: &Path, max_depth: u32) -> (u64, u64) {
  fn walk(dir: &Path, depth: u32, max_depth: u32, bytes: &mut u64, files: &mut u64) {
    if depth > max_depth || !dir.exists() {
      return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
      return;
    };
    for entry in entries.flatten() {
      let p = entry.path();
      let Ok(meta) = entry.metadata() else {
        continue;
      };
      if meta.is_file() {
        *bytes = bytes.saturating_add(meta.len());
        *files = files.saturating_add(1);
      } else if meta.is_dir() && depth < max_depth {
        walk(&p, depth + 1, max_depth, bytes, files);
      }
    }
  }
  let mut bytes = 0u64;
  let mut files = 0u64;
  walk(path, 0, max_depth, &mut bytes, &mut files);
  (bytes, files)
}

fn count_updater_temp_files(temp_root: &Path) -> (u64, u64) {
  let mut bytes = 0u64;
  let mut files = 0u64;
  let Ok(entries) = fs::read_dir(temp_root) else {
    return (0, 0);
  };
  for entry in entries.flatten() {
    let name = entry.file_name().to_string_lossy().to_lowercase();
    let matches_stitch_installer = (name.contains("stitchdvr") || name.contains("stitch-dvr"))
      && (name.ends_with(".exe")
        || name.ends_with(".msi")
        || name.ends_with(".dmg")
        || name.ends_with(".appimage")
        || name.ends_with(".download")
        || name.contains("updater")
        || name.contains("setup")
        || name.contains("update"));
    if !matches_stitch_installer {
      continue;
    }
    if let Ok(meta) = entry.metadata() {
      if meta.is_file() {
        bytes = bytes.saturating_add(meta.len());
        files = files.saturating_add(1);
      } else if meta.is_dir() {
        let (b, f) = dir_stats_recursive_capped(&entry.path(), 3);
        bytes = bytes.saturating_add(b);
        files = files.saturating_add(f);
      }
    }
  }
  (bytes, files)
}

fn delete_dir_contents_safe(dir: &Path) -> (u64, u64) {
  let mut deleted = 0u64;
  let mut freed = 0u64;
  if !dir.exists() {
    return (0, 0);
  }
  let Ok(entries) = fs::read_dir(dir) else {
    return (0, 0);
  };
  for entry in entries.flatten() {
    let p = entry.path();
    let (b, f) = if p.is_dir() {
      dir_stats_recursive_capped(&p, 6)
    } else {
      (entry.metadata().map(|m| m.len()).unwrap_or(0), 1)
    };
    let ok = if p.is_dir() {
      fs::remove_dir_all(&p).is_ok()
    } else {
      fs::remove_file(&p).is_ok()
    };
    if ok {
      deleted = deleted.saturating_add(f.max(1));
      freed = freed.saturating_add(b);
    }
  }
  (deleted, freed)
}

#[tauri::command]
async fn get_app_storage_overview(
  app: tauri::AppHandle,
) -> Result<DesktopStorageOverviewDto, String> {
  let app_clone = app.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let mut buckets: Vec<DesktopDiskBucketDto> = Vec::new();
    let mut total_internal_bytes: u64 = 0;

    let temp_root = std::env::temp_dir();
    let temp_root_str = normalize_win_path_str(&temp_root);

    // 1. App install folder (executable parent)
    if let Ok(exe) = std::env::current_exe() {
      if let Some(install_dir) = exe.parent() {
        let (bytes, file_count) = dir_stats_recursive_capped(install_dir, 3);
        let (df, dt) = get_disk_space_for_path(install_dir);
        total_internal_bytes = total_internal_bytes.saturating_add(bytes);
        buckets.push(DesktopDiskBucketDto {
          id: "app_install".into(),
          label: "StitchDVR Program Files".into(),
          path: normalize_win_path_str(install_dir),
          bytes,
          file_count,
          clearable: false,
          is_subdir_of_app_cache: false,
          disk_free_bytes: df,
          disk_total_bytes: dt,
          notes: Some("Application executable and bundled runtime libraries (read-only).".into()),
        });
      }
    }

    // 2. App Data folder
    let app_data_dir = app_clone
      .path()
      .app_data_dir()
      .unwrap_or_else(|_| temp_root.join("stitchdvr_data"));
    let (ad_bytes, ad_files) = dir_stats_recursive_capped(&app_data_dir, 4);
    let (ad_free, ad_total) = get_disk_space_for_path(&app_data_dir);
    total_internal_bytes = total_internal_bytes.saturating_add(ad_bytes);
    buckets.push(DesktopDiskBucketDto {
      id: "app_data".into(),
      label: "App Data & WebView Profile".into(),
      path: normalize_win_path_str(&app_data_dir),
      bytes: ad_bytes,
      file_count: ad_files,
      clearable: false,
      is_subdir_of_app_cache: false,
      disk_free_bytes: ad_free,
      disk_total_bytes: ad_total,
      notes: Some("Persistent desktop profile, WebView2 IndexedDB storage, and app configuration.".into()),
    });

    // 3. App Cache root
    let app_cache_dir = app_clone
      .path()
      .app_cache_dir()
      .unwrap_or_else(|_| temp_root.join("stitchdvr_cache"));
    let (ac_bytes, ac_files) = dir_stats_recursive_capped(&app_cache_dir, 4);
    let (ac_free, ac_total) = get_disk_space_for_path(&app_cache_dir);
    let steam_dir = app_cache_dir.join("steam_dash");
    let (st_bytes, st_files) = count_dir_bytes_and_files(&steam_dir);
    // Avoid double-counting steam_dash inside app_cache
    let app_cache_net = ac_bytes.saturating_sub(st_bytes);
    total_internal_bytes = total_internal_bytes.saturating_add(app_cache_net).saturating_add(st_bytes);

    buckets.push(DesktopDiskBucketDto {
      id: "app_cache".into(),
      label: "App Cache Root".into(),
      path: normalize_win_path_str(&app_cache_dir),
      bytes: app_cache_net,
      file_count: ac_files.saturating_sub(st_files),
      clearable: false,
      is_subdir_of_app_cache: false,
      disk_free_bytes: ac_free,
      disk_total_bytes: ac_total,
      notes: Some("OS-managed desktop cache folder (excludes Steam Remux shown separately).".into()),
    });

    // 4. Steam Recordings Remux Cache
    buckets.push(DesktopDiskBucketDto {
      id: "steam_remux".into(),
      label: "Steam Recordings Remux Cache".into(),
      path: normalize_win_path_str(&steam_dir),
      bytes: st_bytes,
      file_count: st_files,
      clearable: true,
      is_subdir_of_app_cache: true,
      disk_free_bytes: ac_free,
      disk_total_bytes: ac_total,
      notes: Some("Temporary FFmpeg MP4 remuxes of Steam .m4s/.mpd recordings. Original recordings are untouched.".into()),
    });

    // 5. RIFE / LiquidFlow Temp Cache & Rendered RIFE Videos
    let (rife_cache_dir, _, _) = resolve_rife_cache_dir(&app_clone)?;
    let (rife_bytes, rife_files) = count_dir_bytes_and_files(&rife_cache_dir);
    let (rife_free, rife_total) = get_disk_space_for_path(&rife_cache_dir);
    total_internal_bytes = total_internal_bytes.saturating_add(rife_bytes);
    buckets.push(DesktopDiskBucketDto {
      id: "rife_temp".into(),
      label: "RIFE / LiquidFlow Temp Workspace".into(),
      path: normalize_win_path_str(&rife_cache_dir),
      bytes: rife_bytes,
      file_count: rife_files,
      clearable: true,
      is_subdir_of_app_cache: false,
      disk_free_bytes: rife_free,
      disk_total_bytes: rife_total,
      notes: Some("Temporary extracted PNG frames and active interpolation workspace. Preserves any running export.".into()),
    });

    if let Ok(rife_vids_dir) = resolve_rife_videos_dir(&app_clone) {
      let (rv_bytes, rv_files) = count_dir_bytes_and_files(&rife_vids_dir);
      total_internal_bytes = total_internal_bytes.saturating_add(rv_bytes);
      buckets.push(DesktopDiskBucketDto {
        id: "rife_videos".into(),
        label: "Rendered RIFE Videos".into(),
        path: normalize_win_path_str(&rife_vids_dir),
        bytes: rv_bytes,
        file_count: rv_files,
        clearable: false,
        is_subdir_of_app_cache: false,
        disk_free_bytes: rife_free,
        disk_total_bytes: rife_total,
        notes: Some("Finished high-FPS RIFE video outputs saved locally. Manage individually inside the RIFE panel.".into()),
      });
    }

    // 6. YouTube Durable Cache + Legacy Temp
    let yt_cache_dir = youtube::youtube_cache_dir();
    let yt_legacy_dir = temp_root.join("stitchdvr-youtube-cache");
    let (yt_b1, yt_f1) = dir_stats_recursive_capped(&yt_cache_dir, 3);
    let (yt_b2, yt_f2) = if yt_legacy_dir != yt_cache_dir {
      dir_stats_recursive_capped(&yt_legacy_dir, 3)
    } else {
      (0, 0)
    };
    let (yt_free, yt_total) = get_disk_space_for_path(&yt_cache_dir);
    total_internal_bytes = total_internal_bytes.saturating_add(yt_b1).saturating_add(yt_b2);
    buckets.push(DesktopDiskBucketDto {
      id: "youtube_cache".into(),
      label: "YouTube Offline Video Cache".into(),
      path: normalize_win_path_str(&yt_cache_dir),
      bytes: yt_b1.saturating_add(yt_b2),
      file_count: yt_f1.saturating_add(yt_f2),
      clearable: true,
      is_subdir_of_app_cache: false,
      disk_free_bytes: yt_free,
      disk_total_bytes: yt_total,
      notes: Some("Locally cached YouTube MP4 downloads & metadata (includes legacy temp folder).".into()),
    });

    // 7. Downloaded helper binaries (yt-dlp, ffmpeg, etc.)
    let yt_bin_dir = youtube::youtube_bin_dir();
    let (bin_bytes, bin_files) = dir_stats_recursive_capped(&yt_bin_dir, 2);
    total_internal_bytes = total_internal_bytes.saturating_add(bin_bytes);
    buckets.push(DesktopDiskBucketDto {
      id: "youtube_bin".into(),
      label: "Downloaded Helper Binaries".into(),
      path: normalize_win_path_str(&yt_bin_dir),
      bytes: bin_bytes,
      file_count: bin_files,
      clearable: false,
      is_subdir_of_app_cache: false,
      disk_free_bytes: get_disk_space_for_path(&yt_bin_dir).0,
      disk_total_bytes: get_disk_space_for_path(&yt_bin_dir).1,
      notes: Some("Downloaded yt-dlp / helper executables used for YouTube streaming & caching.".into()),
    });

    // 8. Subtitle Cache
    let sub_dir = temp_root.join("stitchdvr-subtitle-cache");
    let (sub_bytes, sub_files) = count_dir_bytes_and_files(&sub_dir);
    total_internal_bytes = total_internal_bytes.saturating_add(sub_bytes);
    buckets.push(DesktopDiskBucketDto {
      id: "subtitle_cache".into(),
      label: "Extracted Subtitle Cache".into(),
      path: normalize_win_path_str(&sub_dir),
      bytes: sub_bytes,
      file_count: sub_files,
      clearable: true,
      is_subdir_of_app_cache: false,
      disk_free_bytes: get_disk_space_for_path(&sub_dir).0,
      disk_total_bytes: get_disk_space_for_path(&sub_dir).1,
      notes: Some("Cached WebVTT captions extracted from embedded video tracks.".into()),
    });

    // 9. Downloaded Installer / Updater Temp Staging
    let (upd_bytes, upd_files) = count_updater_temp_files(&temp_root);
    total_internal_bytes = total_internal_bytes.saturating_add(upd_bytes);
    buckets.push(DesktopDiskBucketDto {
      id: "updater_temp".into(),
      label: "Downloaded Installers & Temp Files".into(),
      path: temp_root_str.clone(),
      bytes: upd_bytes,
      file_count: upd_files,
      clearable: true,
      is_subdir_of_app_cache: false,
      disk_free_bytes: get_disk_space_for_path(&temp_root).0,
      disk_total_bytes: get_disk_space_for_path(&temp_root).1,
      notes: Some("Leftover StitchDVR updater installers (.exe/.msi/.download) staged in system Temp.".into()),
    });

    // 10. Diagnostics Rolling Temp Logs
    if let Ok(diag_dir) = resolve_diag_temp_dir(None) {
      let (dg_bytes, dg_files) = count_dir_bytes_and_files(&diag_dir);
      total_internal_bytes = total_internal_bytes.saturating_add(dg_bytes);
      buckets.push(DesktopDiskBucketDto {
        id: "diag_temp".into(),
        label: "Diagnostics Rolling Log Temp".into(),
        path: normalize_win_path_str(&diag_dir),
        bytes: dg_bytes,
        file_count: dg_files,
        clearable: true,
        is_subdir_of_app_cache: false,
        disk_free_bytes: get_disk_space_for_path(&diag_dir).0,
        disk_total_bytes: get_disk_space_for_path(&diag_dir).1,
        notes: Some("Rolling live diagnostic log files captured for troubleshooting.".into()),
      });
    }

    Ok(DesktopStorageOverviewDto {
      buckets,
      total_internal_bytes,
      app_cache_free_bytes: ac_free,
      app_cache_total_bytes: ac_total,
      rife_free_bytes: rife_free,
      rife_total_bytes: rife_total,
      temp_root_path: temp_root_str,
    })
  })
  .await
  .map_err(|e| format!("Storage overview probe failed: {e}"))?
}

#[tauri::command]
async fn clear_app_disk_bucket(
  app: tauri::AppHandle,
  bucket: String,
) -> Result<ClearDiskBucketResult, String> {
  let app_clone = app.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let temp_root = std::env::temp_dir();
    match bucket.as_str() {
      "rife_temp" => {
        let (cache_root, _, default_dir) = resolve_rife_cache_dir(&app_clone)?;
        let (mut deleted_files, mut freed_bytes, _) = cleanup_rife_cache_dir(&cache_root, true);
        if !normalize_win_path_str(&cache_root).eq_ignore_ascii_case(&normalize_win_path_str(&default_dir)) {
          let (d2, f2, _) = cleanup_rife_cache_dir(&default_dir, true);
          deleted_files = deleted_files.saturating_add(d2);
          freed_bytes = freed_bytes.saturating_add(f2);
        }
        Ok(ClearDiskBucketResult { deleted_files, freed_bytes })
      }
      "steam_remux" => {
        let app_cache_dir = app_clone
          .path()
          .app_cache_dir()
          .unwrap_or_else(|_| temp_root.join("stitchdvr_cache"));
        let (deleted_files, freed_bytes) = delete_dir_contents_safe(&app_cache_dir.join("steam_dash"));
        Ok(ClearDiskBucketResult { deleted_files, freed_bytes })
      }
      "youtube_cache" => {
        let (d1, f1) = delete_dir_contents_safe(&youtube::youtube_cache_dir());
        let (d2, f2) = delete_dir_contents_safe(&temp_root.join("stitchdvr-youtube-cache"));
        Ok(ClearDiskBucketResult {
          deleted_files: d1.saturating_add(d2),
          freed_bytes: f1.saturating_add(f2),
        })
      }
      "subtitle_cache" => {
        let (deleted_files, freed_bytes) = delete_dir_contents_safe(&temp_root.join("stitchdvr-subtitle-cache"));
        Ok(ClearDiskBucketResult { deleted_files, freed_bytes })
      }
      "diag_temp" => {
        let dir = resolve_diag_temp_dir(None)?;
        let (deleted_files, freed_bytes) = delete_dir_contents_safe(&dir);
        Ok(ClearDiskBucketResult { deleted_files, freed_bytes })
      }
      "updater_temp" => {
        let mut deleted_files = 0u64;
        let mut freed_bytes = 0u64;
        if let Ok(entries) = fs::read_dir(&temp_root) {
          for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            let matches_stitch_installer = (name.contains("stitchdvr") || name.contains("stitch-dvr"))
              && (name.ends_with(".exe")
                || name.ends_with(".msi")
                || name.ends_with(".dmg")
                || name.ends_with(".appimage")
                || name.ends_with(".download")
                || name.contains("updater")
                || name.contains("setup")
                || name.contains("update"));
            if !matches_stitch_installer {
              continue;
            }
            let p = entry.path();
            let (b, f) = if p.is_dir() {
              dir_stats_recursive_capped(&p, 3)
            } else {
              (entry.metadata().map(|m| m.len()).unwrap_or(0), 1)
            };
            let ok = if p.is_dir() {
              fs::remove_dir_all(&p).is_ok()
            } else {
              fs::remove_file(&p).is_ok()
            };
            if ok {
              deleted_files = deleted_files.saturating_add(f.max(1));
              freed_bytes = freed_bytes.saturating_add(b);
            }
          }
        }
        Ok(ClearDiskBucketResult { deleted_files, freed_bytes })
      }
      _ => Err(format!("Unsupported or read-only storage bucket: {bucket}")),
    }
  })
  .await
  .map_err(|e| format!("Disk bucket cleanup failed: {e}"))?
}

fn persisted_user_state_dir() -> Option<PathBuf> {
  #[cfg(target_os = "windows")]
  {
    let base = std::env::var_os("LOCALAPPDATA")?;
    return Some(PathBuf::from(base).join("com.ds867.stitchdvr"));
  }
  #[cfg(not(target_os = "windows"))]
  {
    let base = std::env::var_os("XDG_CONFIG_HOME")
      .map(PathBuf::from)
      .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("com.ds867.stitchdvr"))
  }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PersistedUserStateInfo {
  path: String,
  backup_path: String,
  primary_profile_dir: String,
  exists: bool,
  size_bytes: u64,
  is_isolated_session: bool,
}

#[tauri::command]
fn is_isolated_webview_session() -> bool {
  win_instance_isolation::is_isolated()
}

#[tauri::command(async)]
fn get_persisted_user_state_info() -> Result<PersistedUserStateInfo, String> {
  let root = persisted_user_state_dir().ok_or_else(|| "Could not resolve app data directory.".to_string())?;
  let state_path = root.join("user_state.json");
  let backup_path = root.join("user_state.bak.json");
  let profile_dir = root.join("EBWebView");
  let meta = fs::metadata(&state_path).ok();
  Ok(PersistedUserStateInfo {
    path: normalize_win_path_str(&state_path),
    backup_path: normalize_win_path_str(&backup_path),
    primary_profile_dir: normalize_win_path_str(&profile_dir),
    exists: meta.as_ref().map(|m| m.is_file()).unwrap_or(false),
    size_bytes: meta.map(|m| m.len()).unwrap_or(0),
    is_isolated_session: win_instance_isolation::is_isolated(),
  })
}

#[tauri::command]
async fn load_persisted_user_state(app: tauri::AppHandle) -> Result<Option<String>, String> {
  window_watchdog::run_off_window_thread(app, "load_persisted_user_state", read_persisted_user_state).await?
}

fn read_persisted_user_state() -> Result<Option<String>, String> {
  let Some(root) = persisted_user_state_dir() else {
    return Ok(None);
  };
  let primary = root.join("user_state.json");
  let backup = root.join("user_state.bak.json");

  for candidate in [primary, backup] {
    if !candidate.is_file() {
      continue;
    }
    if let Ok(raw) = fs::read_to_string(&candidate) {
      let trimmed = raw.trim();
      if !trimmed.is_empty() && serde_json::from_str::<serde_json::Value>(trimmed).is_ok() {
        return Ok(Some(trimmed.to_string()));
      }
    }
  }
  Ok(None)
}

// Runs every 15 s during playback. On the window thread a slow disk here stalled every video load.
#[tauri::command]
async fn save_persisted_user_state(app: tauri::AppHandle, json: String) -> Result<(), String> {
  window_watchdog::run_off_window_thread(app, "save_persisted_user_state", move || {
    write_persisted_user_state(&json)
  })
  .await?
}

fn write_persisted_user_state(json: &str) -> Result<(), String> {
  // Saves share one temp file name, so only one may run at a time.
  static SAVE_LOCK: Mutex<()> = Mutex::new(());
  let _guard = SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
  let trimmed = json.trim();
  if trimmed.is_empty() {
    return Err("Refusing to write empty user state.".to_string());
  }
  let parsed: serde_json::Value = serde_json::from_str(trimmed)
    .map_err(|e| format!("Invalid user state JSON: {e}"))?;
  if !parsed.is_object() {
    return Err("User state payload must be a JSON object.".to_string());
  }

  let root = persisted_user_state_dir().ok_or_else(|| "Could not resolve app data directory.".to_string())?;
  fs::create_dir_all(&root).map_err(|e| format!("Failed to create config directory: {e}"))?;

  let primary = root.join("user_state.json");
  let backup = root.join("user_state.bak.json");
  let tmp = root.join(format!("user_state.{}.tmp", std::process::id()));

  fs::write(&tmp, trimmed.as_bytes())
    .map_err(|e| format!("Failed to write temp user state file: {e}"))?;

  if primary.is_file() {
    if let Ok(existing_raw) = fs::read_to_string(&primary) {
      if serde_json::from_str::<serde_json::Value>(existing_raw.trim()).is_ok() {
        let _ = fs::copy(&primary, &backup);
      }
    }
  }

  #[cfg(target_os = "windows")]
  {
    if primary.exists() {
      let _ = fs::remove_file(&primary);
    }
  }
  fs::rename(&tmp, &primary).map_err(|e| {
    let _ = fs::remove_file(&tmp);
    format!("Failed to commit user state file: {e}")
  })?;
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  win_instance_isolation::prepare_on_launch();
  apply_windows_webview2_gpu_flags();
  tauri::Builder::default()
    .plugin(tauri_plugin_process::init())
    .plugin(tauri_plugin_shell::init())
    .invoke_handler(tauri::generate_handler![
      list_system_drives,
      list_directory_entries,
      scan_native_paths,
      read_native_file_slice,
      first_existing_paths,
      set_desktop_gpu_mode,
      set_webview2_compositor_preset,
      get_desktop_gpu_capabilities,
      get_system_resource_usage,
      set_playback_power_priority,
      get_playback_power_priority_status,
      get_os_power_throttling_probe,
      set_pin_lock_kiosk_guard,
      interpolate_clip_fps,
      cancel_liquidflow_job,
      verify_rife_video_files,
      delete_rife_video_file,
      run_liquidflow_self_test,
      clear_interpolated_cache,
      get_liquidflow_cache_stats,
      set_liquidflow_cache_dir,
      pick_liquidflow_cache_folder,
      get_app_storage_overview,
      clear_app_disk_bucket,
      export_rife_video,
      cancel_rife_export_job,
      pick_rife_save_path,
      pick_rife_source_video,
      pick_rife_output_folder,
      probe_video_file_info,
      reveal_in_file_explorer,
      open_in_explorer,
      get_drive_properties,
      scan_path_media_summary,
      get_media_file_details,
      rename_filesystem_entry,
      delete_filesystem_entry,
      check_paths_exist,
      open_media_window,
      discover_local_subtitles,
      probe_media_tracks,
      extract_single_embedded_subtitle,
      extract_embedded_audio_track,
      probe_and_extract_embedded_subtitles,
      set_caption_priority_boost,
      generate_whisper_subtitles,
      open_detached_captions_window,
      set_detached_captions_always_on_top,
      youtube::yt_check_status,
      youtube::yt_ensure_ready,
      youtube::yt_update_binary,
      youtube::yt_install_binary,
      youtube::yt_search,
      youtube::yt_fetch_playlist_or_channel,
      youtube::yt_resolve_stream,
      youtube::yt_fetch_subtitles_vtt,
      youtube::yt_cache_video_locally,
      youtube::yt_delete_cached_video,
      youtube::yt_delete_cached_videos,
      youtube::yt_check_cached_videos,
      youtube::yt_get_diagnostics_snapshot,
      steam_dash::inspect_steam_dash_folder,
      steam_dash::remux_steam_dash_segment,
      steam_dash::extract_steam_dash_thumbnail,
      steam_dash::get_steam_dash_cache_stats,
      steam_dash::clear_steam_dash_cache,
      steam_dash::set_steam_dash_cache_limit_gb,
      diag_get_default_temp_dir,
      diag_pick_folder,
      diag_pick_log_file,
      diag_get_temp_status,
      diag_open_temp_folder,
      diag_clear_temp_folder,
      diag_append_rolling_log,
      remix_pick_save_path,
      remix_write_temp_audio,
      remix_export_video,
      cancel_remix_export_job,
      casting::cast_get_capabilities,
      casting::cast_discover_devices,
      casting::cast_add_custom_device,
      casting::cast_start_stream,
      casting::cast_stop_stream,
      casting::cast_send_media,
      casting::cast_control,
      casting::cast_open_miracast,
      casting::cast_list_monitors,
      casting::cast_open_tv_window,
      casting::cast_open_in_browser,
      casting::cast_start_live_mirror,
      casting::cast_stop_live_mirror,
      casting::cast_send_live_mirror,
      casting::cast_get_live_mirror_status,
      filmstrip::filmstrip_probe,
      filmstrip::filmstrip_frame,
      exiftool::check_exiftool_sidecar,
      exiftool::write_gps_metadata,
      exiftool::write_date_metadata,
      is_isolated_webview_session,
      get_persisted_user_state_info,
      load_persisted_user_state,
      save_persisted_user_state,
      multiscreen::close_detached_panel_window,
      multiscreen::focus_detached_panel_window,
      multiscreen::set_detached_panel_geometry,
      multiscreen::move_panel_to_monitor,
      multiscreen::get_detached_panel_windows,
      multiscreen::get_main_window_geometry,
      multiscreen::set_main_window_geometry,
      multiscreen::redock_all_panels,
      multiscreen::set_detached_panel_fullscreen,
      multiscreen::is_detached_panel_fullscreen,
      multiscreen::toggle_detached_panel_maximized
    ])
    .setup(|app| {
      multiscreen::create_main_window(app)?;
      window_watchdog::start(app.handle().clone());
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      #[cfg(desktop)]
      app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;

      let _ = youtube::start_youtube_proxy_server();
      youtube::spawn_background_auto_setup();

      // Delayed startup cleanup of leftover temp/session folders & old RIFE scratch from previous crashes
      // (delayed 5s so startup stays instant and a closing previous instance never collides with cleanup).
      let startup_app = app.handle().clone();
      std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        win_instance_isolation::prune_stale_sessions();
        if !win_instance_isolation::has_other_live_primary_instance() {
          cleanup_all_rife_caches_lifecycle(&startup_app);
        }
      });
      Ok(())
    })
    .on_window_event(|window, event| {
      if window.label() == "main" {
        match event {
          tauri::WindowEvent::Focused(true) => {
            win_kiosk_lock::capture_main_hwnd_if_foreground();
          }
          tauri::WindowEvent::Focused(false) => {
            win_kiosk_lock::on_main_window_focus_lost(window.app_handle());
          }
          _ => {}
        }
      }
      if window.label() == "main" {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
          // Non-blocking fast exit: mark instance closing immediately so any rapid reopen waits cleanly,
          // kill active child workers, and defer heavy disk cleanup to startup background.
          win_instance_isolation::mark_closing();
          win_kiosk_lock::force_release_guard();
          ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst);
          ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
          terminate_active_caption_pids();
          multiscreen::close_all_detached_panels(window.app_handle());
          let _ = window.hide();
        }
      }
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|_app_handle, event| {
      if let tauri::RunEvent::Exit = event {
        win_instance_isolation::mark_exited();
        win_kiosk_lock::force_release_guard();
        let _ = apply_native_playback_power_state(false, false);
        ACTIVE_LIQUIDFLOW_JOB_GEN.fetch_add(1, Ordering::SeqCst);
        ACTIVE_RIFE_EXPORT_GEN.fetch_add(1, Ordering::SeqCst);
        terminate_active_caption_pids();
      }
    });
}
