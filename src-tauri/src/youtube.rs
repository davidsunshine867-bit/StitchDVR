use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

#[derive(Clone)]
struct YouTubeProxyTarget {
  upstream_url: String,
  user_agent: Option<String>,
  referer: Option<String>,
  mime_type: String,
  created_at: Instant,
}

static YT_PROXY_PORT: OnceLock<u16> = OnceLock::new();
static YT_PROXY_TARGETS: OnceLock<Mutex<HashMap<String, YouTubeProxyTarget>>> = OnceLock::new();
static YT_TOKEN_SEQ: AtomicU64 = AtomicU64::new(1);

fn proxy_targets() -> &'static Mutex<HashMap<String, YouTubeProxyTarget>> {
  YT_PROXY_TARGETS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn apply_no_window_flags_yt(cmd: &mut Command) {
  #[cfg(target_os = "windows")]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000);
  }
  #[cfg(not(target_os = "windows"))]
  {
    let _ = cmd;
  }
}

fn is_valid_youtube_id(id: &str) -> bool {
  id.len() == 11
    && id
      .bytes()
      .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn extract_url_host(url: &str) -> Option<String> {
  let trimmed = url.trim();
  let rest = trimmed
    .strip_prefix("https://")
    .or_else(|| trimmed.strip_prefix("http://"))?;
  let authority = rest.split(['/', '?', '#']).next()?;
  if authority.is_empty() || authority.contains('@') {
    return None;
  }
  let host = authority.split(':').next()?.trim().to_ascii_lowercase();
  if host.is_empty() {
    None
  } else {
    Some(host)
  }
}

fn validate_youtube_page_url(raw: &str) -> Result<String, String> {
  let trimmed = raw.trim();
  if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
    return Err("Invalid YouTube URL.".to_string());
  }
  let Some(host) = extract_url_host(trimmed) else {
    return Err("URL must begin with https:// or http://.".to_string());
  };
  let allowed = matches!(
    host.as_str(),
    "youtube.com"
      | "www.youtube.com"
      | "m.youtube.com"
      | "music.youtube.com"
      | "youtu.be"
      | "www.youtu.be"
      | "youtube-nocookie.com"
      | "www.youtube-nocookie.com"
  );
  if !allowed {
    return Err("Only youtube.com or youtu.be URLs are permitted.".to_string());
  }
  Ok(trimmed.to_string())
}

fn is_allowed_googlevideo_url(raw: &str) -> bool {
  let trimmed = raw.trim();
  if !trimmed.starts_with("https://") {
    return false;
  }
  let Some(host) = extract_url_host(trimmed) else {
    return false;
  };
  host == "googlevideo.com" || host.ends_with(".googlevideo.com")
}

fn normalize_max_resolution(max_resolution: Option<u32>) -> u32 {
  match max_resolution.unwrap_or(1080) {
    0..=720 => 720,
    721..=1080 => 1080,
    1081..=1440 => 1440,
    _ => 2160,
  }
}

pub fn youtube_bin_dir() -> PathBuf {
  #[cfg(target_os = "windows")]
  {
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
      return PathBuf::from(local).join("StitchDVR").join("bin");
    }
  }
  #[cfg(not(target_os = "windows"))]
  {
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
      return PathBuf::from(xdg).join("StitchDVR").join("bin");
    }
    if let Some(home) = std::env::var_os("HOME") {
      return PathBuf::from(home)
        .join(".local")
        .join("share")
        .join("StitchDVR")
        .join("bin");
    }
  }
  std::env::temp_dir().join("StitchDVR").join("bin")
}

pub fn youtube_cache_dir() -> PathBuf {
  std::env::temp_dir().join("stitchdvr-youtube-cache")
}

fn find_ytdlp_binary() -> Option<PathBuf> {
  let names: &[&str] = if cfg!(target_os = "windows") {
    &[
      "yt-dlp.exe",
      "yt-dlp-x86_64-pc-windows-msvc.exe",
      "yt-dlp",
    ]
  } else {
    &["yt-dlp", "yt-dlp_macos", "yt-dlp_linux"]
  };

  let mut exe_candidates: Vec<PathBuf> = Vec::new();
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      for name in names {
        exe_candidates.push(dir.join(name));
        exe_candidates.push(dir.join("binaries").join(name));
        exe_candidates.push(dir.join("resources").join(name));
        exe_candidates.push(dir.join("resources").join("binaries").join(name));
      }
    }
  }

  let app_bin = youtube_bin_dir();
  let mut user_candidates: Vec<PathBuf> = Vec::new();
  let mut dev_and_path_candidates: Vec<PathBuf> = Vec::new();
  for name in names {
    user_candidates.push(app_bin.join(name));
    dev_and_path_candidates.push(PathBuf::from("src-tauri/binaries").join(name));
    dev_and_path_candidates.push(PathBuf::from("binaries").join(name));
  }

  if let Some(path_var) = std::env::var_os("PATH") {
    for dir in std::env::split_paths(&path_var) {
      for name in names {
        dev_and_path_candidates.push(dir.join(name));
      }
    }
  }

  let exe_found = exe_candidates.into_iter().find(|p| p.is_file());
  let user_found = user_candidates.into_iter().find(|p| p.is_file());

  if let (Some(exe_p), Some(user_p)) = (&exe_found, &user_found) {
    let exe_mtime = fs::metadata(exe_p).and_then(|m| m.modified()).ok();
    let user_mtime = fs::metadata(user_p).and_then(|m| m.modified()).ok();
    if let (Some(et), Some(ut)) = (exe_mtime, user_mtime) {
      if ut > et {
        return user_found;
      }
    }
    return exe_found;
  }

  if exe_found.is_some() {
    return exe_found;
  }
  if user_found.is_some() {
    return user_found;
  }

  dev_and_path_candidates.into_iter().find(|p| p.is_file())
}

fn read_ytdlp_version(bin: &Path) -> Option<String> {
  let mut cmd = Command::new(bin);
  cmd
    .arg("--version")
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
  apply_no_window_flags_yt(&mut cmd);
  let out = cmd.output().ok()?;
  if !out.status.success() {
    return None;
  }
  let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
  if v.is_empty() { None } else { Some(v) }
}

