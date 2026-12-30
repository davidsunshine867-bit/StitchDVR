//! Filmstrip pictures decoded on the processor with the bundled FFmpeg, so the graphics card stays free
//! for the video that is playing.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::Response;

const FRAME_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilmstripSource {
  duration_sec: f64,
}

pub fn ffmpeg_path() -> Option<PathBuf> {
  crate::find_sidecar_binary(&["ffmpeg-x86_64-pc-windows-msvc.exe", "ffmpeg.exe", "ffmpeg"])
}

/// No console window, and below normal priority so that playback always gets the processor first.
pub fn make_background(cmd: &mut Command) {
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
    cmd.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
  }
  #[cfg(not(target_os = "windows"))]
  let _ = cmd;
}

fn grab_frame(
  ffmpeg: &Path,
  source: &str,
  time_sec: f64,
  width: u32,
  threads: u32,
  keyframe_only: bool,
) -> Result<Vec<u8>, String> {
  let mut cmd = Command::new(ffmpeg);
  cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-hwaccel", "none"]);
  cmd.args(["-threads", &threads.to_string()]);
  if keyframe_only {
    // Long videos: the nearest keyframe is close enough, and only one picture has to be decoded.
    cmd.args(["-noaccurate_seek", "-skip_frame", "nokey"]);
  }
  cmd.args(["-ss", &format!("{time_sec:.3}"), "-i", source]);
  cmd.args(["-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn"]);
  cmd.args(["-vf", &format!("scale={width}:-2,format=yuvj420p"), "-q:v", "4"]);
  cmd.args(["-f", "mjpeg", "pipe:1"]);
  cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
  make_background(&mut cmd);

  let mut child = cmd.spawn().map_err(|e| format!("Could not start FFmpeg: {e}"))?;
  let mut stdout = child.stdout.take().ok_or("FFmpeg gave no output")?;
  let reader = std::thread::spawn(move || {
    let mut bytes = Vec::new();
    let _ = stdout.read_to_end(&mut bytes);
    bytes
  });

  let started = Instant::now();
  loop {
    match child.try_wait() {
      Ok(Some(_)) => break,
      Ok(None) if started.elapsed() < FRAME_TIMEOUT => std::thread::sleep(Duration::from_millis(8)),
      _ => {
        let _ = child.kill();
        let _ = child.wait();
        let _ = reader.join();
        return Err("FFmpeg took too long to read a filmstrip picture".to_string());
      }
    }
  }
  let bytes = reader.join().map_err(|_| "Could not read FFmpeg output".to_string())?;
  if bytes.len() < 100 {
    return Err("FFmpeg returned no filmstrip picture".to_string());
  }
  Ok(bytes)
}

#[tauri::command]
pub async fn filmstrip_probe(source_path: String) -> Result<FilmstripSource, String> {
  let source = crate::normalize_win_cli_str(source_path.trim());
  tauri::async_runtime::spawn_blocking(move || {
    if !Path::new(&source).is_file() {
      return Err("Video file not found".to_string());
    }
    let ffmpeg = ffmpeg_path().ok_or("FFmpeg binary not found")?;
    let (duration_sec, _) = crate::probe_video_duration_and_fps(&ffmpeg, &source);
    if duration_sec <= 0.0 {
      return Err("FFmpeg could not read the length of the video".to_string());
    }
    Ok(FilmstripSource { duration_sec })
  })
  .await
  .map_err(|e| format!("Filmstrip worker failed: {e}"))?
}

/// One filmstrip picture as JPEG bytes.
#[tauri::command]
pub async fn filmstrip_frame(
  source_path: String,
  time_sec: f64,
  width: u32,
  threads: u32,
  keyframe_only: bool,
) -> Result<Response, String> {
  let source = crate::normalize_win_cli_str(source_path.trim());
  tauri::async_runtime::spawn_blocking(move || {
    let ffmpeg = ffmpeg_path().ok_or("FFmpeg binary not found")?;
    let time = time_sec.max(0.0);
    let width = width.clamp(64, 640) & !1;
    let threads = threads.clamp(1, 8);
    let first = grab_frame(&ffmpeg, &source, time, width, threads, keyframe_only);
    let bytes = match first {
      // Some files have no keyframe left after that moment; decode normally instead.
      Err(_) if keyframe_only => grab_frame(&ffmpeg, &source, time, width, threads, false)?,
      other => other?,
    };
    Ok(Response::new(bytes))
  })
  .await
  .map_err(|e| format!("Filmstrip worker failed: {e}"))?
}

#[cfg(test)]
mod tests {
  use super::*;

  /// Needs FFmpeg on PATH: `FILMSTRIP_TEST_VIDEO=clip.mp4 cargo test filmstrip`.
  #[test]
  fn grabs_pictures_from_a_video() {
    let Ok(video) = std::env::var("FILMSTRIP_TEST_VIDEO") else { return };
    let ffmpeg = Path::new("ffmpeg");
    let (duration, _) = crate::probe_video_duration_and_fps(ffmpeg, &video);
    assert!(duration > 1.0);
    for keyframe_only in [false, true] {
      let jpg = grab_frame(ffmpeg, &video, duration * 0.95, 280, 2, keyframe_only);
      println!("keyframe_only={keyframe_only}: {:?}", jpg.as_ref().map(|b| b.len()));
      if !keyframe_only {
        assert_eq!(&jpg.unwrap()[..2], &[0xFF, 0xD8]);
      }
    }
    assert!(grab_frame(ffmpeg, "missing.mp4", 0.0, 280, 2, false).is_err());
  }
}
