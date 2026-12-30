use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use tauri::ipc::Channel;

use crate::mp4_dates::{PatchError, patch_dates, unix_secs_from_exif};
use crate::{apply_no_window_flags, find_sidecar_binary, normalize_win_pathbuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExifToolSidecarStatus {
  pub available: bool,
  pub source: String,
  pub binary_path: Option<String>,
  pub version: Option<String>,
  pub expected_sidecar_path: String,
  pub install_hint: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteGpsMetadataItem {
  pub path: String,
  pub lat: f64,
  pub lng: f64,
  pub alt: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteGpsMetadataRequest {
  pub items: Vec<WriteGpsMetadataItem>,
  pub keep_original_backup: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteGpsFileResult {
  pub path: String,
  pub status: String, // "written" | "skipped" | "failed"
  pub container_kind: String,
  pub verified: bool,
  pub verified_lat: Option<f64>,
  pub verified_lng: Option<f64>,
  pub verified_alt: Option<f64>,
  pub backup_kept: bool,
  pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteGpsMetadataResponse {
  pub sidecar_available: bool,
  pub binary_path: Option<String>,
  pub total: usize,
  pub written: usize,
  pub verified_count: usize,
  pub skipped: usize,
  pub failed: usize,
  pub results: Vec<WriteGpsFileResult>,
  pub message: String,
}

const EXPECTED_WINDOWS_SIDECAR_REL: &str = "src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe";

fn expected_sidecar_hint() -> String {
  if cfg!(target_os = "windows") {
    format!(
      "Place ExifTool executable at '{}' or install 'exiftool' on PATH.",
      EXPECTED_WINDOWS_SIDECAR_REL
    )
  } else {
    "Place ExifTool executable inside 'src-tauri/binaries/' or install 'exiftool' on PATH.".to_string()
  }
}

fn probe_exiftool_version(bin: &Path) -> Option<String> {
  let mut cmd = Command::new(bin);
  cmd.arg("-ver");
  cmd.stdin(Stdio::null());
  cmd.stdout(Stdio::piped());
  cmd.stderr(Stdio::piped());
  apply_no_window_flags(&mut cmd);
  let out = cmd.output().ok()?;
  if !out.status.success() {
    return None;
  }
  let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
  if v.is_empty() { None } else { Some(v) }
}

fn resolve_exiftool_binary() -> (Option<(PathBuf, String)>, Option<String>) {
  if let Some(sidecar) = find_sidecar_binary(&[
    "exiftool-x86_64-pc-windows-msvc.exe",
    "exiftool-aarch64-pc-windows-msvc.exe",
    "exiftool-x86_64-apple-darwin",
    "exiftool-aarch64-apple-darwin",
    "exiftool-x86_64-unknown-linux-gnu",
    "exiftool.exe",
    "exiftool",
  ]) {
    let ver = probe_exiftool_version(&sidecar);
    return (Some((sidecar, "sidecar".to_string())), ver);
  }

  // Fallback check: standalone exiftool executable if placed next to app binary or system PATH
  let path_bin = PathBuf::from(if cfg!(target_os = "windows") {
    "exiftool.exe"
  } else {
    "exiftool"
  });
  if let Some(ver) = probe_exiftool_version(&path_bin) {
    return (Some((path_bin, "path".to_string())), Some(ver));
  }

  (None, None)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ContainerWriteSupport {
  QuickTimeVideo,
  ImageExifXmp,
  ReadOnlyContainer,
}

fn classify_container_extension(path: &Path) -> (ContainerWriteSupport, String) {
  let ext = path
    .extension()
    .and_then(|e| e.to_str())
    .map(|e| e.trim().to_ascii_lowercase())
    .unwrap_or_default();

  match ext.as_str() {
    "mp4" | "mov" | "m4v" | "3gp" | "3g2" => (ContainerWriteSupport::QuickTimeVideo, ext),
    "jpg" | "jpeg" | "jpe" | "tif" | "tiff" | "heic" | "heif" | "hif" | "png" | "webp" | "dng"
    | "cr2" | "cr3" | "nef" | "arw" | "orf" | "rw2" => (ContainerWriteSupport::ImageExifXmp, ext),
    _ => (ContainerWriteSupport::ReadOnlyContainer, ext),
  }
}

fn parse_first_f64_pair_from_str(s: &str) -> Option<(f64, f64, Option<f64>)> {
  let mut nums: Vec<f64> = Vec::new();
  for token in s
    .split(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
    .filter(|t| !t.is_empty())
  {
    if let Ok(v) = token.parse::<f64>() {
      if v.is_finite() {
        nums.push(v);
        if nums.len() >= 3 {
          break;
        }
      }
    }
  }
  if nums.len() >= 2 {
    let lat = nums[0];
    let lng = nums[1];
    if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lng) {
      return Some((lat, lng, nums.get(2).copied()));
    }
  }
  None
}

fn parse_json_f64(val: &serde_json::Value) -> Option<f64> {
  if let Some(n) = val.as_f64() {
    return if n.is_finite() { Some(n) } else { None };
  }
  if let Some(s) = val.as_str() {
    if let Ok(n) = s.trim().parse::<f64>() {
      return if n.is_finite() { Some(n) } else { None };
    }
  }
  None
}

fn verify_gps_with_exiftool(
  bin: &Path,
  file_path: &Path,
  expected_lat: f64,
  expected_lng: f64,
) -> (bool, Option<f64>, Option<f64>, Option<f64>, String) {
  let mut cmd = Command::new(bin);
  cmd
    .arg("-j")
    .arg("-n")
    .arg("-charset")
    .arg("filename=UTF8")
    .arg("-GPSLatitude")
    .arg("-GPSLongitude")
    .arg("-GPSAltitude")
    .arg("-QuickTime:GPSCoordinates")
    .arg("-Keys:GPSCoordinates")
    .arg("-UserData:GPSCoordinates")
    .arg("--")
    .arg(file_path);
  cmd.stdin(Stdio::null());
  cmd.stdout(Stdio::piped());
  cmd.stderr(Stdio::piped());
  apply_no_window_flags(&mut cmd);

  let out = match cmd.output() {
    Ok(o) => o,
    Err(err) => {
      return (false, None, None, None, format!("Verification read failed: {err}"));
    }
  };

  if !out.status.success() {
    let err_txt = String::from_utf8_lossy(&out.stderr).trim().to_string();
    return (
      false,
      None,
      None,
      None,
      if err_txt.is_empty() {
        "ExifTool verification read returned non-zero status".to_string()
      } else {
        err_txt
      },
    );
  }

  let json_txt = String::from_utf8_lossy(&out.stdout);
  let parsed: serde_json::Value = match serde_json::from_str(&json_txt) {
    Ok(v) => v,
    Err(err) => {
      return (false, None, None, None, format!("Verification JSON parse failed: {err}"));
    }
  };

  let Some(obj) = parsed.as_array().and_then(|arr| arr.first()).and_then(|v| v.as_object()) else {
    return (false, None, None, None, "Empty ExifTool verification payload".to_string());
  };

  let mut read_lat = obj.get("GPSLatitude").and_then(parse_json_f64);
  let mut read_lng = obj.get("GPSLongitude").and_then(parse_json_f64);
  let mut read_alt = obj.get("GPSAltitude").and_then(parse_json_f64);

  if read_lat.is_none() || read_lng.is_none() {
    for key in ["Keys:GPSCoordinates", "QuickTime:GPSCoordinates", "UserData:GPSCoordinates", "GPSCoordinates"] {
      if let Some(val) = obj.get(key) {
        if let Some(s) = val.as_str() {
          if let Some((la, ln, al)) = parse_first_f64_pair_from_str(s) {
            read_lat = Some(la);
            read_lng = Some(ln);
            if read_alt.is_none() {
              read_alt = al;
            }
            break;
          }
        }
      }
    }
  }

  match (read_lat, read_lng) {
    (Some(la), Some(ln)) => {
      let ok = (la - expected_lat).abs() <= 0.002 && (ln - expected_lng).abs() <= 0.002;
      let msg = if ok {
        "Verified written GPS tags".to_string()
      } else {
        format!(
          "Verified read-back differs ({:.5}, {:.5} vs expected {:.5}, {:.5})",
          la, ln, expected_lat, expected_lng
        )
      };
      (ok, Some(la), Some(ln), read_alt, msg)
    }
    _ => (false, read_lat, read_lng, read_alt, "GPS tags not present after write-back".to_string()),
  }
}

#[tauri::command]
pub async fn check_exiftool_sidecar() -> Result<ExifToolSidecarStatus, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let (resolved, version) = resolve_exiftool_binary();
    match resolved {
      Some((path, source)) => ExifToolSidecarStatus {
        available: true,
        source,
        binary_path: Some(path.to_string_lossy().to_string()),
        version,
        expected_sidecar_path: EXPECTED_WINDOWS_SIDECAR_REL.to_string(),
        install_hint: expected_sidecar_hint(),
      },
      None => ExifToolSidecarStatus {
        available: false,
        source: "missing".to_string(),
        binary_path: None,
        version: None,
        expected_sidecar_path: EXPECTED_WINDOWS_SIDECAR_REL.to_string(),
        install_hint: expected_sidecar_hint(),
      },
    }
  })
  .await
  .map_err(|e| format!("Failed checking ExifTool: {e}"))
}

#[tauri::command]
pub async fn write_gps_metadata(
  request: WriteGpsMetadataRequest,
) -> Result<WriteGpsMetadataResponse, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let (resolved, _) = resolve_exiftool_binary();
    let Some((exiftool_bin, _source)) = resolved else {
      let msg = format!(
        "ExifTool binary not found. {}",
        expected_sidecar_hint()
      );
      let results: Vec<WriteGpsFileResult> = request
        .items
        .iter()
        .map(|item| {
          let (_, ext) = classify_container_extension(Path::new(&item.path));
          WriteGpsFileResult {
            path: item.path.clone(),
            status: "failed".to_string(),
            container_kind: ext,
            verified: false,
            verified_lat: None,
            verified_lng: None,
            verified_alt: None,
            backup_kept: request.keep_original_backup,
            message: msg.clone(),
          }
        })
        .collect();
      return WriteGpsMetadataResponse {
        sidecar_available: false,
        binary_path: None,
        total: results.len(),
        written: 0,
        verified_count: 0,
        skipped: 0,
        failed: results.len(),
        results,
        message: msg,
      };
    };

    let mut results: Vec<WriteGpsFileResult> = Vec::with_capacity(request.items.len());
    let mut written = 0usize;
    let mut verified_count = 0usize;
    let mut skipped = 0usize;
    let mut failed = 0usize;

    for item in request.items {
      let raw_path = item.path.trim();
      if raw_path.is_empty() {
        failed += 1;
        results.push(WriteGpsFileResult {
          path: item.path,
          status: "failed".to_string(),
          container_kind: String::new(),
          verified: false,
          verified_lat: None,
          verified_lng: None,
          verified_alt: None,
          backup_kept: request.keep_original_backup,
          message: "Empty file path".to_string(),
        });
        continue;
      }

      if !item.lat.is_finite()
        || !item.lng.is_finite()
        || !(-90.0..=90.0).contains(&item.lat)
        || !(-180.0..=180.0).contains(&item.lng)
      {
        failed += 1;
        results.push(WriteGpsFileResult {
          path: item.path,
          status: "failed".to_string(),
          container_kind: String::new(),
          verified: false,
          verified_lat: None,
          verified_lng: None,
          verified_alt: None,
          backup_kept: request.keep_original_backup,
          message: "Invalid GPS coordinates (out of range)".to_string(),
        });
        continue;
      }

      let clean_alt = item
        .alt
        .filter(|a| a.is_finite() && (-1000.0..=100_000.0).contains(a));

      let target_path = normalize_win_pathbuf(PathBuf::from(raw_path));
      let (support, ext) = classify_container_extension(&target_path);

      if !target_path.is_file() {
        failed += 1;
        results.push(WriteGpsFileResult {
          path: item.path,
          status: "failed".to_string(),
          container_kind: ext,
          verified: false,
          verified_lat: None,
          verified_lng: None,
          verified_alt: None,
          backup_kept: request.keep_original_backup,
          message: "Target file does not exist or is not accessible on disk".to_string(),
        });
        continue;
      }

      if support == ContainerWriteSupport::ReadOnlyContainer {
        skipped += 1;
        results.push(WriteGpsFileResult {
          path: item.path,
          status: "skipped".to_string(),
          container_kind: ext.clone(),
          verified: false,
          verified_lat: None,
          verified_lng: None,
          verified_alt: None,
          backup_kept: request.keep_original_backup,
          message: format!(
            "Skipped '.{}': read-only / unsupported container for ExifTool GPS write-back (saved in StitchDVR cache only)",
            if ext.is_empty() { "unknown" } else { &ext }
          ),
        });
        continue;
      }

      let mut cmd = Command::new(&exiftool_bin);
      cmd.arg("-charset").arg("filename=UTF8").arg("-n");
      if !request.keep_original_backup {
        cmd.arg("-overwrite_original");
      }

      match support {
        ContainerWriteSupport::QuickTimeVideo => {
          let coord_str = match clean_alt {
            Some(alt) => format!("{:.6} {:.6} {:.2}", item.lat, item.lng, alt),
            None => format!("{:.6} {:.6}", item.lat, item.lng),
          };
          cmd
            .arg(format!("-QuickTime:GPSCoordinates={coord_str}"))
            .arg(format!("-Keys:GPSCoordinates={coord_str}"))
            .arg(format!("-UserData:GPSCoordinates={coord_str}"));
        }
        ContainerWriteSupport::ImageExifXmp => {
          let lat_ref = if item.lat >= 0.0 { "N" } else { "S" };
          let lng_ref = if item.lng >= 0.0 { "E" } else { "W" };
          cmd
            .arg(format!("-GPSLatitude={:.7}", item.lat.abs()))
            .arg(format!("-GPSLatitudeRef={lat_ref}"))
            .arg(format!("-GPSLongitude={:.7}", item.lng.abs()))
            .arg(format!("-GPSLongitudeRef={lng_ref}"))
            .arg(format!("-XMP:GPSLatitude={:.7}", item.lat))
            .arg(format!("-XMP:GPSLongitude={:.7}", item.lng));
          if let Some(alt) = clean_alt {
            let alt_ref = if alt >= 0.0 { "0" } else { "1" };
            cmd
              .arg(format!("-GPSAltitude={:.2}", alt.abs()))
              .arg(format!("-GPSAltitudeRef={alt_ref}"))
              .arg(format!("-XMP:GPSAltitude={:.2}", alt.abs()))
              .arg(format!("-XMP:GPSAltitudeRef={alt_ref}"));
          }
        }
        ContainerWriteSupport::ReadOnlyContainer => unreachable!(),
      }

      cmd.arg("--").arg(&target_path);
      cmd.stdin(Stdio::null());
      cmd.stdout(Stdio::piped());
      cmd.stderr(Stdio::piped());
      apply_no_window_flags(&mut cmd);

      let out = match cmd.output() {
        Ok(o) => o,
        Err(err) => {
          failed += 1;
          results.push(WriteGpsFileResult {
            path: item.path,
            status: "failed".to_string(),
            container_kind: ext,
            verified: false,
            verified_lat: None,
            verified_lng: None,
            verified_alt: None,
            backup_kept: request.keep_original_backup,
            message: format!("Failed launching ExifTool: {err}"),
          });
          continue;
        }
      };

      if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        failed += 1;
        results.push(WriteGpsFileResult {
          path: item.path,
          status: "failed".to_string(),
          container_kind: ext,
          verified: false,
          verified_lat: None,
          verified_lng: None,
          verified_alt: None,
          backup_kept: request.keep_original_backup,
          message: if !stderr.is_empty() {
            stderr
          } else if !stdout.is_empty() {
            stdout
          } else {
            "ExifTool write failed with non-zero exit code".to_string()
          },
        });
        continue;
      }

      written += 1;
      let (verified, v_lat, v_lng, v_alt, verify_msg) =
        verify_gps_with_exiftool(&exiftool_bin, &target_path, item.lat, item.lng);
      if verified {
        verified_count += 1;
      }

      results.push(WriteGpsFileResult {
        path: item.path,
        status: "written".to_string(),
        container_kind: ext,
        verified,
        verified_lat: v_lat,
        verified_lng: v_lng,
        verified_alt: v_alt,
        backup_kept: request.keep_original_backup,
        message: verify_msg,
      });
    }

    let summary_msg = format!(
      "ExifTool finished: {written} written ({verified_count} verified), {skipped} skipped, {failed} failed"
    );

    WriteGpsMetadataResponse {
      sidecar_available: true,
      binary_path: Some(exiftool_bin.to_string_lossy().to_string()),
      total: results.len(),
      written,
      verified_count,
      skipped,
      failed,
      results,
      message: summary_msg,
    }
  })
  .await
  .map_err(|e| format!("GPS metadata write-back failed: {e}"))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDateMetadataItem {
  pub path: String,
  /// Local timestamp formatted strictly as "YYYY:MM:DD HH:MM:SS"
  pub local_timestamp_exif: String,
  /// UTC timestamp formatted strictly as "YYYY:MM:DD HH:MM:SS"
  pub utc_timestamp_exif: String,
  /// Optional timezone offset formatted strictly as "+HH:MM" or "-HH:MM"
  pub utc_offset: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDateMetadataRequest {
  pub items: Vec<WriteDateMetadataItem>,
  pub keep_original_backup: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDateFileResult {
  pub path: String,
  pub status: String, // "written" | "skipped" | "failed"
  pub container_kind: String,
  pub verified: bool,
  pub verified_timestamp: Option<String>,
  pub backup_kept: bool,
  pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDateMetadataResponse {
  pub available: bool,
  pub binary_path: Option<String>,
  pub total: usize,
  pub written: usize,
  pub verified_count: usize,
  pub skipped: usize,
  pub failed: usize,
  pub results: Vec<WriteDateFileResult>,
  pub message: String,
}

fn is_valid_exif_timestamp(s: &str) -> bool {
  let b = s.as_bytes();
  if b.len() != 19 {
    return false;
  }
  let digit_positions = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18];
  if !digit_positions.iter().all(|&i| b[i].is_ascii_digit()) {
    return false;
  }
  b[4] == b':' && b[7] == b':' && b[10] == b' ' && b[13] == b':' && b[16] == b':'
}

fn is_valid_utc_offset(s: &str) -> bool {
  let b = s.as_bytes();
  if b.len() != 6 {
    return false;
  }
  (b[0] == b'+' || b[0] == b'-')
    && b[1].is_ascii_digit()
    && b[2].is_ascii_digit()
    && b[3] == b':'
    && b[4].is_ascii_digit()
    && b[5].is_ascii_digit()
}

struct ExifToolOutput {
  success: bool,
  stdout: String,
  stderr: String,
}

const DONE_MARK: &str = "=stitch-done:";

/// One ExifTool process that handles many files. Starting it takes longer than most of the work.
struct ExifToolSession {
  child: Child,
  stdin: ChildStdin,
  stdout: Receiver<String>,
  stderr: Receiver<String>,
}

fn read_lines(source: impl Read + Send + 'static) -> Receiver<String> {
  let (tx, rx) = channel();
  std::thread::spawn(move || {
    let mut reader = BufReader::new(source);
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line).is_ok_and(|n| n > 0) {
      if tx.send(String::from_utf8_lossy(&line).trim_end().to_string()).is_err() {
        break;
      }
      line.clear();
    }
  });
  rx
}

impl ExifToolSession {
  fn start(bin: &Path) -> std::io::Result<Self> {
    let mut cmd = Command::new(bin);
    cmd.args(["-stay_open", "True", "-@", "-"]);
    cmd.stdin(Stdio::piped());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    apply_no_window_flags(&mut cmd);
    let mut child = cmd.spawn()?;
    let missing = || std::io::Error::other("ExifTool has no pipes");
    Ok(Self {
      stdin: child.stdin.take().ok_or_else(missing)?,
      stdout: read_lines(child.stdout.take().ok_or_else(missing)?),
      stderr: read_lines(child.stderr.take().ok_or_else(missing)?),
      child,
    })
  }

  fn run(&mut self, args: &[String]) -> std::io::Result<ExifToolOutput> {
    let mut script = args.join("\n");
    script.push_str(&format!("\n-echo4\n{DONE_MARK}${{status}}\n-execute\n"));
    self.stdin.write_all(script.as_bytes())?;
    self.stdin.flush()?;

    let stopped = |_| std::io::Error::other("ExifTool stopped unexpectedly");
    let mut stdout = Vec::new();
    loop {
      let line = self.stdout.recv().map_err(stopped)?;
      if line == "{ready}" {
        break;
      }
      stdout.push(line);
    }
    let mut stderr = Vec::new();
    let status = loop {
      let line = self.stderr.recv().map_err(stopped)?;
      if let Some(status) = line.strip_prefix(DONE_MARK) {
        break status.to_string();
      }
      stderr.push(line);
    };
    Ok(ExifToolOutput {
      success: status == "0",
      stdout: stdout.join("\n"),
      stderr: stderr.join("\n"),
    })
  }
}

impl Drop for ExifToolSession {
  fn drop(&mut self) {
    let _ = self.stdin.write_all(b"-stay_open\nFalse\n");
    let _ = self.stdin.flush();
    let deadline = Instant::now() + Duration::from_secs(3);
    while matches!(self.child.try_wait(), Ok(None)) {
      if Instant::now() > deadline {
        let _ = self.child.kill();
        let _ = self.child.wait();
        break;
      }
      std::thread::sleep(Duration::from_millis(20));
    }
  }
}

/// Finds and starts ExifTool the first time a file needs it.
#[derive(Default)]
struct LazyExifTool {
  bin: Option<PathBuf>,
  is_missing: bool,
  session: Option<ExifToolSession>,
}

impl LazyExifTool {
  fn run(&mut self, args: &[String]) -> Result<ExifToolOutput, String> {
    if self.bin.is_none() && !self.is_missing {
      self.bin = resolve_exiftool_binary().0.map(|(path, _)| path);
      self.is_missing = self.bin.is_none();
    }
    let Some(bin) = &self.bin else {
      return Err(format!("ExifTool binary not found. {}", expected_sidecar_hint()));
    };
    if self.session.is_none() {
      self.session = Some(
        ExifToolSession::start(bin).map_err(|err| format!("Failed launching ExifTool: {err}"))?,
      );
    }
    let result = self.session.as_mut().unwrap().run(args);
    if result.is_err() {
      self.session = None;
    }
    result.map_err(|err| format!("ExifTool failed: {err}"))
  }
}

const DATE_TAGS: [&str; 4] = ["CreationDate", "DateTimeOriginal", "CreateDate", "ModifyDate"];

fn verify_date_with_exiftool(
  exiftool: &mut LazyExifTool,
  file_arg: &str,
  expected_local: &str,
  expected_utc: &str,
) -> (bool, Option<String>, String) {
  let mut args: Vec<String> = ["-j", "-charset", "filename=UTF8"].map(String::from).to_vec();
  args.extend(DATE_TAGS.iter().map(|tag| format!("-{tag}")));
  args.push(file_arg.to_string());
  let out = match exiftool.run(&args) {
    Ok(out) if out.success => out,
    Ok(out) => return (false, None, format!("Verification read failed: {}", out.stderr)),
    Err(err) => return (false, None, err),
  };
  let parsed: serde_json::Value = match serde_json::from_str(&out.stdout) {
    Ok(v) => v,
    Err(err) => return (false, None, format!("Verification JSON parse failed: {err}")),
  };
  let found: Vec<&str> = DATE_TAGS
    .iter()
    .filter_map(|tag| parsed.get(0)?.get(tag)?.as_str())
    .map(str::trim)
    .collect();
  if let Some(date) = found
    .iter()
    .find(|date| date.starts_with(expected_local) || date.starts_with(expected_utc))
  {
    return (true, Some(date.to_string()), "Verified written timestamp tags".to_string());
  }
  match found.first() {
    Some(date) => (
      false,
      Some(date.to_string()),
      format!("Verified read-back differs ({date})"),
    ),
    None => (false, None, "Timestamp tags not present after write-back".to_string()),
  }
}

/// The name ExifTool gives its backups.
fn original_backup_path(path: &Path) -> PathBuf {
  let mut name = path.as_os_str().to_owned();
  name.push("_original");
  PathBuf::from(name)
}

/// Like ExifTool, keeps a backup that is already there.
fn copy_original_backup(path: &Path) -> std::io::Result<()> {
  let backup = original_backup_path(path);
  if backup.exists() {
    return Ok(());
  }
  let mut partial = backup.as_os_str().to_owned();
  partial.push("_tmp");
  let partial = PathBuf::from(partial);
  std::fs::copy(path, &partial)
    .and_then(|_| std::fs::rename(&partial, &backup))
    .inspect_err(|_| {
      let _ = std::fs::remove_file(&partial);
    })
}

fn date_write_args(
  support: ContainerWriteSupport,
  local_ts: &str,
  utc_ts: &str,
  offset: Option<&str>,
) -> Vec<String> {
  let local_with_offset = format!("{local_ts}{}", offset.unwrap_or(""));
  if support == ContainerWriteSupport::QuickTimeVideo {
    let mut args: Vec<String> = [
      "CreateDate",
      "ModifyDate",
      "TrackCreateDate",
      "TrackModifyDate",
      "MediaCreateDate",
      "MediaModifyDate",
    ]
    .iter()
    .map(|tag| format!("-QuickTime:{tag}={utc_ts}"))
    .collect();
    args.push(format!("-Keys:CreationDate={local_with_offset}"));
    args.push(format!("-UserData:DateTimeOriginal={local_with_offset}"));
    return args;
  }
  let mut args = vec![
    format!("-DateTimeOriginal={local_ts}"),
    format!("-CreateDate={local_ts}"),
    format!("-ModifyDate={local_ts}"),
    format!("-XMP:DateCreated={local_with_offset}"),
  ];
  if let Some(off) = offset {
    args.push(format!("-OffsetTimeOriginal={off}"));
    args.push(format!("-OffsetTimeDigitized={off}"));
    args.push(format!("-OffsetTime={off}"));
  }
  args
}

fn write_date_to_file(
  item: WriteDateMetadataItem,
  keep_original_backup: bool,
  exiftool: &mut LazyExifTool,
) -> WriteDateFileResult {
  let mut result = WriteDateFileResult {
    path: item.path.clone(),
    status: "failed".to_string(),
    container_kind: String::new(),
    verified: false,
    verified_timestamp: None,
    backup_kept: keep_original_backup,
    message: String::new(),
  };
  let raw_path = item.path.trim();
  let local_ts = item.local_timestamp_exif.trim();
  let utc_ts = item.utc_timestamp_exif.trim();
  let offset = item.utc_offset.as_deref().map(str::trim).filter(|s| !s.is_empty());

  if raw_path.is_empty() {
    result.message = "Empty file path".to_string();
    return result;
  }
  if !is_valid_exif_timestamp(local_ts)
    || !is_valid_exif_timestamp(utc_ts)
    || offset.is_some_and(|o| !is_valid_utc_offset(o))
  {
    result.message = "Invalid timestamp format".to_string();
    return result;
  }

  let target_path = normalize_win_pathbuf(PathBuf::from(raw_path));
  let (support, ext) = classify_container_extension(&target_path);
  result.container_kind = ext.clone();
  if !target_path.is_file() {
    result.message = "Target file does not exist or is not accessible on disk".to_string();
    return result;
  }
  if support == ContainerWriteSupport::ReadOnlyContainer {
    result.status = "skipped".to_string();
    result.message = format!(
      "Skipped '.{}': read-only / unsupported container for ExifTool date write-back (saved in StitchDVR only)",
      if ext.is_empty() { "unknown" } else { &ext }
    );
    return result;
  }

  if support == ContainerWriteSupport::QuickTimeVideo
    && let Some(unix_secs) = unix_secs_from_exif(utc_ts)
  {
    let backup = || {
      if keep_original_backup {
        copy_original_backup(&target_path)
      } else {
        Ok(())
      }
    };
    match patch_dates(&target_path, unix_secs, local_ts, offset, backup) {
      Ok(()) => {
        result.status = "written".to_string();
        result.verified = true;
        result.verified_timestamp = Some(utc_ts.to_string());
        result.message = "Changed the dates in place and read them back".to_string();
        return result;
      }
      Err(PatchError::Unsupported(reason)) => {
        log::info!("Date write uses ExifTool: {reason}");
      }
      Err(PatchError::Io(err)) => {
        result.message = format!("Could not write to the file: {err}");
        return result;
      }
    }
  }

  let file_arg = target_path.to_string_lossy().to_string();
  // ExifTool gets its arguments one per line.
  if file_arg.contains(['\n', '\r']) || !target_path.is_absolute() {
    result.message = "Unsupported file path".to_string();
    return result;
  }
  let mut args: Vec<String> = ["-charset", "filename=UTF8"].map(String::from).to_vec();
  if !keep_original_backup {
    args.push("-overwrite_original".to_string());
  }
  args.extend(date_write_args(support, local_ts, utc_ts, offset));
  args.push(file_arg.clone());
  match exiftool.run(&args) {
    Ok(out) if out.success => {}
    Ok(out) => {
      let reason = [out.stderr.trim(), out.stdout.trim()].into_iter().find(|s| !s.is_empty());
      result.message = reason.unwrap_or("ExifTool date write failed").to_string();
      return result;
    }
    Err(err) => {
      result.message = err;
      return result;
    }
  }
  result.status = "written".to_string();
  (result.verified, result.verified_timestamp, result.message) =
    verify_date_with_exiftool(exiftool, &file_arg, local_ts, utc_ts);
  result
}

fn write_dates(
  request: WriteDateMetadataRequest,
  mut on_file_done: impl FnMut(usize),
) -> WriteDateMetadataResponse {
  let mut exiftool = LazyExifTool::default();
  let mut results: Vec<WriteDateFileResult> = Vec::with_capacity(request.items.len());
  for item in request.items {
    results.push(write_date_to_file(item, request.keep_original_backup, &mut exiftool));
    on_file_done(results.len());
  }

  let count = |status: &str| results.iter().filter(|r| r.status == status).count();
  let (written, skipped, failed) = (count("written"), count("skipped"), count("failed"));
  let verified_count = results.iter().filter(|r| r.verified).count();
  let message = if exiftool.is_missing && written == 0 {
    format!("ExifTool binary not found. {}", expected_sidecar_hint())
  } else {
    format!(
      "Date write finished: {written} written ({verified_count} verified), {skipped} skipped, {failed} failed"
    )
  };
  WriteDateMetadataResponse {
    available: !exiftool.is_missing || written > 0,
    binary_path: exiftool.bin.as_ref().map(|p| p.to_string_lossy().to_string()),
    total: results.len(),
    written,
    verified_count,
    skipped,
    failed,
    results,
    message,
  }
}

/// `on_progress` receives the number of files done so far, after each file.
#[tauri::command]
pub async fn write_date_metadata(
  request: WriteDateMetadataRequest,
  on_progress: Channel<usize>,
) -> Result<WriteDateMetadataResponse, String> {
  tauri::async_runtime::spawn_blocking(move || {
    write_dates(request, |done| {
      let _ = on_progress.send(done);
    })
  })
  .await
  .map_err(|e| format!("Date metadata write-back failed: {e}"))
}

#[cfg(test)]
mod tests {
  use super::*;

  /// Changes the dates of the files in STITCH_DATE_TEST_DIR. Needs ExifTool on the path.
  #[test]
  #[ignore]
  fn writes_dates_to_real_files() {
    let dir = PathBuf::from(std::env::var("STITCH_DATE_TEST_DIR").unwrap());
    let mut paths: Vec<PathBuf> =
      std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().path()).collect();
    paths.sort();
    let items = paths
      .iter()
      .map(|p| WriteDateMetadataItem {
        path: p.to_string_lossy().to_string(),
        local_timestamp_exif: "2024:02:29 08:45:13".to_string(),
        utc_timestamp_exif: "2024:02:29 15:45:13".to_string(),
        utc_offset: Some("-07:00".to_string()),
      })
      .collect();
    let keep_original_backup = std::env::var("STITCH_DATE_TEST_BACKUP").is_ok();
    let mut progress = Vec::new();
    let started = Instant::now();
    let request = WriteDateMetadataRequest { items, keep_original_backup };
    let response = write_dates(request, |done| progress.push(done));
    println!("{:?} for {} files: {}", started.elapsed(), paths.len(), response.message);
    for r in &response.results {
      println!("{} {} {} {}", r.path, r.status, r.verified, r.message);
    }
    assert_eq!(progress, (1..=paths.len()).collect::<Vec<_>>());
  }
}