fn cors_headers() -> Vec<tiny_http::Header> {
  let mut list = Vec::new();
  let pairs = [
    ("Access-Control-Allow-Origin", "*"),
    ("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"),
    ("Access-Control-Allow-Headers", "Range, Content-Type, Accept"),
    (
      "Access-Control-Expose-Headers",
      "Content-Length, Content-Range, Accept-Ranges, Content-Type",
    ),
    ("Cache-Control", "no-store"),
  ];
  for (k, v) in pairs {
    if let Ok(h) = tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
      list.push(h);
    }
  }
  list
}

fn add_header(headers: &mut Vec<tiny_http::Header>, name: &str, value: &str) {
  if let Ok(h) = tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()) {
    headers.push(h);
  }
}

fn respond_text(request: tiny_http::Request, status_code: u16, body: &str) {
  let mut headers = cors_headers();
  add_header(&mut headers, "Content-Type", "text/plain; charset=utf-8");
  let bytes = body.as_bytes().to_vec();
  let len = bytes.len();
  let resp = tiny_http::Response::new(
    tiny_http::StatusCode(status_code),
    headers,
    std::io::Cursor::new(bytes),
    Some(len),
    None,
  );
  let _ = request.respond(resp);
}

fn handle_proxy_request(request: tiny_http::Request) {
  if *request.method() == tiny_http::Method::Options {
    let resp = tiny_http::Response::new(
      tiny_http::StatusCode(204),
      cors_headers(),
      std::io::empty(),
      Some(0),
      None,
    );
    let _ = request.respond(resp);
    return;
  }

  let is_head = *request.method() == tiny_http::Method::Head;
  if !is_head && *request.method() != tiny_http::Method::Get {
    respond_text(request, 405, "Method Not Allowed");
    return;
  }

  let raw_url = request.url().to_string();
  let path_only = raw_url.split('?').next().unwrap_or(&raw_url);
  let token = match path_only.strip_prefix("/yt-stream/") {
    Some(t) if !t.is_empty() && !t.contains('/') => t.to_string(),
    _ => {
      respond_text(request, 404, "Not Found");
      return;
    }
  };

  let target = {
    let Ok(map) = proxy_targets().lock() else {
      respond_text(request, 500, "Proxy Lock Error");
      return;
    };
    map.get(&token).cloned()
  };

  let Some(target) = target else {
    respond_text(request, 404, "Stream Token Expired or Unknown");
    return;
  };

  if !is_allowed_googlevideo_url(&target.upstream_url) {
    respond_text(request, 403, "Forbidden Upstream Host");
    return;
  }

  let client_range = request
    .headers()
    .iter()
    .find(|h| h.field.equiv("Range"))
    .map(|h| h.value.as_str().to_string());

  let agent = ureq::AgentBuilder::new()
    .timeout_connect(Duration::from_secs(12))
    .timeout_read(Duration::from_secs(30))
    .build();

  let mut up_req = if is_head {
    agent.request("HEAD", &target.upstream_url)
  } else {
    agent.get(&target.upstream_url)
  };

  if let Some(ref ua) = target.user_agent {
    up_req = up_req.set("User-Agent", ua);
  }
  if let Some(ref rf) = target.referer {
    up_req = up_req.set("Referer", rf);
  }
  if let Some(ref range_hdr) = client_range {
    up_req = up_req.set("Range", range_hdr);
  }

  let up_resp = match up_req.call() {
    Ok(r) => r,
    Err(ureq::Error::Status(_code, r)) => r,
    Err(err) => {
      respond_text(request, 502, &format!("Upstream fetch error: {err}"));
      return;
    }
  };

  let status = up_resp.status();
  let ct = up_resp
    .header("Content-Type")
    .unwrap_or(&target.mime_type)
    .to_string();
  let content_range = up_resp.header("Content-Range").map(|s| s.to_string());
  let accept_ranges = up_resp
    .header("Accept-Ranges")
    .unwrap_or("bytes")
    .to_string();
  let content_len = up_resp
    .header("Content-Length")
    .and_then(|s| s.parse::<usize>().ok());

  let mut headers = cors_headers();
  add_header(&mut headers, "Content-Type", &ct);
  add_header(&mut headers, "Accept-Ranges", &accept_ranges);
  if let Some(ref cr) = content_range {
    add_header(&mut headers, "Content-Range", cr);
  }

  if is_head {
    if let Some(cl) = content_len {
      add_header(&mut headers, "Content-Length", &cl.to_string());
    }
    let resp = tiny_http::Response::new(
      tiny_http::StatusCode(status),
      headers,
      std::io::empty(),
      Some(0),
      None,
    );
    let _ = request.respond(resp);
    return;
  }

  let reader = up_resp.into_reader();
  let resp = tiny_http::Response::new(
    tiny_http::StatusCode(status),
    headers,
    reader,
    content_len,
    None,
  );
  let _ = request.respond(resp);
}

pub fn start_youtube_proxy_server() -> Option<u16> {
  if let Some(&port) = YT_PROXY_PORT.get() {
    return Some(port);
  }
  let server = match tiny_http::Server::http("127.0.0.1:0") {
    Ok(s) => s,
    Err(err) => {
      log::warn!("[YouTube Proxy] Failed to bind 127.0.0.1:0: {err}");
      return None;
    }
  };
  let port = server.server_addr().to_ip()?.port();
  let _ = YT_PROXY_PORT.set(port);

  std::thread::spawn(move || {
    for request in server.incoming_requests() {
      std::thread::spawn(move || {
        handle_proxy_request(request);
      });
    }
  });

  Some(port)
}

