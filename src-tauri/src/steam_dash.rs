use serde::{Deserialize, Serialize};
use std::collections::hash_map::DefaultHasher;
use std::fs::{self, File};
use std::hash::{Hash, Hasher};
use std::io::{self, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

const DEFAULT_CACHE_LIMIT_GB: u64 = 4;
pub const CONFIG_FILE_NAME: &str = "steam_dash_config.json";
const MAX_CHUNK_SCAN_BYTES: u64 = 64 * 1024;
const BASE64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamDashFolderInfo {
  pub folder_path: String,
  pub mpd_path: String,
  pub display_name: String,
  pub app_id: Option<String>,
  pub kind: String,
  pub has_audio: bool,
  pub video_chunk_count: u64,
  pub audio_chunk_count: u64,
  pub min_chunk: u64,
  pub max_chunk: u64,
  pub total_bytes: u64,
  pub duration_sec: f64,
  pub nominal_segment_sec: f64,
  pub start_timestamp_ms: u64,
  pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamDashRemuxResult {
  pub cached_path: String,
  pub from_cache: bool,
  pub start_chunk: u64,
  pub end_chunk: u64,
  pub has_audio: bool,
  pub duration_sec: f64,
  pub size_bytes: u64,
  pub strategy: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamDashCacheStats {
  pub cache_dir: String,
  pub total_bytes: u64,
  pub file_count: u64,
  pub limit_gb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SteamDashConfig {
  limit_gb: u64,
}

struct TempFileGuard(Vec<PathBuf>);

impl Drop for TempFileGuard {
  fn drop(&mut self) {
    for p in &self.0 {
      let _ = fs::remove_file(p);
    }
  }
}

pub fn is_steam_dash_fragment_name(name: &str) -> bool {
  let lower = name.to_ascii_lowercase();
  if !lower.ends_with(".m4s") {
    return false;
  }
  lower.starts_with("chunk-stream") || lower.starts_with("init-stream")
}

fn parse_chunk_index(name: &str, stream_prefix: &str) -> Option<u64> {
  let lower = name.to_ascii_lowercase();
  if !lower.ends_with(".m4s") || !lower.starts_with(stream_prefix) {
    return None;
  }
  let inner = &lower[stream_prefix.len()..lower.len() - 4];
  if inner.is_empty() || !inner.bytes().all(|b| b.is_ascii_digit()) {
    return None;
  }
  inner.parse::<u64>().ok()
}

fn hash_folder_key(folder_path: &str) -> String {
  let mut hasher = DefaultHasher::new();
  folder_path.replace('\\', "/").to_ascii_lowercase().hash(&mut hasher);
  format!("{:016x}", hasher.finish())
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
  meta
    .modified()
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

/// Howard Hinnant civil-from-days inverse: converts Y-M-D to days since 1970-01-01.
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
  let y_adj = y - if m <= 2 { 1 } else { 0 };
  let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
  let yoe = (y_adj - era * 400) as u64;
  let m_adj = m as u64;
  let doy = (153 * (if m_adj > 2 { m_adj - 3 } else { m_adj + 9 }) + 2) / 5 + (d as u64) - 1;
  let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  era * 146097 + (doe as i64) - 719468
}

fn parse_steam_folder_name(folder_name: &str) -> (String, Option<String>, Option<u64>) {
  let lower = folder_name.to_ascii_lowercase();
  let kind = if lower.starts_with("bg_") {
    "bg".to_string()
  } else if lower.starts_with("clip_") {
    "clip".to_string()
  } else {
    "session".to_string()
  };

  let parts: Vec<&str> = folder_name.split('_').collect();
  let mut app_id: Option<String> = None;
  let mut parsed_ts: Option<u64> = None;

  if parts.len() >= 2 && (kind == "bg" || kind == "clip") && parts[1].bytes().all(|b| b.is_ascii_digit()) && !parts[1].is_empty() {
    app_id = Some(parts[1].to_string());
  }

  // Search trailing pairs for YYYYMMDD and HHMMSS
  if parts.len() >= 2 {
    for i in 0..parts.len() - 1 {
      let d_str = parts[i];
      let t_str = parts[i + 1];
      if d_str.len() == 8 && t_str.len() == 6 && d_str.bytes().all(|b| b.is_ascii_digit()) && t_str.bytes().all(|b| b.is_ascii_digit()) {
        let year = d_str[0..4].parse::<i64>().unwrap_or(0);
        let month = d_str[4..6].parse::<u32>().unwrap_or(0);
        let day = d_str[6..8].parse::<u32>().unwrap_or(0);
        let hour = t_str[0..2].parse::<u64>().unwrap_or(99);
        let min = t_str[2..4].parse::<u64>().unwrap_or(99);
        let sec = t_str[4..6].parse::<u64>().unwrap_or(99);
        if (2000..=2100).contains(&year)
          && (1..=12).contains(&month)
          && (1..=31).contains(&day)
          && hour < 24
          && min < 60
          && sec < 60
        {
          let days = days_from_civil(year, month, day);
          let secs = days * 86400 + (hour as i64) * 3600 + (min as i64) * 60 + (sec as i64);
          if secs > 0 {
            parsed_ts = Some((secs as u64) * 1000);
          }
        }
      }
    }
  }

  (kind, app_id, parsed_ts)
}

fn extract_xml_attr<'a>(xml: &'a str, attr_name: &str) -> Option<&'a str> {
  let needle = format!("{attr_name}=\"");
  let idx = xml.find(&needle)?;
  let rest = &xml[idx + needle.len()..];
  let end = rest.find('"')?;
  Some(&rest[..end])
}

fn parse_iso8601_duration_sec(raw: &str) -> Option<f64> {
  let s = raw.trim();
  if !s.starts_with('P') && !s.starts_with('p') {
    return None;
  }
  let mut total = 0.0f64;
  let mut num_buf = String::new();
  let mut in_time = false;
  for ch in s[1..].chars() {
    match ch {
      'T' | 't' => in_time = true,
      '0'..='9' | '.' => num_buf.push(ch),
      'D' | 'd' if !in_time => {
        if let Ok(v) = num_buf.parse::<f64>() {
          total += v * 86400.0;
        }
        num_buf.clear();
      }
      'H' | 'h' if in_time => {
        if let Ok(v) = num_buf.parse::<f64>() {
          total += v * 3600.0;
        }
        num_buf.clear();
      }
      'M' | 'm' if in_time => {
        if let Ok(v) = num_buf.parse::<f64>() {
          total += v * 60.0;
        }
        num_buf.clear();
      }
      'S' | 's' if in_time => {
        if let Ok(v) = num_buf.parse::<f64>() {
          total += v;
        }
        num_buf.clear();
      }
      _ => num_buf.clear(),
    }
  }
  if total > 0.0 { Some(total) } else { None }
}

fn parse_iso8601_timestamp_ms(raw: &str) -> Option<u64> {
  // Supports e.g. 2025-11-28T14:22:05Z or 2025-11-28T14:22:05.123Z
  let s = raw.trim();
  if s.len() < 19 {
    return None;
  }
  let b = s.as_bytes();
  if b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b't') || b[13] != b':' || b[16] != b':' {
    return None;
  }
  let year = s[0..4].parse::<i64>().ok()?;
  let month = s[5..7].parse::<u32>().ok()?;
  let day = s[8..10].parse::<u32>().ok()?;
  let hour = s[11..13].parse::<u64>().ok()?;
  let min = s[14..16].parse::<u64>().ok()?;
  let sec = s[17..19].parse::<u64>().ok()?;
  let days = days_from_civil(year, month, day);
  let secs = days * 86400 + (hour as i64) * 3600 + (min as i64) * 60 + (sec as i64);
  if secs > 0 {
    Some((secs as u64) * 1000)
  } else {
    None
  }
}

fn parse_mpd_metadata(mpd_path: &Path) -> (Option<f64>, Option<f64>, Option<u64>) {
  let Ok(mut file) = File::open(mpd_path) else {
    return (None, None, None);
  };
  let mut buf = Vec::new();
  let _ = (&mut file).take(MAX_CHUNK_SCAN_BYTES).read_to_end(&mut buf);
  let xml = String::from_utf8_lossy(&buf);

  let mpd_duration = extract_xml_attr(&xml, "mediaPresentationDuration")
    .and_then(parse_iso8601_duration_sec);

  let start_ts = extract_xml_attr(&xml, "availabilityStartTime")
    .and_then(parse_iso8601_timestamp_ms);

  // Extract nominal segment duration from first SegmentTemplate timescale/duration pair
  let mut seg_dur: Option<f64> = None;
  if let Some(st_idx) = xml.find("<SegmentTemplate") {
    let slice = &xml[st_idx..];
    let end = slice.find('>').unwrap_or(slice.len().min(512));
    let tag = &slice[..end];
    if let (Some(ts_s), Some(dur_s)) = (extract_xml_attr(tag, "timescale"), extract_xml_attr(tag, "duration")) {
      if let (Ok(ts), Ok(dur)) = (ts_s.parse::<f64>(), dur_s.parse::<f64>()) {
        if ts > 0.0 && dur > 0.0 {
          seg_dur = Some(dur / ts);
        }
      }
    }
  }

  (mpd_duration, seg_dur, start_ts)
}

fn collect_sorted_chunks(dir: &Path, prefix: &str) -> Vec<(u64, PathBuf, u64)> {
  let Ok(rd) = fs::read_dir(dir) else {
    return Vec::new();
  };
  let mut list = Vec::new();
  for entry in rd.flatten() {
    let name = entry.file_name().to_string_lossy().to_string();
    if let Some(idx) = parse_chunk_index(&name, prefix) {
      let p = entry.path();
      let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
      list.push((idx, p, sz));
    }
  }
  list.sort_by_key(|(idx, _, _)| *idx);
  list
}

/// Detects whether `dir` is a Steam Game Recording MPEG-DASH bundle
/// (must contain both `session.mpd` and `init-stream0.m4s`).
pub fn detect_steam_dash_folder(dir: &Path) -> Option<SteamDashFolderInfo> {
  if !dir.is_dir() {
    return None;
  }
  let mpd_path = dir.join("session.mpd");
  let init_video = dir.join("init-stream0.m4s");
  if !mpd_path.is_file() || !init_video.is_file() {
    return None;
  }

  let init_audio = dir.join("init-stream1.m4s");
  let video_chunks = collect_sorted_chunks(dir, "chunk-stream0-");
  let audio_chunks = if init_audio.is_file() {
    collect_sorted_chunks(dir, "chunk-stream1-")
  } else {
    Vec::new()
  };

  let init_v_size = fs::metadata(&init_video).map(|m| m.len()).unwrap_or(0);
  let init_a_size = if init_audio.is_file() {
    fs::metadata(&init_audio).map(|m| m.len()).unwrap_or(0)
  } else {
    0
  };
  let video_bytes: u64 = video_chunks.iter().map(|(_, _, sz)| *sz).sum();
  let audio_bytes: u64 = audio_chunks.iter().map(|(_, _, sz)| *sz).sum();
  let total_bytes = init_v_size
    .saturating_add(init_a_size)
    .saturating_add(video_bytes)
    .saturating_add(audio_bytes);

  let (min_chunk, max_chunk) = match (video_chunks.first(), video_chunks.last()) {
    (Some((mn, _, _)), Some((mx, _, _))) => (*mn, *mx),
    _ => (0, 0),
  };

  let (mpd_duration, seg_dur_opt, mpd_start_ts) = parse_mpd_metadata(&mpd_path);
  let nominal_seg = seg_dur_opt.unwrap_or(2.0).max(0.25);

  let folder_name = dir
    .file_name()
    .and_then(|n| n.to_str())
    .unwrap_or("Steam Recording")
    .to_string();
  let (kind, app_id, folder_ts) = parse_steam_folder_name(&folder_name);

  let mpd_mod_ms = fs::metadata(&mpd_path).map(|m| modified_ms(&m)).unwrap_or(0);
  let start_timestamp_ms = folder_ts.or(mpd_start_ts).unwrap_or(mpd_mod_ms);

  // For rolling bg_* folders, prefer actual on-disk chunk count * nominal segment duration
  // so rotated/pruned segments don't inflate the playable duration.
  let estimated_from_chunks = if !video_chunks.is_empty() {
    (video_chunks.len() as f64) * nominal_seg
  } else {
    0.0
  };
  let duration_sec = if kind == "bg" && estimated_from_chunks > 0.0 {
    estimated_from_chunks
  } else {
    mpd_duration
      .filter(|d| *d > 0.0)
      .unwrap_or_else(|| estimated_from_chunks.max(1.0))
  };

  let display_name = match (&kind[..], &app_id) {
    ("bg", Some(id)) => format!("Steam Background ({id}) — {folder_name}"),
    ("clip", Some(id)) => format!("Steam Clip ({id}) — {folder_name}"),
    _ => format!("Steam Recording — {folder_name}"),
  };

  Some(SteamDashFolderInfo {
    folder_path: dir.to_string_lossy().to_string(),
    mpd_path: mpd_path.to_string_lossy().to_string(),
    display_name,
    app_id,
    kind,
    has_audio: init_audio.is_file() && !audio_chunks.is_empty(),
    video_chunk_count: video_chunks.len() as u64,
    audio_chunk_count: audio_chunks.len() as u64,
    min_chunk,
    max_chunk,
    total_bytes,
    duration_sec,
    nominal_segment_sec: nominal_seg,
    start_timestamp_ms,
    modified_ms: mpd_mod_ms.max(start_timestamp_ms),
  })
}

pub fn steam_cache_root(app: &tauri::AppHandle) -> PathBuf {
  let base = app
    .path()
    .app_cache_dir()
    .unwrap_or_else(|_| std::env::temp_dir().join("stitchdvr_cache"));
  let dir = crate::storage::place_for("steam_dash", base.join("steam_dash"));
  let _ = fs::create_dir_all(&dir);
  dir
}

fn read_cache_limit_gb(cache_dir: &Path) -> u64 {
  let cfg_path = cache_dir.join(CONFIG_FILE_NAME);
  if let Ok(raw) = fs::read_to_string(cfg_path) {
    if let Ok(cfg) = serde_json::from_str::<SteamDashConfig>(&raw) {
      return cfg.limit_gb.clamp(1, 128);
    }
  }
  DEFAULT_CACHE_LIMIT_GB
}

fn write_cache_limit_gb(cache_dir: &Path, limit_gb: u64) -> Result<u64, String> {
  let clamped = limit_gb.clamp(1, 128);
  let _ = fs::create_dir_all(cache_dir);
  let cfg_path = cache_dir.join(CONFIG_FILE_NAME);
  let json = serde_json::to_string_pretty(&SteamDashConfig { limit_gb: clamped })
    .map_err(|e| format!("Failed to serialize Steam cache config: {e}"))?;
  fs::write(cfg_path, json).map_err(|e| format!("Failed to save Steam cache config: {e}"))?;
  Ok(clamped)
}

fn enforce_cache_limit(cache_dir: &Path, keep_file: Option<&Path>) {
  enforce_cache_limit_on(cache_dir, keep_file, "");
}

/// Removes the oldest files whose name starts with `prefix` until the cache fits. A repaired video must not
/// push out a Steam recording: Steam may have deleted the original by now.
pub fn enforce_cache_limit_on(cache_dir: &Path, keep_file: Option<&Path>, prefix: &str) {
  let limit_bytes = read_cache_limit_gb(cache_dir).saturating_mul(1024 * 1024 * 1024);
  let Ok(rd) = fs::read_dir(cache_dir) else {
    return;
  };
  let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
  let mut total_bytes = 0u64;
  for entry in rd.flatten() {
    let p = entry.path();
    let is_mp4 = p
      .extension()
      .and_then(|e| e.to_str())
      .map(|e| e.eq_ignore_ascii_case("mp4"))
      .unwrap_or(false);
    let is_tmp = p
      .file_name()
      .and_then(|n| n.to_str())
      .map(|n| n.starts_with(".tmp_"))
      .unwrap_or(false);
    if !is_mp4 || is_tmp {
      continue;
    }
    let Ok(meta) = entry.metadata() else {
      continue;
    };
    let sz = meta.len();
    total_bytes = total_bytes.saturating_add(sz);
    let mod_t = meta.modified().unwrap_or(UNIX_EPOCH);
    files.push((p, sz, mod_t));
  }

  if total_bytes <= limit_bytes {
    return;
  }

  // Evict oldest cached remuxes first (never touch the user's original Steam folders!)
  files.sort_by_key(|(_, _, t)| *t);
  for (p, sz, _) in files {
    if total_bytes <= limit_bytes {
      break;
    }
    if let Some(keep) = keep_file {
      if p == keep {
        continue;
      }
    }
    if !p.file_name().is_some_and(|n| n.to_string_lossy().starts_with(prefix)) {
      continue;
    }
    if fs::remove_file(&p).is_ok() {
      total_bytes = total_bytes.saturating_sub(sz);
    }
  }
}

fn concat_files_streaming(init_path: &Path, chunks: &[(u64, PathBuf, u64)], out_path: &Path) -> Result<u64, String> {
  let out = File::create(out_path).map_err(|e| format!("Failed to create temp stream {}: {e}", out_path.display()))?;
  let mut writer = BufWriter::with_capacity(256 * 1024, out);
  let mut total = 0u64;

  let mut init_f = File::open(init_path).map_err(|e| format!("Failed to open init segment {}: {e}", init_path.display()))?;
  total += io::copy(&mut init_f, &mut writer).map_err(|e| format!("Failed copying init segment: {e}"))?;

  for (_, chunk_path, _) in chunks {
    let mut cf = File::open(chunk_path)
      .map_err(|e| format!("Steam chunk missing or pruned ({}): {e}", chunk_path.display()))?;
    total += io::copy(&mut cf, &mut writer).map_err(|e| format!("Failed copying chunk {}: {e}", chunk_path.display()))?;
  }

  writer.flush().map_err(|e| format!("Failed flushing temp stream: {e}"))?;
  Ok(total)
}

fn configure_silent_process(cmd: &mut Command) {
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = cmd;
  }
}

