use serde::Serialize;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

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
  let mut drives = Vec::new();
  drives.push(SystemDriveInfo {
    letter: "/".to_string(),
    root_path: "/".to_string(),
    label: "Root".to_string(),
    drive_type: "Fixed".to_string(),
    is_removable: false,
    is_accessible: true,
  });
  drives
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

fn apply_windows_webview2_gpu_flags() {
  #[cfg(target_os = "windows")]
  {
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some() {
      return;
    }
    let mode = read_persisted_gpu_mode().unwrap_or_else(|| "auto".to_string());
    let args = if mode == "software" {
      "--disable-gpu --disable-gpu-compositing"
    } else {
      "--ignore-gpu-blocklist --use-angle=d3d11 --enable-gpu-rasterization --enable-zero-copy --enable-features=D3D11VideoDecoder,PlatformHEVCDecoderSupport,CanvasOopRasterization"
    };
    unsafe {
      std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
    }
  }
}

fn probe_ffmpeg_hw_accels() -> (bool, Vec<String>) {
  let mut candidates: Vec<PathBuf> = Vec::new();
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      candidates.push(dir.join("ffmpeg.exe"));
      candidates.push(dir.join("ffmpeg"));
      candidates.push(dir.join("binaries").join("ffmpeg.exe"));
      candidates.push(dir.join("binaries").join("ffmpeg"));
    }
  }

  let target_bin = candidates.into_iter().find(|p| p.is_file());
  let Some(bin_path) = target_bin else {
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
      get_desktop_gpu_capabilities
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
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}