fn register_proxy_target(target: YouTubeProxyTarget) -> Result<String, String> {
  let port = start_youtube_proxy_server()
    .ok_or_else(|| "Local YouTube HTTP Range proxy server failed to start.".to_string())?;
  let seq = YT_TOKEN_SEQ.fetch_add(1, Ordering::SeqCst);
  let nanos = std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_nanos())
    .unwrap_or(0);
  let token = format!("yt_{:x}_{:x}_{:x}", std::process::id(), nanos, seq);

  let mut map = proxy_targets()
    .lock()
    .map_err(|_| "Proxy target registry lock poisoned.".to_string())?;

  // Evict expired tokens older than 6 hours so memory never grows unbounded
  let max_age = Duration::from_secs(6 * 3600);
  map.retain(|_, entry| entry.created_at.elapsed() < max_age);
  map.insert(token.clone(), target);

  Ok(format!("http://127.0.0.1:{port}/yt-stream/{token}"))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeBinaryStatus {
  pub available: bool,
  pub binary_path: Option<String>,
  pub version: Option<String>,
  pub proxy_port: Option<u16>,
  pub cache_dir: Option<String>,
  pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeBinaryActionResult {
  pub ok: bool,
  pub message: String,
  pub binary_path: Option<String>,
  pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeSearchResult {
  pub video_id: String,
  pub url: String,
  pub title: String,
  pub channel_name: String,
  pub duration_sec: f64,
  pub thumbnail_url: String,
  pub published_at: Option<String>,
  pub view_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubePlaylistEntryPayload {
  pub video_id: String,
  pub url: String,
  pub title: String,
  pub channel_name: String,
  pub duration_sec: f64,
  pub thumbnail_url: String,
  pub published_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubePlaylistResponse {
  pub title: String,
  pub items: Vec<YouTubePlaylistEntryPayload>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeChapterPayload {
  pub title: String,
  pub start_sec: f64,
  pub end_sec: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeResolvedStreamPayload {
  pub video_id: String,
  pub proxy_url: String,
  pub audio_proxy_url: Option<String>,
  pub title: String,
  pub channel_name: String,
  pub duration_sec: f64,
  pub thumbnail_url: String,
  pub width: Option<u32>,
  pub height: Option<u32>,
  pub fps: Option<f64>,
  pub mime_type: Option<String>,
  pub audio_mime_type: Option<String>,
  pub chapters: Vec<YouTubeChapterPayload>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeFetchedSubtitleTrack {
  pub id: String,
  pub language: String,
  pub label: String,
  pub vtt_content: String,
  pub is_auto_generated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeCacheStatusResult {
  pub video_id: String,
  pub cached: bool,
  pub local_path: Option<String>,
  pub size_bytes: u64,
}

fn pick_thumbnail(val: &Value, video_id: &str) -> String {
  if let Some(s) = val.get("thumbnail").and_then(|v| v.as_str()) {
    if s.starts_with("https://") {
      return s.to_string();
    }
  }
  if let Some(arr) = val.get("thumbnails").and_then(|v| v.as_array()) {
    for item in arr.iter().rev() {
      if let Some(u) = item.get("url").and_then(|v| v.as_str()) {
        if u.starts_with("https://") {
          return u.to_string();
        }
      }
    }
  }
  format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")
}

fn pick_channel_name(val: &Value, fallback: Option<&str>) -> String {
  for key in ["channel", "uploader", "playlist_uploader", "creator"] {
    if let Some(s) = val.get(key).and_then(|v| v.as_str()) {
      let trimmed = s.trim();
      if !trimmed.is_empty() {
        return trimmed.to_string();
      }
    }
  }
  fallback.unwrap_or("YouTube").to_string()
}

fn parse_entry_to_playlist_item(
  val: &Value,
  fallback_channel: Option<&str>,
) -> Option<YouTubePlaylistEntryPayload> {
  let id = val.get("id").and_then(|v| v.as_str())?.trim();
  if !is_valid_youtube_id(id) {
    return None;
  }
  let raw_title = val
    .get("title")
    .and_then(|v| v.as_str())
    .unwrap_or(id)
    .trim();
  if matches!(
    raw_title,
    "[Private video]" | "[Deleted video]" | "[Unavailable video]"
  ) {
    return None;
  }
  let duration_sec = val
    .get("duration")
    .and_then(|v| v.as_f64())
    .filter(|d| d.is_finite() && *d >= 0.0)
    .unwrap_or(0.0);
  let published_at = val
    .get("upload_date")
    .and_then(|v| v.as_str())
    .map(|s| s.to_string());

  Some(YouTubePlaylistEntryPayload {
    video_id: id.to_string(),
    url: format!("https://www.youtube.com/watch?v={id}"),
    title: if raw_title.is_empty() {
      id.to_string()
    } else {
      raw_title.to_string()
    },
    channel_name: pick_channel_name(val, fallback_channel),
    duration_sec,
    thumbnail_url: pick_thumbnail(val, id),
    published_at,
  })
}

fn collect_playlist_entries_recursive(
  node: &Value,
  fallback_channel: Option<&str>,
  depth: u8,
  seen: &mut HashSet<String>,
  out: &mut Vec<YouTubePlaylistEntryPayload>,
) {
  if depth > 2 {
    return;
  }
  if let Some(entries) = node.get("entries").and_then(|v| v.as_array()) {
    for entry in entries {
      if entry.get("entries").is_some() {
        collect_playlist_entries_recursive(entry, fallback_channel, depth + 1, seen, out);
      } else if let Some(item) = parse_entry_to_playlist_item(entry, fallback_channel) {
        if seen.insert(item.video_id.clone()) {
          out.push(item);
        }
      }
    }
  } else if let Some(item) = parse_entry_to_playlist_item(node, fallback_channel) {
    if seen.insert(item.video_id.clone()) {
      out.push(item);
    }
  }
}

#[tauri::command]
pub async fn yt_check_status() -> Result<YouTubeBinaryStatus, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let proxy_port = start_youtube_proxy_server();
    let cache_dir = Some(youtube_cache_dir().to_string_lossy().to_string());
    if let Some(bin) = find_ytdlp_binary() {
      let version = read_ytdlp_version(&bin);
      YouTubeBinaryStatus {
        available: true,
        binary_path: Some(bin.to_string_lossy().to_string()),
        version,
        proxy_port,
        cache_dir,
        error: None,
      }
    } else {
      YouTubeBinaryStatus {
        available: false,
        binary_path: None,
        version: None,
        proxy_port,
        cache_dir,
        error: Some("yt-dlp executable was not found in app bin or system PATH.".to_string()),
      }
    }
  })
  .await
  .map_err(|e| format!("yt_check_status task failed: {e}"))
}

#[tauri::command]
pub async fn yt_update_binary() -> Result<YouTubeBinaryActionResult, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let Some(mut bin) = find_ytdlp_binary() else {
      return YouTubeBinaryActionResult {
        ok: false,
        message: "yt-dlp is not installed yet. Click 'Download yt-dlp' first.".to_string(),
        binary_path: None,
        version: None,
      };
    };

    let run_self_update = |target_bin: &Path| {
      let mut cmd = Command::new(target_bin);
      cmd
        .arg("-U")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
      apply_no_window_flags_yt(&mut cmd);
      cmd.output()
    };

    let mut out_res = run_self_update(&bin);

    // If the bundled sidecar sits inside a read-only folder (e.g. Program Files), copy it to
    // the user-writable StitchDVR bin folder and run self-update there cleanly.
    let needs_writable_copy = match &out_res {
      Ok(out) => !out.status.success(),
      Err(_) => true,
    };
    let app_bin_dir = youtube_bin_dir();
    if needs_writable_copy && !bin.starts_with(&app_bin_dir) {
      let file_name = if cfg!(target_os = "windows") {
        "yt-dlp.exe"
      } else {
        "yt-dlp"
      };
      let writable_dest = app_bin_dir.join(file_name);
      if fs::create_dir_all(&app_bin_dir).is_ok() && fs::copy(&bin, &writable_dest).is_ok() {
        bin = writable_dest;
        out_res = run_self_update(&bin);
      }
    }

    match out_res {
      Ok(out) => {
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let combined = if stderr.is_empty() {
          stdout
        } else if stdout.is_empty() {
          stderr
        } else {
          format!("{stdout}\n{stderr}")
        };
        let version = read_ytdlp_version(&bin);
        YouTubeBinaryActionResult {
          ok: out.status.success(),
          message: if combined.is_empty() {
            "yt-dlp update check completed.".to_string()
          } else {
            combined
          },
          binary_path: Some(bin.to_string_lossy().to_string()),
          version,
        }
      }
      Err(err) => YouTubeBinaryActionResult {
        ok: false,
        message: format!("Failed to run yt-dlp -U: {err}"),
        binary_path: Some(bin.to_string_lossy().to_string()),
        version: None,
      },
    }
  })
  .await
  .map_err(|e| format!("yt_update_binary task failed: {e}"))
}

#[tauri::command]
pub async fn yt_install_binary() -> Result<YouTubeBinaryActionResult, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let (download_url, file_name) = if cfg!(target_os = "windows") {
      (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
        "yt-dlp.exe",
      )
    } else if cfg!(target_os = "macos") {
      (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos",
        "yt-dlp",
      )
    } else {
      (
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
        "yt-dlp",
      )
    };

    let bin_dir = youtube_bin_dir();
    if let Err(err) = fs::create_dir_all(&bin_dir) {
      return YouTubeBinaryActionResult {
        ok: false,
        message: format!("Failed to create bin folder: {err}"),
        binary_path: None,
        version: None,
      };
    }

    let dest = bin_dir.join(file_name);
    let temp_dest = bin_dir.join(format!("{file_name}.download"));

    let agent = ureq::AgentBuilder::new()
      .timeout_connect(Duration::from_secs(20))
      .timeout_read(Duration::from_secs(120))
      .build();

    let resp = match agent.get(download_url).call() {
      Ok(r) => r,
      Err(err) => {
        return YouTubeBinaryActionResult {
          ok: false,
          message: format!("Failed to download yt-dlp from GitHub: {err}"),
          binary_path: None,
          version: None,
        };
      }
    };

    {
      let mut reader = resp.into_reader();
      let mut out_file = match fs::File::create(&temp_dest) {
        Ok(f) => f,
        Err(err) => {
          return YouTubeBinaryActionResult {
            ok: false,
            message: format!("Failed to write yt-dlp file: {err}"),
            binary_path: None,
            version: None,
          };
        }
      };
      if let Err(err) = std::io::copy(&mut reader, &mut out_file) {
        let _ = fs::remove_file(&temp_dest);
        return YouTubeBinaryActionResult {
          ok: false,
          message: format!("Download interrupted: {err}"),
          binary_path: None,
          version: None,
        };
      }
    }

    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      if let Ok(meta) = fs::metadata(&temp_dest) {
        let mut perms = meta.permissions();
        perms.set_mode(0o755);
        let _ = fs::set_permissions(&temp_dest, perms);
      }
    }

    if let Err(err) = fs::rename(&temp_dest, &dest) {
      let _ = fs::remove_file(&dest);
      if let Err(err2) = fs::rename(&temp_dest, &dest) {
        let _ = fs::remove_file(&temp_dest);
        return YouTubeBinaryActionResult {
          ok: false,
          message: format!("Failed to install yt-dlp binary ({err} / {err2})"),
          binary_path: None,
          version: None,
        };
      }
    }

    let version = read_ytdlp_version(&dest);
    YouTubeBinaryActionResult {
      ok: version.is_some(),
      message: match &version {
        Some(v) => format!("Installed yt-dlp v{v} cleanly into app folder."),
        None => "Downloaded yt-dlp binary, but version check failed.".to_string(),
      },
      binary_path: Some(dest.to_string_lossy().to_string()),
      version,
    }
  })
  .await
  .map_err(|e| format!("yt_install_binary task failed: {e}"))
}