fn run_ffmpeg_mux(
  ffmpeg: &Path,
  video_tmp: &Path,
  audio_tmp: Option<&Path>,
  out_tmp: &Path,
  gen_pts: bool,
) -> Result<(), String> {
  let mut cmd = Command::new(ffmpeg);
  configure_silent_process(&mut cmd);
  cmd.arg("-y").arg("-hide_banner").arg("-loglevel").arg("error");
  if gen_pts {
    cmd.arg("-fflags").arg("+genpts");
  }
  cmd.arg("-i").arg(video_tmp);
  if let Some(a_path) = audio_tmp {
    if gen_pts {
      cmd.arg("-fflags").arg("+genpts");
    }
    cmd.arg("-i").arg(a_path);
  }
  cmd.arg("-c").arg("copy").arg("-movflags").arg("+faststart").arg(out_tmp);
  cmd.stdout(Stdio::null()).stderr(Stdio::piped());

  let output = cmd.output().map_err(|e| format!("Failed to launch FFmpeg: {e}"))?;
  if output.status.success() && out_tmp.is_file() && fs::metadata(out_tmp).map(|m| m.len()).unwrap_or(0) > 1024 {
    return Ok(());
  }
  let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
  Err(if stderr.is_empty() {
    format!("FFmpeg mux exited with status {}", output.status)
  } else {
    stderr
  })
}

