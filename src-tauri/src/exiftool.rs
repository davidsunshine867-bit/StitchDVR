use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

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
      "Place ExifTool executable at '{}' to bundle the sidecar, or install 'exiftool' on PATH.",
      EXPECTED_WINDOWS_SIDECAR_REL
    )
  } else {
    "Place ExifTool target-triple binary inside 'src-tauri/binaries/' or install 'exiftool' on PATH.".to_string()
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
  .map_err(|e| format!("Failed checking ExifTool sidecar: {e}"))
}

#[tauri::command]
pub async fn write_gps_metadata(
  request: WriteGpsMetadataRequest,
) -> Result<WriteGpsMetadataResponse, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let (resolved, _) = resolve_exiftool_binary();
    let Some((exiftool_bin, _source)) = resolved else {
      let msg = format!(
        "ExifTool sidecar binary not found. {}",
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