#[tauri::command]
pub async fn yt_search(
  query: String,
  limit: Option<u32>,
) -> Result<Vec<YouTubeSearchResult>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean = query.trim();
    if clean.is_empty() {
      return Ok(Vec::new());
    }
    let bin = find_ytdlp_binary()
      .ok_or_else(|| "yt-dlp not found. Open Settings → YouTube to install it.".to_string())?;
    let clamped = limit.unwrap_or(15).clamp(1, 30);
    let spec = format!("ytsearch{clamped}:{clean}");

    let mut cmd = Command::new(&bin);
    cmd
      .args([
        "--flat-playlist",
        "--dump-json",
        "--no-warnings",
        "--ignore-errors",
        "--",
        &spec,
      ])
      .stdin(Stdio::null())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped());
    apply_no_window_flags_yt(&mut cmd);

    let out = cmd
      .output()
      .map_err(|e| format!("Failed to spawn yt-dlp search: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut results = Vec::new();
    let mut seen = HashSet::new();

    for line in stdout.lines() {
      let trimmed = line.trim();
      if trimmed.is_empty() {
        continue;
      }
      let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
        continue;
      };
      let Some(item) = parse_entry_to_playlist_item(&val, None) else {
        continue;
      };
      if !seen.insert(item.video_id.clone()) {
        continue;
      }
      let view_count = val.get("view_count").and_then(|v| v.as_u64());
      results.push(YouTubeSearchResult {
        video_id: item.video_id,
        url: item.url,
        title: item.title,
        channel_name: item.channel_name,
        duration_sec: item.duration_sec,
        thumbnail_url: item.thumbnail_url,
        published_at: item.published_at,
        view_count,
      });
    }

    if results.is_empty() && !out.status.success() {
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
      if !stderr.is_empty() {
        return Err(format!("yt-dlp search failed: {stderr}"));
      }
    }

    Ok(results)
  })
  .await
  .map_err(|e| format!("yt_search task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_fetch_playlist_or_channel(url: String) -> Result<YouTubePlaylistResponse, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let valid_url = validate_youtube_page_url(&url)?;
    let bin = find_ytdlp_binary()
      .ok_or_else(|| "yt-dlp not found. Open Settings → YouTube to install it.".to_string())?;

    let mut cmd = Command::new(&bin);
    cmd
      .args([
        "--flat-playlist",
        "--dump-single-json",
        "--no-warnings",
        "--ignore-errors",
        "--playlist-end",
        "250",
        "--",
        &valid_url,
      ])
      .stdin(Stdio::null())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped());
    apply_no_window_flags_yt(&mut cmd);

    let out = cmd
      .output()
      .map_err(|e| format!("Failed to execute yt-dlp playlist sync: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let root: Value = serde_json::from_str(stdout.trim()).map_err(|e| {
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
      if stderr.is_empty() {
        format!("Invalid yt-dlp playlist JSON: {e}")
      } else {
        format!("yt-dlp playlist fetch failed: {stderr}")
      }
    })?;

    let title = root
      .get("title")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| "YouTube Source".to_string());

    let fallback_channel = root
      .get("channel")
      .or_else(|| root.get("uploader"))
      .or_else(|| root.get("playlist_uploader"))
      .and_then(|v| v.as_str())
      .map(|s| s.trim());

    let mut items = Vec::new();
    let mut seen = HashSet::new();
    collect_playlist_entries_recursive(&root, fallback_channel, 0, &mut seen, &mut items);

    Ok(YouTubePlaylistResponse { title, items })
  })
  .await
  .map_err(|e| format!("yt_fetch_playlist_or_channel task failed: {e}"))?
}