fn run_ffmpeg_mpd_fallback(ffmpeg: &Path, mpd_path: &Path, out_tmp: &Path) -> Result<(), String> {
  let mut cmd = Command::new(ffmpeg);
  configure_silent_process(&mut cmd);
  cmd
    .arg("-y")
    .arg("-hide_banner")
    .arg("-loglevel")
    .arg("error")
    .arg("-protocol_whitelist")
    .arg("file,http,https,tcp,tls,crypto")
    .arg("-i")
    .arg(mpd_path)
    .arg("-c")
    .arg("copy")
    .arg("-movflags")
    .arg("+faststart")
    .arg(out_tmp)
    .stdout(Stdio::null())
    .stderr(Stdio::piped());

  let output = cmd.output().map_err(|e| format!("Failed to launch FFmpeg MPD fallback: {e}"))?;
  if output.status.success() && out_tmp.is_file() && fs::metadata(out_tmp).map(|m| m.len()).unwrap_or(0) > 1024 {
    return Ok(());
  }
  let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
  Err(if stderr.is_empty() {
    format!("FFmpeg MPD fallback exited with status {}", output.status)
  } else {
    stderr
  })
}

fn find_ffmpeg_sidecar() -> Option<PathBuf> {
  crate::find_sidecar_binary(&[
    "ffmpeg-x86_64-pc-windows-msvc.exe",
    "ffmpeg.exe",
    "ffmpeg",
  ])
}

