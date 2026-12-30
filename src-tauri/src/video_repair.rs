//! Playable copies of damaged videos. WebView2 gives up at the first packet it can't decode, while FFmpeg
//! skips it and carries on. The original file is only read, never changed.

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Emitter;

const TMP_PREFIX: &str = ".tmp_repair_";
const COPY_PREFIX: &str = "repaired_";
const CANCELLED: &str = "Cancelled";

/// One copy is made at a time, so that several damaged clips in a row don't compete for the processor.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
static CANCELLED_SOURCES: Mutex<Vec<String>> = Mutex::new(Vec::new());
static APP_CLOSING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRepairResult {
  cached_path: String,
  /// The picture was re-encoded too, not only the sound.
  picture_reencoded: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VideoRepairProgress {
  source_path: String,
  percent: f64,
}

/// (name, re-encodes the picture, output options). Tried in order until one gives a playable file.
type Recipe = (&'static str, bool, &'static [&'static str]);

/// Fills the holes that skipped sound packets leave, so sound and picture stay together.
const SOUND: [&str; 6] = ["-c:a", "aac", "-b:a", "192k", "-af", "aresample=async=1:first_pts=0"];

const KEEP_PICTURE: [Recipe; 2] = [
  ("sound", false, &["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy"]),
  ("silent", false, &["-map", "0:v:0", "-an", "-c:v", "copy"]),
];

const REENCODE: [Recipe; 3] = [
  (
    "nvenc",
    true,
    &["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19", "-b:v", "0", "-pix_fmt", "yuv420p"],
  ),
  (
    "x264",
    true,
    &["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"],
  ),
  (
    "x264-silent",
    true,
    &["-map", "0:v:0", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"],
  ),
];

fn is_cancelled(source: &str) -> bool {
  APP_CLOSING.load(Ordering::SeqCst)
    || CANCELLED_SOURCES.lock().map(|list| list.iter().any(|s| s == source)).unwrap_or(false)
}

fn forget_cancel(source: &str) {
  if let Ok(mut list) = CANCELLED_SOURCES.lock() {
    list.retain(|s| s != source);
  }
}

/// Stops FFmpeg when the app closes, instead of leaving it running on its own.
pub fn stop_all() {
  APP_CLOSING.store(true, Ordering::SeqCst);
}

/// The name changes when the file does, so a replaced original never plays an old copy.
fn cache_name(source: &str, meta: &fs::Metadata, reencode: bool) -> String {
  let mut hasher = DefaultHasher::new();
  source.to_lowercase().hash(&mut hasher);
  meta.len().hash(&mut hasher);
  let modified = meta.modified().unwrap_or(UNIX_EPOCH);
  modified.duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0).hash(&mut hasher);
  format!("{COPY_PREFIX}{:016x}_{}.mp4", hasher.finish(), if reencode { "full" } else { "sound" })
}

fn run_recipe(
  ffmpeg: &Path,
  source: &str,
  recipe: &Recipe,
  out: &Path,
  duration_sec: f64,
  on_progress: &dyn Fn(f64),
) -> Result<(), String> {
  let (_, _, options) = recipe;
  let mut cmd = Command::new(ffmpeg);
  cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-nostdin", "-nostats", "-progress", "pipe:1"]);
  // Damaged packets are skipped, however many there are.
  cmd.args(["-max_error_rate", "1", "-err_detect", "ignore_err", "-i", source]);
  cmd.args(*options);
  if !options.contains(&"-an") {
    cmd.args(SOUND);
  }
  cmd.args(["-sn", "-dn", "-movflags", "+faststart"]).arg(out);
  cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
  crate::filmstrip::make_background(&mut cmd);

  let mut child = cmd.spawn().map_err(|e| format!("Could not start FFmpeg: {e}"))?;
  let stderr = child.stderr.take();
  let errors = std::thread::spawn(move || {
    let mut last = String::new();
    if let Some(pipe) = stderr {
      // Lines are read as bytes: a damaged file can put anything into a message.
      let mut reader = BufReader::new(pipe);
      let mut line = Vec::new();
      while reader.by_ref().read_until(b'\n', &mut line).unwrap_or(0) > 0 {
        last = String::from_utf8_lossy(&line).trim().to_string();
        line.clear();
      }
    }
    last
  });
  if let Some(stdout) = child.stdout.take() {
    // FFmpeg reports twice a second, which is also how often a cancel is noticed.
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
      if is_cancelled(source) {
        let _ = child.kill();
        break;
      }
      if let Some(done) = line.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<f64>().ok()) {
        if duration_sec > 0.0 {
          on_progress((done / 1_000_000.0 / duration_sec * 100.0).clamp(0.0, 99.0));
        }
      }
    }
  }
  let status = child.wait().map_err(|e| format!("FFmpeg stopped: {e}"))?;
  let last_error = errors.join().unwrap_or_default();
  if is_cancelled(source) {
    return Err(CANCELLED.to_string());
  }
  if status.success() && has_picture(ffmpeg, out) {
    return Ok(());
  }
  Err(if last_error.is_empty() { format!("FFmpeg ended with {status}") } else { last_error })
}

/// FFmpeg can succeed and still write a file without a single picture.
fn has_picture(ffmpeg: &Path, file: &Path) -> bool {
  let mut cmd = Command::new(ffmpeg);
  cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"]).arg(file);
  cmd.args(["-map", "0:v:0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"]);
  cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
  crate::filmstrip::make_background(&mut cmd);
  cmd.output().map(|o| !o.stdout.is_empty()).unwrap_or(false)
}

fn make_copy(
  ffmpeg: &Path,
  source: &str,
  cache_dir: &Path,
  reencode: bool,
  on_progress: &dyn Fn(f64),
) -> Result<(PathBuf, bool), String> {
  let meta = fs::metadata(source).map_err(|e| format!("Video file not found: {e}"))?;
  let full_path = cache_dir.join(cache_name(source, &meta, true));
  let sound_path = cache_dir.join(cache_name(source, &meta, false));
  let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());

  let ready = if full_path.is_file() {
    Some((full_path.clone(), true))
  } else if !reencode && sound_path.is_file() {
    Some((sound_path.clone(), false))
  } else {
    None
  };
  if let Some(found) = ready {
    // The oldest copies are removed first when the cache is full, so note that this one was used.
    let _ = fs::File::options().write(true).open(&found.0).and_then(|f| f.set_modified(SystemTime::now()));
    return Ok(found);
  }

  // Left behind when the app was closed halfway. Nothing else is being made right now.
  if let Ok(entries) = fs::read_dir(cache_dir) {
    for entry in entries.flatten() {
      if entry.file_name().to_string_lossy().starts_with(TMP_PREFIX) {
        let _ = fs::remove_file(entry.path());
      }
    }
  }

  let (duration_sec, _) = crate::probe_video_duration_and_fps(ffmpeg, source);
  let keep_picture: &[Recipe] = if reencode { &[] } else { &KEEP_PICTURE };
  let mut last_error = String::new();
  for recipe in keep_picture.iter().chain(REENCODE.iter()) {
    if is_cancelled(source) {
      return Err(CANCELLED.to_string());
    }
    let tmp = cache_dir.join(format!("{TMP_PREFIX}{}.mp4", recipe.0));
    match run_recipe(ffmpeg, source, recipe, &tmp, duration_sec, on_progress) {
      Ok(()) => {
        let target = if recipe.1 { full_path } else { sound_path };
        fs::rename(&tmp, &target).map_err(|e| format!("Could not keep the repaired copy: {e}"))?;
        return Ok((target, recipe.1));
      }
      Err(e) => {
        let _ = fs::remove_file(&tmp);
        if e == CANCELLED {
          return Err(e);
        }
        log::warn!("Video repair \"{}\" did not work: {e}", recipe.0);
        last_error = e;
      }
    }
  }
  Err(last_error)
}