fn has_codec(val: &Value, key: &str) -> bool {
  val
    .get(key)
    .and_then(|v| v.as_str())
    .is_some_and(|s| {
      let t = s.trim();
      !t.is_empty() && !t.eq_ignore_ascii_case("none") && !t.eq_ignore_ascii_case("images")
    })
}

fn is_direct_http_format(fmt: &Value) -> bool {
  let Some(url) = fmt.get("url").and_then(|v| v.as_str()).map(|s| s.trim()) else {
    return false;
  };
  if !is_allowed_googlevideo_url(url) {
    return false;
  }
  if url.contains("/api/manifest/") || url.contains(".m3u8") {
    return false;
  }
  let protocol = fmt
    .get("protocol")
    .and_then(|v| v.as_str())
    .unwrap_or("https")
    .to_ascii_lowercase();
  if !matches!(protocol.as_str(), "https" | "http") {
    return false;
  }
  let ext = fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("");
  !ext.eq_ignore_ascii_case("mhtml")
}

fn format_height(fmt: &Value) -> Option<u32> {
  fmt
    .get("height")
    .and_then(|v| v.as_u64())
    .map(|h| h as u32)
    .filter(|&h| h > 0)
}

fn video_codec_rank(fmt: &Value) -> u8 {
  let vc = fmt
    .get("vcodec")
    .and_then(|v| v.as_str())
    .unwrap_or("")
    .to_ascii_lowercase();
  if vc.starts_with("avc1") || vc.starts_with("h264") {
    3
  } else if vc.starts_with("vp9") || vc.starts_with("vp09") {
    2
  } else if vc.starts_with("av01") {
    1
  } else {
    0
  }
}

fn audio_codec_rank(fmt: &Value) -> u8 {
  let ext = fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("");
  let ac = fmt
    .get("acodec")
    .and_then(|v| v.as_str())
    .unwrap_or("")
    .to_ascii_lowercase();
  if ext.eq_ignore_ascii_case("m4a") || ac.starts_with("mp4a") {
    2
  } else if ac.contains("opus") || ext.eq_ignore_ascii_case("webm") {
    1
  } else {
    0
  }
}

fn format_tbr_kbps(fmt: &Value) -> u64 {
  fmt
    .get("tbr")
    .or_else(|| fmt.get("abr"))
    .or_else(|| fmt.get("vbr"))
    .and_then(|v| v.as_f64())
    .filter(|x| x.is_finite() && *x > 0.0)
    .map(|x| x.round() as u64)
    .unwrap_or(0)
}

enum SelectedYouTubeStreams<'a> {
  Progressive(&'a Value),
  AdaptivePair { video: &'a Value, audio: &'a Value },
}