fn base64_encode(input: &[u8]) -> String {
  let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
  for chunk in input.chunks(3) {
    let b0 = chunk[0] as u32;
    let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
    let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
    let n = (b0 << 16) | (b1 << 8) | b2;
    out.push(BASE64_TABLE[((n >> 18) & 63) as usize] as char);
    out.push(BASE64_TABLE[((n >> 12) & 63) as usize] as char);
    if chunk.len() > 1 {
      out.push(BASE64_TABLE[((n >> 6) & 63) as usize] as char);
    } else {
      out.push('=');
    }
    if chunk.len() > 2 {
      out.push(BASE64_TABLE[(n & 63) as usize] as char);
    } else {
      out.push('=');
    }
  }
  out
}

#[tauri::command]
pub async fn inspect_steam_dash_folder(folder_path: String) -> Result<SteamDashFolderInfo, String> {
  let trimmed = folder_path.trim().to_string();
  tauri::async_runtime::spawn_blocking(move || {
    let p = PathBuf::from(&trimmed);
    if !p.exists() {
      return Err("Steam recording folder was moved or deleted.".to_string());
    }
    detect_steam_dash_folder(&p)
      .ok_or_else(|| "Folder does not contain a valid Steam MPEG-DASH session (session.mpd + init-stream0.m4s).".to_string())
  })
  .await
  .map_err(|e| format!("Steam inspection task failed: {e}"))?
}