/// Makes a copy that plays, or returns the one made earlier. With `reencode` false the picture is kept as
/// it is and only the sound is made again, which takes seconds; the picture follows only if that fails.
#[tauri::command]
pub async fn repair_video(
  app: tauri::AppHandle,
  source_path: String,
  reencode: bool,
) -> Result<VideoRepairResult, String> {
  let source = crate::normalize_win_cli_str(source_path.trim());
  forget_cancel(&source);
  tauri::async_runtime::spawn_blocking(move || {
    let ffmpeg = crate::filmstrip::ffmpeg_path().ok_or("FFmpeg binary not found")?;
    let cache_dir = crate::steam_dash::steam_cache_root(&app);
    let (cached, picture_reencoded) = make_copy(&ffmpeg, &source, &cache_dir, reencode, &|percent| {
      let _ = app.emit(
        "video-repair-progress",
        VideoRepairProgress { source_path: source_path.clone(), percent },
      );
    })?;
    crate::steam_dash::enforce_cache_limit_on(&cache_dir, Some(&cached), COPY_PREFIX);
    Ok(VideoRepairResult {
      cached_path: crate::normalize_win_path_str(&cached),
      picture_reencoded,
    })
  })
  .await
  .map_err(|e| format!("Video repair failed: {e}"))?
}

#[tauri::command]
pub fn cancel_video_repair(source_path: String) {
  let source = crate::normalize_win_cli_str(source_path.trim());
  if let Ok(mut list) = CANCELLED_SOURCES.lock() {
    if !list.contains(&source) {
      list.push(source);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  /// Needs FFmpeg on PATH: `REPAIR_TEST_VIDEOS=a.mp4:b.mp4 REPAIR_TEST_OUT=dir cargo test repair`.
  #[test]
  fn repairs_damaged_videos() {
    let Ok(videos) = std::env::var("REPAIR_TEST_VIDEOS") else { return };
    let out = PathBuf::from(std::env::var("REPAIR_TEST_OUT").unwrap());
    for video in videos.split(':') {
      for reencode in [false, true] {
        if std::env::var("REPAIR_TEST_REENCODE").is_ok_and(|v| v != reencode.to_string()) {
          continue;
        }
        let started = std::time::Instant::now();
        let result = make_copy(Path::new("ffmpeg"), video, &out, reencode, &|_| {});
        println!("{video} reencode={reencode}: {result:?} in {:?}", started.elapsed());
      }
    }
  }
}