fn select_best_youtube_streams<'a>(
  info: &'a Value,
  max_res: u32,
) -> Option<SelectedYouTubeStreams<'a>> {
  let raw_formats: &[Value] = info
    .get("formats")
    .and_then(|v| v.as_array())
    .map(|v| v.as_slice())
    .unwrap_or(&[]);

  let direct_formats: Vec<&Value> = raw_formats
    .iter()
    .filter(|f| is_direct_http_format(f))
    .collect();

  let best_progressive = direct_formats
    .iter()
    .copied()
    .filter(|f| has_codec(f, "vcodec") && has_codec(f, "acodec"))
    .max_by_key(|f| {
      let h = format_height(f).unwrap_or(0);
      let within_cap = u8::from(h <= max_res);
      let is_mp4 = u8::from(
        f.get("ext")
          .and_then(|v| v.as_str())
          .is_some_and(|e| e.eq_ignore_ascii_case("mp4")),
      );
      (
        within_cap,
        h,
        video_codec_rank(f),
        is_mp4,
        format_tbr_kbps(f),
      )
    });

  let best_adaptive_video = direct_formats
    .iter()
    .copied()
    .filter(|f| has_codec(f, "vcodec") && !has_codec(f, "acodec"))
    .max_by_key(|f| {
      let h = format_height(f).unwrap_or(0);
      let within_cap = u8::from(h <= max_res);
      let is_mp4 = u8::from(
        f.get("ext")
          .and_then(|v| v.as_str())
          .is_some_and(|e| e.eq_ignore_ascii_case("mp4")),
      );
      (
        within_cap,
        h,
        video_codec_rank(f),
        is_mp4,
        format_tbr_kbps(f),
      )
    });

  let best_adaptive_audio = direct_formats
    .iter()
    .copied()
    .filter(|f| has_codec(f, "acodec") && !has_codec(f, "vcodec"))
    .max_by_key(|f| (audio_codec_rank(f), format_tbr_kbps(f)));

  let prog_h = best_progressive.and_then(format_height).unwrap_or(0);
  if prog_h >= 720 && prog_h <= max_res {
    if let Some(p) = best_progressive {
      return Some(SelectedYouTubeStreams::Progressive(p));
    }
  }

  if let (Some(v), Some(a)) = (best_adaptive_video, best_adaptive_audio) {
    let adapt_h = format_height(v).unwrap_or(0);
    if best_progressive.is_none() || (adapt_h > prog_h && adapt_h <= max_res) || prog_h < 480 {
      return Some(SelectedYouTubeStreams::AdaptivePair { video: v, audio: a });
    }
  }

  if let Some(p) = best_progressive {
    return Some(SelectedYouTubeStreams::Progressive(p));
  }

  if is_direct_http_format(info) && has_codec(info, "vcodec") {
    return Some(SelectedYouTubeStreams::Progressive(info));
  }

  None
}

fn extract_format_headers(fmt: &Value, root: &Value) -> (Option<String>, Option<String>) {
  let headers_obj = fmt.get("http_headers").or_else(|| root.get("http_headers"));
  let user_agent = headers_obj
    .and_then(|h| h.get("User-Agent"))
    .and_then(|v| v.as_str())
    .map(|s| s.to_string());
  let referer = headers_obj
    .and_then(|h| h.get("Referer"))
    .and_then(|v| v.as_str())
    .map(|s| s.to_string());
  (user_agent, referer)
}

fn mime_for_video_ext(ext: &str) -> String {
  match ext.to_ascii_lowercase().as_str() {
    "webm" => "video/webm".to_string(),
    _ => "video/mp4".to_string(),
  }
}

fn mime_for_audio_ext(ext: &str) -> String {
  match ext.to_ascii_lowercase().as_str() {
    "webm" | "opus" => "audio/webm".to_string(),
    _ => "audio/mp4".to_string(),
  }
}