#[tauri::command]
pub async fn remux_steam_dash_segment(
  app: tauri::AppHandle,
  folder_path: String,
  start_chunk: Option<u64>,
  end_chunk: Option<u64>,
  full_session: Option<bool>,
) -> Result<SteamDashRemuxResult, String> {
  let trimmed = folder_path.trim().to_string();
  let cache_dir = steam_cache_root(&app);

  tauri::async_runtime::spawn_blocking(move || {
    let dir = PathBuf::from(&trimmed);
    if !dir.is_dir() {
      return Err("Steam recording folder was moved or deleted.".to_string());
    }

    let info = detect_steam_dash_folder(&dir)
      .ok_or_else(|| "Steam recording is missing session.mpd or init-stream0.m4s.".to_string())?;

    let video_chunks = collect_sorted_chunks(&dir, "chunk-stream0-");
    if video_chunks.is_empty() {
      return Err("No Steam video chunks remain on disk — they may have been rotated/pruned by Steam.".to_string());
    }

    let actual_min = video_chunks.first().unwrap().0;
    let actual_max = video_chunks.last().unwrap().0;
    let want_full = full_session.unwrap_or(start_chunk.is_none() && end_chunk.is_none());

    let req_start = if want_full { actual_min } else { start_chunk.unwrap_or(actual_min).clamp(actual_min, actual_max) };
    let req_end = if want_full { actual_max } else { end_chunk.unwrap_or(actual_max).clamp(req_start, actual_max) };

    let selected_video: Vec<(u64, PathBuf, u64)> = video_chunks
      .into_iter()
      .filter(|(idx, _, _)| *idx >= req_start && *idx <= req_end)
      .collect();
    if selected_video.is_empty() {
      return Err(format!("Requested Steam chunks {req_start}-{req_end} were rotated/pruned (available: {actual_min}-{actual_max})."));
    }

    let eff_start = selected_video.first().unwrap().0;
    let eff_end = selected_video.last().unwrap().0;
    let folder_hash = hash_folder_key(&trimmed);
    let cache_key = format!("{folder_hash}_{eff_start}_{eff_end}");
    let cached_mp4 = cache_dir.join(format!("{cache_key}.mp4"));

    // Instant cache hit!
    if cached_mp4.is_file() {
      if let Ok(meta) = fs::metadata(&cached_mp4) {
        if meta.len() > 1024 {
          let est_dur = (selected_video.len() as f64) * info.nominal_segment_sec;
          return Ok(SteamDashRemuxResult {
            cached_path: cached_mp4.to_string_lossy().to_string(),
            from_cache: true,
            start_chunk: eff_start,
            end_chunk: eff_end,
            has_audio: info.has_audio,
            duration_sec: if want_full && info.duration_sec > 0.0 { info.duration_sec } else { est_dur },
            size_bytes: meta.len(),
            strategy: "cache_hit".to_string(),
          });
        }
      }
    }

    let ffmpeg = find_ffmpeg_sidecar()
      .ok_or_else(|| "Bundled FFmpeg binary was not found. Reinstall StitchDVR to enable Steam recording playback.".to_string())?;

    let nonce = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .map(|d| d.as_millis())
      .unwrap_or(0);
    let tmp_video = cache_dir.join(format!(".tmp_{cache_key}_{nonce}_video.mp4"));
    let tmp_audio = cache_dir.join(format!(".tmp_{cache_key}_{nonce}_audio.m4s"));
    let tmp_out = cache_dir.join(format!(".tmp_{cache_key}_{nonce}_out.mp4"));
    let _cleanup = TempFileGuard(vec![tmp_video.clone(), tmp_audio.clone(), tmp_out.clone()]);

    let init_video = dir.join("init-stream0.m4s");
    let init_audio = dir.join("init-stream1.m4s");
    let audio_chunks = if init_audio.is_file() {
      collect_sorted_chunks(&dir, "chunk-stream1-")
        .into_iter()
        .filter(|(idx, _, _)| *idx >= eff_start && *idx <= eff_end)
        .collect::<Vec<_>>()
    } else {
      Vec::new()
    };

    let mut strategy = "concat_copy".to_string();
    let mut mux_ok = false;
    let mut last_err = String::new();

    // Primary strategy: fast binary concat + stream-copy mux (zero re-encoding)
    if concat_files_streaming(&init_video, &selected_video, &tmp_video).is_ok() {
      let audio_opt = if init_audio.is_file() && !audio_chunks.is_empty() {
        if concat_files_streaming(&init_audio, &audio_chunks, &tmp_audio).is_ok() {
          Some(tmp_audio.as_path())
        } else {
          None
        }
      } else {
        None
      };

      match run_ffmpeg_mux(&ffmpeg, &tmp_video, audio_opt, &tmp_out, false) {
        Ok(()) => {
          mux_ok = true;
        }
        Err(e1) => {
          last_err = e1;
          let _ = fs::remove_file(&tmp_out);
          // Retry with -fflags +genpts to resolve MPEG-DASH timestamp drift
          match run_ffmpeg_mux(&ffmpeg, &tmp_video, audio_opt, &tmp_out, true) {
            Ok(()) => {
              mux_ok = true;
              strategy = "concat_copy_genpts".to_string();
            }
            Err(e2) => {
              last_err = e2;
              let _ = fs::remove_file(&tmp_out);
            }
          }
        }
      }
    }

    // Immediate cleanup of large intermediate concat buffers before fallback/rename
    let _ = fs::remove_file(&tmp_video);
    let _ = fs::remove_file(&tmp_audio);

    // Fallback strategy: let FFmpeg read session.mpd directly
    if !mux_ok && want_full {
      let mpd_path = dir.join("session.mpd");
      match run_ffmpeg_mpd_fallback(&ffmpeg, &mpd_path, &tmp_out) {
        Ok(()) => {
          mux_ok = true;
          strategy = "mpd_fallback".to_string();
        }
        Err(e3) => {
          last_err = format!("{last_err} | MPD fallback: {e3}");
        }
      }
    }

    if !mux_ok {
      return Err(format!("Unable to remux Steam recording: {last_err}"));
    }

    // Atomically move finished MP4 into cache
    if cached_mp4.exists() {
      let _ = fs::remove_file(&cached_mp4);
    }
    fs::rename(&tmp_out, &cached_mp4)
      .or_else(|_| fs::copy(&tmp_out, &cached_mp4).map(|_| ()))
      .map_err(|e| format!("Failed to finalize cached Steam MP4: {e}"))?;

    let final_size = fs::metadata(&cached_mp4).map(|m| m.len()).unwrap_or(0);
    enforce_cache_limit(&cache_dir, Some(&cached_mp4));

    let est_dur = (selected_video.len() as f64) * info.nominal_segment_sec;
    Ok(SteamDashRemuxResult {
      cached_path: cached_mp4.to_string_lossy().to_string(),
      from_cache: false,
      start_chunk: eff_start,
      end_chunk: eff_end,
      has_audio: info.has_audio,
      duration_sec: if want_full && info.duration_sec > 0.0 { info.duration_sec } else { est_dur },
      size_bytes: final_size,
      strategy,
    })
  })
  .await
  .map_err(|e| format!("Steam remux worker failed: {e}"))?
}

