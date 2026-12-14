use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;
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

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InterpolationProgress {
  stage: String,
  percent: u8,
  message: String,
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
  candidates.into_iter().find(|p| p.is_file())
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

fn find_rife_model_dir() -> String {
  let mut candidates: Vec<PathBuf> = Vec::new();
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      candidates.push(dir.join("rife-v4.6"));
      candidates.push(dir.join("binaries").join("rife-v4.6"));
      candidates.push(dir.join("rife-v4"));
      candidates.push(dir.join("binaries").join("rife-v4"));
    }
  }
  candidates.push(PathBuf::from("src-tauri/binaries/rife-v4.6"));
  candidates.push(PathBuf::from("binaries/rife-v4.6"));
  candidates.push(PathBuf::from("src-tauri/binaries/rife-v4"));
  candidates.push(PathBuf::from("binaries/rife-v4"));

  for c in candidates {
    if c.exists() {
      return c.to_string_lossy().to_string();
    }
  }
  "rife-v4.6".to_string()
}

fn cache_key(source_path: &str, target_fps: u32, gpu_index: u32) -> String {
  let mut hasher = DefaultHasher::new();
  source_path.hash(&mut hasher);
  target_fps.hash(&mut hasher);
  gpu_index.hash(&mut hasher);
  if let Ok(meta) = fs::metadata(source_path) {
    meta.len().hash(&mut hasher);
  }
  format!("{:x}", hasher.finish())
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

  if !Path::new(&source_path).exists() {
    return Err(format!("Source video not found: {source_path}"));
  }

  let cache_root = app
    .path()
    .app_cache_dir()
    .map_err(|e| format!("Failed to resolve app cache dir: {e}"))?
    .join("rife_interpolated");
  fs::create_dir_all(&cache_root).map_err(|e| format!("Failed to create cache dir: {e}"))?;

  let key = cache_key(&source_path, target_fps, gpu);
  let out_mp4 = cache_root.join(format!("{key}_{target_fps}fps.mp4"));
  if out_mp4.exists() {
    let _ = app.emit(
      "interpolation-progress",
      InterpolationProgress {
        stage: "cached".into(),
        percent: 100,
        message: "Loaded interpolated clip from cache".into(),
      },
    );
    return Ok(out_mp4.to_string_lossy().to_string());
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

  let model_dir = find_rife_model_dir();

  let work_dir = cache_root.join(format!("work_{key}"));
  let in_frames = work_dir.join("in_frames");
  let out_frames = work_dir.join("out_frames");
  fs::create_dir_all(&in_frames).map_err(|e| e.to_string())?;
  fs::create_dir_all(&out_frames).map_err(|e| e.to_string())?;

  let _ = app.emit(
    "interpolation-progress",
    InterpolationProgress {
      stage: "extract".into(),
      percent: 15,
      message: "Extracting source frames with FFmpeg...".into(),
    },
  );

  let mut extract_cmd = Command::new(&ffmpeg);
  extract_cmd.args([
    "-y",
    "-i",
    &source_path,
    "-qscale:v",
    "2",
    in_frames.join("frame_%08d.png").to_str().unwrap(),
  ]);
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    extract_cmd.creation_flags(0x08000000);
  }
  let extract_status = extract_cmd
    .status()
    .map_err(|e| format!("Failed to run FFmpeg frame extraction: {e}"))?;

  if !extract_status.success() {
    let _ = fs::remove_dir_all(&work_dir);
    return Err("FFmpeg failed to extract frames from source video.".into());
  }

  let input_count = fs::read_dir(&in_frames)
    .map_err(|e| e.to_string())?
    .count() as u64;
  let total_target_frames = ((input_count.max(1) as f64) * 2.0).ceil() as u64;

  let _ = app.emit(
    "interpolation-progress",
    InterpolationProgress {
      stage: "interpolate".into(),
      percent: 45,
      message: format!("Running RIFE Vulkan interpolation (GPU {gpu})..."),
    },
  );

  let mut rife_cmd = Command::new(&rife);
  rife_cmd.args([
    "-i",
    in_frames.to_str().unwrap(),
    "-o",
    out_frames.to_str().unwrap(),
    "-n",
    &total_target_frames.to_string(),
    "-m",
    &model_dir,
    "-g",
    &gpu.to_string(),
  ]);
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    rife_cmd.creation_flags(0x08000000);
  }
  let rife_status = rife_cmd
    .status()
    .map_err(|e| format!("Failed to run rife-ncnn-vulkan: {e}"))?;

  if !rife_status.success() {
    let _ = fs::remove_dir_all(&work_dir);
    return Err("rife-ncnn-vulkan exited with a non-zero status.".into());
  }

  let _ = app.emit(
    "interpolation-progress",
    InterpolationProgress {
      stage: "encode".into(),
      percent: 80,
      message: format!("Muxing {target_fps} FPS MP4 with FFmpeg..."),
    },
  );

  let mut mux_cmd = Command::new(&ffmpeg);
  mux_cmd.args([
    "-y",
    "-framerate",
    &target_fps.to_string(),
    "-i",
    out_frames.join("%08d.png").to_str().unwrap(),
    "-i",
    &source_path,
    "-map",
    "0:v:0",
    "-map",
    "1:a?",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "fast",
    "-c:a",
    "aac",
    "-shortest",
    out_mp4.to_str().unwrap(),
  ]);
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    mux_cmd.creation_flags(0x08000000);
  }
  let mux_status = mux_cmd
    .status()
    .map_err(|e| format!("Failed to encode final MP4 with FFmpeg: {e}"))?;

  let _ = fs::remove_dir_all(&work_dir);

  if !mux_status.success() {
    return Err("FFmpeg failed to encode interpolated video.".into());
  }

  let _ = app.emit(
    "interpolation-progress",
    InterpolationProgress {
      stage: "done".into(),
      percent: 100,
      message: "Interpolation complete".into(),
    },
  );

  Ok(out_mp4.to_string_lossy().to_string())
}

#[tauri::command]
async fn clear_interpolated_cache(app: tauri::AppHandle) -> Result<String, String> {
  let cache_root = app
    .path()
    .app_cache_dir()
    .map_err(|e| format!("Failed to resolve app cache dir: {e}"))?
    .join("rife_interpolated");
  if cache_root.exists() {
    fs::remove_dir_all(&cache_root)
      .map_err(|e| format!("Failed to clear cache dir: {e}"))?;
  }
  Ok("Cleared interpolated clip cache.".into())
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
      interpolate_clip_fps,
      clear_interpolated_cache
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