#[tauri::command]
pub async fn yt_resolve_stream(
  video_id: String,
  max_resolution: Option<u32>,
) -> Result<YouTubeResolvedStreamPayload, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean_id = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean_id) {
      return Err("Invalid 11-character YouTube video ID.".to_string());
    }
    let max_res = normalize_max_resolution(max_resolution);
    let bin = find_ytdlp_binary()
      .ok_or_else(|| "yt-dlp not found. Open Settings → YouTube to install it.".to_string())?;

    let watch_url = format!("https://www.youtube.com/watch?v={clean_id}");
    // Try client profiles in priority order so Windows builds without Deno/Node resolve
    // direct progressive or adaptive googlevideo.com streams cleanly instead of failing EJS.
    let client_strategies: &[(&str, &[&str])] = &[
      ("android_vr", &["--extractor-args", "youtube:player_client=android_vr"]),
      ("default", &[]),
      ("tv,android", &["--extractor-args", "youtube:player_client=tv,android"]),
    ];

    let mut resolved_info: Option<Value> = None;
    let mut last_error_detail: Option<String> = None;

    for (label, extra_args) in client_strategies {
      let mut cmd = Command::new(&bin);
      cmd.args(["--no-playlist", "--dump-single-json", "--no-warnings"]);
      if !extra_args.is_empty() {
        cmd.args(*extra_args);
      }
      cmd
        .args(["--", &watch_url])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
      apply_no_window_flags_yt(&mut cmd);

      let out = match cmd.output() {
        Ok(o) => o,
        Err(e) => {
          last_error_detail = Some(format!("Failed to launch yt-dlp ({label}): {e}"));
          continue;
        }
      };

      let stdout = String::from_utf8_lossy(&out.stdout);
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();

      if !out.status.success() && stdout.trim().is_empty() {
        if !stderr.is_empty() {
          last_error_detail = Some(stderr);
        }
        continue;
      }

      let Ok(info) = serde_json::from_str::<Value>(stdout.trim()) else {
        if !stderr.is_empty() {
          last_error_detail = Some(stderr);
        }
        continue;
      };

      if select_best_youtube_streams(&info, max_res).is_some() {
        resolved_info = Some(info);
        break;
      } else {
        let fmt_count = info
          .get("formats")
          .and_then(|v| v.as_array())
          .map(|a| a.len())
          .unwrap_or(0);
        last_error_detail = Some(if !stderr.is_empty() {
          stderr
        } else {
          format!("yt-dlp ({label}) returned {fmt_count} formats with no direct HTTPS MP4/WebM stream.")
        });
      }
    }

    let info = resolved_info.ok_or_else(|| {
      last_error_detail.unwrap_or_else(|| "yt-dlp could not resolve a playable YouTube stream.".to_string())
    })?;

    let selection = select_best_youtube_streams(&info, max_res)
      .ok_or_else(|| "No playable progressive or adaptive stream found in YouTube metadata.".to_string())?;

    let (video_fmt, audio_fmt_opt) = match selection {
      SelectedYouTubeStreams::Progressive(v) => (v, None),
      SelectedYouTubeStreams::AdaptivePair { video, audio } => (video, Some(audio)),
    };

    let video_url = video_fmt
      .get("url")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|u| !u.is_empty())
      .ok_or_else(|| "Selected YouTube video format was missing its stream URL.".to_string())?;

    let (v_ua, v_ref) = extract_format_headers(video_fmt, &info);
    let v_ext = video_fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("mp4");
    let mime_type = mime_for_video_ext(v_ext);

    let proxy_url = register_proxy_target(YouTubeProxyTarget {
      upstream_url: video_url,
      user_agent: v_ua,
      referer: v_ref,
      mime_type: mime_type.clone(),
      created_at: Instant::now(),
    })?;

    let (audio_proxy_url, audio_mime_type) = if let Some(audio_fmt) = audio_fmt_opt {
      let audio_url = audio_fmt
        .get("url")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|u| !u.is_empty())
        .ok_or_else(|| "Selected YouTube audio format was missing its stream URL.".to_string())?;
      let (a_ua, a_ref) = extract_format_headers(audio_fmt, &info);
      let a_ext = audio_fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("m4a");
      let a_mime = mime_for_audio_ext(a_ext);
      let a_proxy = register_proxy_target(YouTubeProxyTarget {
        upstream_url: audio_url,
        user_agent: a_ua,
        referer: a_ref,
        mime_type: a_mime.clone(),
        created_at: Instant::now(),
      })?;
      (Some(a_proxy), Some(a_mime))
    } else {
      (None, None)
    };

    let title = info
      .get("title")
      .and_then(|v| v.as_str())
      .unwrap_or(&clean_id)
      .to_string();
    let channel_name = pick_channel_name(&info, None);
    let duration_sec = info
      .get("duration")
      .and_then(|v| v.as_f64())
      .filter(|d| d.is_finite() && *d >= 0.0)
      .unwrap_or(0.0);
    let thumbnail_url = pick_thumbnail(&info, &clean_id);
    let width = video_fmt
      .get("width")
      .or_else(|| info.get("width"))
      .and_then(|v| v.as_u64())
      .map(|n| n as u32);
    let height = video_fmt
      .get("height")
      .or_else(|| info.get("height"))
      .and_then(|v| v.as_u64())
      .map(|n| n as u32);
    let fps = video_fmt
      .get("fps")
      .or_else(|| info.get("fps"))
      .and_then(|v| v.as_f64());

    let mut chapters = Vec::new();
    if let Some(arr) = info.get("chapters").and_then(|v| v.as_array()) {
      for ch in arr {
        let Some(start) = ch.get("start_time").and_then(|v| v.as_f64()) else {
          continue;
        };
        let Some(end) = ch.get("end_time").and_then(|v| v.as_f64()) else {
          continue;
        };
        if end > start {
          let ch_title = ch
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Chapter")
            .trim()
            .to_string();
          chapters.push(YouTubeChapterPayload {
            title: if ch_title.is_empty() {
              "Chapter".to_string()
            } else {
              ch_title
            },
            start_sec: start,
            end_sec: end,
          });
        }
      }
    }

    Ok(YouTubeResolvedStreamPayload {
      video_id: clean_id,
      proxy_url,
      audio_proxy_url,
      title,
      channel_name,
      duration_sec,
      thumbnail_url,
      width,
      height,
      fps,
      mime_type: Some(mime_type),
      audio_mime_type,
      chapters,
    })
  })
  .await
  .map_err(|e| format!("yt_resolve_stream task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_fetch_subtitles_vtt(
  video_id: String,
) -> Result<Vec<YouTubeFetchedSubtitleTrack>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean_id = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean_id) {
      return Err("Invalid YouTube video ID.".to_string());
    }
    let bin = find_ytdlp_binary()
      .ok_or_else(|| "yt-dlp not found.".to_string())?;

    let seq = YT_TOKEN_SEQ.fetch_add(1, Ordering::SeqCst);
    let temp_dir = std::env::temp_dir().join(format!("stitchdvr-ytsub-{clean_id}-{seq}"));
    fs::create_dir_all(&temp_dir)
      .map_err(|e| format!("Failed to create temp subtitle folder: {e}"))?;

    let watch_url = format!("https://www.youtube.com/watch?v={clean_id}");
    let out_template = temp_dir.join("sub.%(ext)s");
    let out_template_str = out_template.to_string_lossy().to_string();

    let mut cmd = Command::new(&bin);
    cmd
      .args([
        "--skip-download",
        "--write-subs",
        "--write-auto-subs",
        "--sub-format",
        "vtt",
        "--sub-langs",
        "en.*,en,es,fr,de,ja,ko,pt",
        "--no-playlist",
        "--no-warnings",
        "-o",
        &out_template_str,
        "--",
        &watch_url,
      ])
      .stdin(Stdio::null())
      .stdout(Stdio::piped())
      .stderr(Stdio::piped());
    apply_no_window_flags_yt(&mut cmd);

    let _ = cmd.output();

    let mut tracks = Vec::new();
    if let Ok(entries) = fs::read_dir(&temp_dir) {
      let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| {
          p.is_file()
            && p
              .extension()
              .and_then(|s| s.to_str())
              .is_some_and(|ext| ext.eq_ignore_ascii_case("vtt"))
        })
        .collect();
      files.sort();

      for (idx, path) in files.into_iter().take(12).enumerate() {
        let Ok(content) = fs::read_to_string(&path) else {
          continue;
        };
        if content.trim().is_empty() {
          continue;
        }
        let stem = path
          .file_stem()
          .and_then(|s| s.to_str())
          .unwrap_or("sub.en");
        let lang = stem.strip_prefix("sub.").unwrap_or(stem).to_string();
        let is_auto = lang.contains("-orig") || lang.starts_with("en-");
        tracks.push(YouTubeFetchedSubtitleTrack {
          id: format!("vtt_{idx}_{lang}"),
          language: lang.clone(),
          label: lang.to_uppercase(),
          vtt_content: content,
          is_auto_generated: is_auto,
        });
      }
    }

    let _ = fs::remove_dir_all(&temp_dir);
    Ok(tracks)
  })
  .await
  .map_err(|e| format!("yt_fetch_subtitles_vtt task failed: {e}"))?
}