#[tauri::command]
pub async fn extract_steam_dash_thumbnail(
  app: tauri::AppHandle,
  folder_path: String,
  chunk_index: Option<u64>,
  target_sec: Option<f64>,
) -> Result<String, String> {
  let trimmed = folder_path.trim().to_string();
  let cache_dir = steam_cache_root(&app);

  tauri::async_runtime::spawn_blocking(move || {
    let dir = PathBuf::from(&trimmed);
    if !dir.is_dir() {
      return Err("Steam recording folder was moved or deleted.".to_string());
    }
    let ffmpeg = find_ffmpeg_sidecar()
      .ok_or_else(|| "FFmpeg binary not found.".to_string())?;

    let info = detect_steam_dash_folder(&dir)
      .ok_or_else(|| "Invalid Steam DASH recording folder.".to_string())?;

    let nonce = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .map(|d| d.as_nanos())
      .unwrap_or(0);
    let tmp_jpg = cache_dir.join(format!(".tmp_thumb_{nonce}.jpg"));
    let tmp_seg = cache_dir.join(format!(".tmp_seg_{nonce}.mp4"));
    let _cleanup = TempFileGuard(vec![tmp_jpg.clone(), tmp_seg.clone()]);

    // Fast path: if a full cached MP4 already exists, grab frame directly without concatenating chunks
    let folder_hash = hash_folder_key(&trimmed);
    let full_cached = cache_dir.join(format!("{folder_hash}_{}_{}.mp4", info.min_chunk, info.max_chunk));
    let input_path: PathBuf;
    let mut seek_arg: Option<f64> = None;

    if full_cached.is_file() && fs::metadata(&full_cached).map(|m| m.len()).unwrap_or(0) > 1024 {
      input_path = full_cached;
      seek_arg = target_sec.map(|s| s.max(0.0).min((info.duration_sec - 0.1).max(0.0)));
    } else {
      // Fast single-chunk concat: init-stream0.m4s + single target chunk-stream0-XXXXX.m4s
      let video_chunks = collect_sorted_chunks(&dir, "chunk-stream0-");
      if video_chunks.is_empty() {
        return Err("No Steam video chunks available (rotated/pruned).".to_string());
      }
      let target_idx = if let Some(ci) = chunk_index {
        ci
      } else if let Some(sec) = target_sec {
        info.min_chunk.saturating_add((sec.max(0.0) / info.nominal_segment_sec) as u64)
      } else {
        info.min_chunk
      };
      let chosen = video_chunks
        .iter()
        .min_by_key(|(idx, _, _)| idx.abs_diff(target_idx))
        .cloned()
        .unwrap();
      let init_video = dir.join("init-stream0.m4s");
      concat_files_streaming(&init_video, &[chosen], &tmp_seg)?;
      input_path = tmp_seg.clone();
    }

    let mut cmd = Command::new(&ffmpeg);
    configure_silent_process(&mut cmd);
    cmd.arg("-y").arg("-hide_banner").arg("-loglevel").arg("error");
    if let Some(sec) = seek_arg {
      cmd.arg("-ss").arg(format!("{sec:.2}"));
    }
    cmd
      .arg("-i")
      .arg(&input_path)
      .arg("-frames:v")
      .arg("1")
      .arg("-vf")
      .arg("scale=320:-2")
      .arg("-q:v")
      .arg("5")
      .arg(&tmp_jpg)
      .stdout(Stdio::null())
      .stderr(Stdio::null());

    let ok = cmd.status().map(|s| s.success()).unwrap_or(false);
    if !ok || !tmp_jpg.is_file() {
      return Err("Failed to extract Steam thumbnail frame.".to_string());
    }
    let bytes = fs::read(&tmp_jpg).map_err(|e| format!("Failed to read extracted thumbnail: {e}"))?;
    if bytes.is_empty() {
      return Err("Extracted Steam thumbnail was empty.".to_string());
    }
    Ok(format!("data:image/jpeg;base64,{}", base64_encode(&bytes)))
  })
  .await
  .map_err(|e| format!("Steam thumbnail worker failed: {e}"))?
}