fn find_ffmpeg_dir() -> Option<PathBuf> {
  let names = [
    "ffmpeg-x86_64-pc-windows-msvc.exe",
    "ffmpeg.exe",
    "ffmpeg",
  ];
  let mut candidates = Vec::new();
  if let Ok(exe) = std::env::current_exe() {
    if let Some(dir) = exe.parent() {
      for n in names {
        candidates.push(dir.join(n));
        candidates.push(dir.join("binaries").join(n));
        candidates.push(dir.join("resources").join("binaries").join(n));
      }
    }
  }
  for n in names {
    candidates.push(PathBuf::from("src-tauri/binaries").join(n));
    candidates.push(PathBuf::from("binaries").join(n));
  }
  candidates
    .into_iter()
    .find(|p| p.is_file())
    .and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

#[tauri::command]
pub async fn yt_cache_video_locally(
  video_id: String,
  max_resolution: Option<u32>,
) -> Result<YouTubeCacheStatusResult, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean_id = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean_id) {
      return Err("Invalid YouTube video ID.".to_string());
    }
    let max_res = normalize_max_resolution(max_resolution);
    let bin = find_ytdlp_binary()
      .ok_or_else(|| "yt-dlp not found. Open Settings → YouTube to install it.".to_string())?;

    let dir = youtube_cache_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create YouTube cache dir: {e}"))?;

    let final_path = dir.join(format!("{clean_id}.mp4"));
    if final_path.is_file() {
      let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
      if size > 10_240 {
        return Ok(YouTubeCacheStatusResult {
          video_id: clean_id,
          cached: true,
          local_path: Some(final_path.to_string_lossy().to_string()),
          size_bytes: size,
        });
      }
    }

    let part_template = dir.join(format!("{clean_id}.part.%(ext)s"));
    let part_str = part_template.to_string_lossy().to_string();
    let watch_url = format!("https://www.youtube.com/watch?v={clean_id}");

    let ffmpeg_dir = find_ffmpeg_dir();
    let fmt = if ffmpeg_dir.is_some() {
      format!(
        "bv*[height<={max_res}][ext=mp4]+ba[ext=m4a]/b[height<={max_res}][ext=mp4]/bv*[height<={max_res}]+ba/b"
      )
    } else {
      format!(
        "b[ext=mp4][vcodec!=none][acodec!=none][height<={max_res}]/b[vcodec!=none][acodec!=none][height<={max_res}]/b"
      )
    };

    let run_cache_dl = |extra: &[&str]| {
      let mut cmd = Command::new(&bin);
      cmd.args(["--no-playlist", "--no-warnings", "-f", &fmt, "--merge-output-format", "mp4"]);
      if !extra.is_empty() {
        cmd.args(extra);
      }
      if let Some(ref ff_dir) = ffmpeg_dir {
        cmd.arg("--ffmpeg-location").arg(ff_dir);
      }
      cmd
        .args(["-o", &part_str, "--", &watch_url])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
      apply_no_window_flags_yt(&mut cmd);
      cmd.output()
    };

    let mut out = run_cache_dl(&["--extractor-args", "youtube:player_client=android_vr,web"])
      .map_err(|e| format!("Failed to cache YouTube video: {e}"))?;
    if !out.status.success() {
      if let Ok(fallback_out) = run_cache_dl(&[]) {
        out = fallback_out;
      }
    }
    if !out.status.success() {
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
      return Err(if stderr.is_empty() {
        "yt-dlp download failed.".to_string()
      } else {
        stderr
      });
    }

    // Find downloaded file (`<id>.part.mp4` or `<id>.part.<ext>`)
    let part_mp4 = dir.join(format!("{clean_id}.part.mp4"));
    let source_dl = if part_mp4.is_file() {
      Some(part_mp4)
    } else {
      fs::read_dir(&dir)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok().map(|x| x.path()))
        .find(|p| {
          p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.starts_with(&format!("{clean_id}.part.")))
        })
    };

    let Some(dl_path) = source_dl else {
      return Err("yt-dlp finished but output MP4 was not found.".to_string());
    };

    let _ = fs::remove_file(&final_path);
    fs::rename(&dl_path, &final_path)
      .map_err(|e| format!("Failed to finalize cached YouTube MP4: {e}"))?;

    let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    Ok(YouTubeCacheStatusResult {
      video_id: clean_id,
      cached: true,
      local_path: Some(final_path.to_string_lossy().to_string()),
      size_bytes: size,
    })
  })
  .await
  .map_err(|e| format!("yt_cache_video_locally task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_check_cached_videos(
  video_ids: Vec<String>,
) -> Result<Vec<YouTubeCacheStatusResult>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let dir = youtube_cache_dir();
    let mut results = Vec::new();
    for id in video_ids {
      let clean = id.trim().to_string();
      if !is_valid_youtube_id(&clean) {
        continue;
      }
      let p = dir.join(format!("{clean}.mp4"));
      if let Ok(meta) = fs::metadata(&p) {
        if meta.is_file() && meta.len() > 10_240 {
          results.push(YouTubeCacheStatusResult {
            video_id: clean,
            cached: true,
            local_path: Some(p.to_string_lossy().to_string()),
            size_bytes: meta.len(),
          });
          continue;
        }
      }
      results.push(YouTubeCacheStatusResult {
        video_id: clean,
        cached: false,
        local_path: None,
        size_bytes: 0,
      });
    }
    Ok(results)
  })
  .await
  .map_err(|e| format!("yt_check_cached_videos task failed: {e}"))?
}