#[tauri::command]
pub async fn get_steam_dash_cache_stats(app: tauri::AppHandle) -> Result<SteamDashCacheStats, String> {
  let cache_dir = steam_cache_root(&app);
  tauri::async_runtime::spawn_blocking(move || {
    let mut total_bytes = 0u64;
    let mut file_count = 0u64;
    if let Ok(rd) = fs::read_dir(&cache_dir) {
      for entry in rd.flatten() {
        let p = entry.path();
        let is_mp4 = p
          .extension()
          .and_then(|e| e.to_str())
          .map(|e| e.eq_ignore_ascii_case("mp4"))
          .unwrap_or(false);
        if is_mp4 {
          if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
              file_count += 1;
              total_bytes = total_bytes.saturating_add(meta.len());
            }
          }
        }
      }
    }
    Ok(SteamDashCacheStats {
      cache_dir: cache_dir.to_string_lossy().to_string(),
      total_bytes,
      file_count,
      limit_gb: read_cache_limit_gb(&cache_dir),
    })
  })
  .await
  .map_err(|e| format!("Steam cache stats worker failed: {e}"))?
}

#[tauri::command]
pub async fn clear_steam_dash_cache(app: tauri::AppHandle) -> Result<SteamDashCacheStats, String> {
  let cache_dir = steam_cache_root(&app);
  tauri::async_runtime::spawn_blocking(move || {
    if let Ok(rd) = fs::read_dir(&cache_dir) {
      for entry in rd.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.ends_with(".mp4") || name.ends_with(".m4s") || name.ends_with(".jpg") || name.starts_with(".tmp_") {
          let _ = fs::remove_file(&p);
        }
      }
    }
    Ok(SteamDashCacheStats {
      cache_dir: cache_dir.to_string_lossy().to_string(),
      total_bytes: 0,
      file_count: 0,
      limit_gb: read_cache_limit_gb(&cache_dir),
    })
  })
  .await
  .map_err(|e| format!("Clear Steam cache worker failed: {e}"))?
}

#[tauri::command]
pub async fn set_steam_dash_cache_limit_gb(app: tauri::AppHandle, limit_gb: u64) -> Result<SteamDashCacheStats, String> {
  let cache_dir = steam_cache_root(&app);
  tauri::async_runtime::spawn_blocking(move || {
    let saved = write_cache_limit_gb(&cache_dir, limit_gb)?;
    enforce_cache_limit(&cache_dir, None);
    let mut total_bytes = 0u64;
    let mut file_count = 0u64;
    if let Ok(rd) = fs::read_dir(&cache_dir) {
      for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("mp4")).unwrap_or(false) {
          if let Ok(meta) = entry.metadata() {
            file_count += 1;
            total_bytes = total_bytes.saturating_add(meta.len());
          }
        }
      }
    }
    Ok(SteamDashCacheStats {
      cache_dir: cache_dir.to_string_lossy().to_string(),
      total_bytes,
      file_count,
      limit_gb: saved,
    })
  })
  .await
  .map_err(|e| format!("Steam cache limit worker failed: {e}"))?
}
