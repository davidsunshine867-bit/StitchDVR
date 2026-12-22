use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

#[derive(Clone)]
struct YouTubeProxyTarget {
  video_id: String,
  stream_kind: String,
  upstream_url: String,
  user_agent: Option<String>,
  referer: Option<String>,
  extra_headers: Vec<(String, String)>,
  mime_type: String,
  created_at: Instant,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeBackendDiagEvent {
  pub timestamp_ms: u64,
  pub stage: String,
  pub video_id: Option<String>,
  pub ok: bool,
  pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeDiagnosticsSnapshot {
  pub status: YouTubeBinaryStatus,
  pub active_proxy_targets: usize,
  pub total_proxy_requests: u64,
  pub recent_events: Vec<YouTubeBackendDiagEvent>,
}

static YT_PROXY_PORT: OnceLock<u16> = OnceLock::new();
static YT_PROXY_TARGETS: OnceLock<Mutex<HashMap<String, YouTubeProxyTarget>>> = OnceLock::new();
static YT_TOKEN_SEQ: AtomicU64 = AtomicU64::new(1);
static YT_PROXY_REQ_COUNT: AtomicU64 = AtomicU64::new(0);
static YT_DIAG_EVENTS: OnceLock<Mutex<VecDeque<YouTubeBackendDiagEvent>>> = OnceLock::new();

fn proxy_targets() -> &'static Mutex<HashMap<String, YouTubeProxyTarget>> {
  YT_PROXY_TARGETS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn diag_events() -> &'static Mutex<VecDeque<YouTubeBackendDiagEvent>> {
  YT_DIAG_EVENTS.get_or_init(|| Mutex::new(VecDeque::with_capacity(128)))
}

fn now_unix_ms() -> u64 {
  std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

fn push_yt_diag(stage: &str, video_id: Option<&str>, ok: bool, message: impl AsRef<str>) {
  if let Ok(mut q) = diag_events().lock() {
    while q.len() >= 120 {
      q.pop_front();
    }
    q.push_back(YouTubeBackendDiagEvent {
      timestamp_ms: now_unix_ms(),
      stage: stage.to_string(),
      video_id: video_id.map(|s| s.to_string()),
      ok,
      message: message.as_ref().to_string(),
    });
  }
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

  let req_num = YT_PROXY_REQ_COUNT.fetch_add(1, Ordering::Relaxed) + 1;
  let method_label = if *request.method() == tiny_http::Method::Head {
    "HEAD"
  } else {
    "GET"
  };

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
    push_yt_diag(
      "proxy",
      None,
      false,
      format!("#{req_num} {method_label} token={token} -> 404 Token Expired or Unknown"),
    );
    respond_text(request, 404, "Stream Token Expired or Unknown");
    return;
  };

  if !is_allowed_googlevideo_url(&target.upstream_url) {
    push_yt_diag(
      "proxy",
      Some(&target.video_id),
      false,
      format!("#{req_num} {method_label} ({}) -> 403 Forbidden Upstream Host", target.stream_kind),
    );
    respond_text(request, 403, "Forbidden Upstream Host");
    return;
  }

  let upstream_host = extract_url_host(&target.upstream_url).unwrap_or_else(|| "unknown".to_string());
  let client_range = request
    .headers()
    .iter()
    .find(|h| h.field.equiv("Range"))
    .map(|h| h.value.as_str().to_string());

  let agent = ureq::AgentBuilder::new()
    .timeout_connect(Duration::from_secs(15))
    .timeout_read(Duration::from_secs(120))
    .build();

  let mut up_req = if is_head {
    agent.request("HEAD", &target.upstream_url)
  } else {
    agent.get(&target.upstream_url)
  };

  for (hk, hv) in &target.extra_headers {
    up_req = up_req.set(hk, hv);
  }
  if let Some(ref ua) = target.user_agent {
    up_req = up_req.set("User-Agent", ua);
  }
  if let Some(ref rf) = target.referer {
    up_req = up_req.set("Referer", rf);
  }
  up_req = up_req.set("Accept-Encoding", "identity");
  if let Some(ref range_hdr) = client_range {
    up_req = up_req.set("Range", range_hdr);
  }

  let up_resp = match up_req.call() {
    Ok(r) => r,
    Err(ureq::Error::Status(_code, r)) => r,
    Err(err) => {
      push_yt_diag(
        "proxy",
        Some(&target.video_id),
        false,
        format!(
          "#{req_num} {method_label} ({}) host={upstream_host} range={} -> 502 upstream error: {err}",
          target.stream_kind,
          client_range.as_deref().unwrap_or("none"),
        ),
      );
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

  if status >= 400 {
    let mut err_buf = [0u8; 320];
    let n = up_resp.into_reader().read(&mut err_buf).unwrap_or(0);
    let body_snip = String::from_utf8_lossy(&err_buf[..n]).trim().to_string();
    push_yt_diag(
      "proxy",
      Some(&target.video_id),
      false,
      format!(
        "#{req_num} {method_label} ({}) host={upstream_host} range={} -> HTTP {status} ct={ct} len={content_len:?} body=\"{body_snip}\"",
        target.stream_kind,
        client_range.as_deref().unwrap_or("none"),
      ),
    );
    respond_text(
      request,
      status,
      if body_snip.is_empty() {
        "Upstream returned error status"
      } else {
        &body_snip
      },
    );
    return;
  }

  if req_num <= 20 || client_range.as_deref().is_some_and(|r| r == "bytes=0-" || r.starts_with("bytes=0-")) {
    push_yt_diag(
      "proxy",
      Some(&target.video_id),
      true,
      format!(
        "#{req_num} {method_label} ({}) host={upstream_host} range={} -> HTTP {status} ct={ct} cr={} len={content_len:?}",
        target.stream_kind,
        client_range.as_deref().unwrap_or("none"),
        content_range.as_deref().unwrap_or("none"),
      ),
    );
  }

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

fn collect_binary_status_sync() -> YouTubeBinaryStatus {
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
}

#[tauri::command]
pub async fn yt_check_status() -> Result<YouTubeBinaryStatus, String> {
  tauri::async_runtime::spawn_blocking(collect_binary_status_sync)
    .await
    .map_err(|e| format!("yt_check_status task failed: {e}"))
}

#[tauri::command]
pub async fn yt_get_diagnostics_snapshot() -> Result<YouTubeDiagnosticsSnapshot, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let status = collect_binary_status_sync();
    let active_proxy_targets = proxy_targets().lock().map(|m| m.len()).unwrap_or(0);
    let total_proxy_requests = YT_PROXY_REQ_COUNT.load(Ordering::Relaxed);
    let recent_events = diag_events()
      .lock()
      .map(|q| q.iter().cloned().collect())
      .unwrap_or_default();
    YouTubeDiagnosticsSnapshot {
      status,
      active_proxy_targets,
      total_proxy_requests,
      recent_events,
    }
  })
  .await
  .map_err(|e| format!("yt_get_diagnostics_snapshot task failed: {e}"))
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
      let c_rank = video_codec_rank(f);
      // Prefer universally hardware/WebView2-supported codecs (avc1/vp9) over av01 on Win10
      let safe_codec = u8::from(c_rank >= 2);
      let is_mp4 = u8::from(
        f.get("ext")
          .and_then(|v| v.as_str())
          .is_some_and(|e| e.eq_ignore_ascii_case("mp4")),
      );
      (
        within_cap,
        safe_codec,
        h,
        c_rank,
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
      let c_rank = video_codec_rank(f);
      let safe_codec = u8::from(c_rank >= 2);
      let is_mp4 = u8::from(
        f.get("ext")
          .and_then(|v| v.as_str())
          .is_some_and(|e| e.eq_ignore_ascii_case("mp4")),
      );
      (
        within_cap,
        safe_codec,
        h,
        c_rank,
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

fn extract_format_headers(
  fmt: &Value,
  root: &Value,
) -> (Option<String>, Option<String>, Vec<(String, String)>) {
  let mut merged: Vec<(String, String)> = Vec::new();
  for source in [root.get("http_headers"), fmt.get("http_headers")] {
    if let Some(obj) = source.and_then(|v| v.as_object()) {
      for (k, v) in obj {
        let Some(val_str) = v.as_str() else {
          continue;
        };
        let key_clean = k.trim();
        let val_clean = val_str.trim();
        if key_clean.is_empty() || val_clean.is_empty() {
          continue;
        }
        if let Some(existing) = merged
          .iter_mut()
          .find(|(ek, _)| ek.eq_ignore_ascii_case(key_clean))
        {
          existing.1 = val_clean.to_string();
        } else {
          merged.push((key_clean.to_string(), val_clean.to_string()));
        }
      }
    }
  }

  let mut user_agent: Option<String> = None;
  let mut referer: Option<String> = None;
  let mut extra_headers: Vec<(String, String)> = Vec::new();

  for (k, v) in merged {
    if k.eq_ignore_ascii_case("user-agent") {
      user_agent = Some(v);
    } else if k.eq_ignore_ascii_case("referer") {
      referer = Some(v);
    } else if !k.eq_ignore_ascii_case("host")
      && !k.eq_ignore_ascii_case("content-length")
      && !k.eq_ignore_ascii_case("connection")
      && !k.eq_ignore_ascii_case("range")
      && !k.eq_ignore_ascii_case("accept-encoding")
    {
      extra_headers.push((k, v));
    }
  }

  (user_agent, referer, extra_headers)
}

fn describe_format_short(fmt: &Value) -> String {
  let fid = fmt.get("format_id").and_then(|v| v.as_str()).unwrap_or("?");
  let ext = fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("?");
  let h = format_height(fmt)
    .map(|n| format!("{n}p"))
    .unwrap_or_else(|| "audio".to_string());
  let vc = fmt
    .get("vcodec")
    .and_then(|v| v.as_str())
    .unwrap_or("none");
  let ac = fmt
    .get("acodec")
    .and_then(|v| v.as_str())
    .unwrap_or("none");
  let proto = fmt
    .get("protocol")
    .and_then(|v| v.as_str())
    .unwrap_or("?");
  let tbr = format_tbr_kbps(fmt);
  format!("{fid}:{ext}:{h}:v={vc}:a={ac}:p={proto}:{tbr}k")
}

fn summarize_formats_for_diag(info: &Value) -> String {
  let raw_formats: &[Value] = info
    .get("formats")
    .and_then(|v| v.as_array())
    .map(|v| v.as_slice())
    .unwrap_or(&[]);
  if raw_formats.is_empty() {
    return "formats=0".to_string();
  }
  let mut prog = Vec::new();
  let mut adapt_v = Vec::new();
  let mut adapt_a = Vec::new();
  let mut hls_or_other = 0usize;
  let mut mhtml = 0usize;
  for f in raw_formats {
    let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
    if ext.eq_ignore_ascii_case("mhtml") {
      mhtml += 1;
      continue;
    }
    if !is_direct_http_format(f) {
      hls_or_other += 1;
      continue;
    }
    let has_v = has_codec(f, "vcodec");
    let has_a = has_codec(f, "acodec");
    if has_v && has_a {
      prog.push(describe_format_short(f));
    } else if has_v {
      adapt_v.push(describe_format_short(f));
    } else if has_a {
      adapt_a.push(describe_format_short(f));
    }
  }
  let sample = |list: &[String]| -> String {
    let take = list.len().min(4);
    if take == 0 {
      "[]".to_string()
    } else {
      format!("[{}]", list[list.len() - take..].join(", "))
    }
  };
  format!(
    "total={} prog={}{} adaptV={}{} adaptA={}{} nonDirect={} mhtml={}",
    raw_formats.len(),
    prog.len(),
    sample(&prog),
    adapt_v.len(),
    sample(&adapt_v),
    adapt_a.len(),
    sample(&adapt_a),
    hls_or_other,
    mhtml
  )
}

fn probe_googlevideo_range(
  url: &str,
  user_agent: Option<&str>,
  referer: Option<&str>,
  extra_headers: &[(String, String)],
) -> Result<String, String> {
  if !is_allowed_googlevideo_url(url) {
    return Err("Disallowed non-googlevideo upstream URL".to_string());
  }
  let agent = ureq::AgentBuilder::new()
    .timeout_connect(Duration::from_secs(10))
    .timeout_read(Duration::from_secs(15))
    .build();
  let mut req = agent
    .get(url)
    .set("Range", "bytes=0-1")
    .set("Accept-Encoding", "identity");
  for (hk, hv) in extra_headers {
    req = req.set(hk, hv);
  }
  if let Some(ua) = user_agent {
    req = req.set("User-Agent", ua);
  }
  if let Some(rf) = referer {
    req = req.set("Referer", rf);
  }

  let resp = match req.call() {
    Ok(r) => r,
    Err(ureq::Error::Status(_code, r)) => r,
    Err(err) => return Err(format!("transport error: {err}")),
  };

  let status = resp.status();
  let ct = resp.header("Content-Type").unwrap_or("unknown").to_string();
  let cr = resp.header("Content-Range").unwrap_or("none").to_string();
  let cl = resp.header("Content-Length").unwrap_or("?").to_string();

  if status >= 400 {
    let mut err_buf = [0u8; 200];
    let n = resp.into_reader().read(&mut err_buf).unwrap_or(0);
    let snip = String::from_utf8_lossy(&err_buf[..n]).trim().to_string();
    return Err(format!("HTTP {status} ct={ct} body=\"{snip}\""));
  }

  if ct.to_ascii_lowercase().starts_with("text/html") {
    return Err(format!("HTTP {status} returned text/html instead of media"));
  }

  let mut byte_buf = [0u8; 2];
  let read_bytes = resp.into_reader().read(&mut byte_buf).unwrap_or(0);
  Ok(format!(
    "HTTP {status} ct={ct} cr={cr} len={cl} read={read_bytes}B"
  ))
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

struct VerifiedYouTubeStreamChoice {
  info: Value,
  strategy_label: String,
  video_url: String,
  v_ua: Option<String>,
  v_ref: Option<String>,
  v_extra: Vec<(String, String)>,
  v_mime: String,
  v_width: Option<u32>,
  v_height: Option<u32>,
  v_fps: Option<f64>,
  audio_pair: Option<(String, Option<String>, Option<String>, Vec<(String, String)>, String)>,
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
    let bin = find_ytdlp_binary().ok_or_else(|| {
      let msg = "yt-dlp not found. Open Settings → YouTube to install it.".to_string();
      push_yt_diag("resolve", Some(&clean_id), false, &msg);
      msg
    })?;
    let bin_display = bin.to_string_lossy().to_string();
    let bin_ver = read_ytdlp_version(&bin).unwrap_or_else(|| "unknown".to_string());

    let watch_url = format!("https://www.youtube.com/watch?v={clean_id}");
    // Force IPv4 first so googlevideo.com signed URLs (bound to client ip= param)
    // match Rust's IPv4 ureq connection instead of hitting IPv6/IPv4 403 mismatches.
    let client_strategies: &[(&str, &[&str])] = &[
      (
        "android_vr-ipv4",
        &["--force-ipv4", "--extractor-args", "youtube:player_client=android_vr"],
      ),
      ("default-ipv4", &["--force-ipv4"]),
      (
        "android_sdkless-ipv4",
        &["--force-ipv4", "--extractor-args", "youtube:player_client=android_sdkless"],
      ),
      (
        "tv_simply-ipv4",
        &["--force-ipv4", "--extractor-args", "youtube:player_client=tv_simply"],
      ),
      (
        "android_vr-autoip",
        &["--extractor-args", "youtube:player_client=android_vr"],
      ),
      (
        "tv,android-autoip",
        &["--extractor-args", "youtube:player_client=tv,android"],
      ),
      ("default-autoip", &[]),
    ];

    let mut verified_choice: Option<VerifiedYouTubeStreamChoice> = None;
    let mut strategy_errors: Vec<String> = Vec::new();

    for (label, extra_args) in client_strategies {
      let attempt_start = Instant::now();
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
          let err_msg = format!("[{label}] failed to spawn yt-dlp ({bin_display}): {e}");
          push_yt_diag("resolve_attempt", Some(&clean_id), false, &err_msg);
          strategy_errors.push(err_msg);
          continue;
        }
      };

      let elapsed_ms = attempt_start.elapsed().as_millis();
      let stdout = String::from_utf8_lossy(&out.stdout);
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();

      if !out.status.success() && stdout.trim().is_empty() {
        let detail = if stderr.is_empty() {
          format!("exit={:?} with empty stdout", out.status.code())
        } else {
          stderr.clone()
        };
        let msg = format!("[{label} {elapsed_ms}ms] yt-dlp failed: {detail}");
        push_yt_diag("resolve_attempt", Some(&clean_id), false, &msg);
        strategy_errors.push(msg);
        continue;
      }

      let info = match serde_json::from_str::<Value>(stdout.trim()) {
        Ok(v) => v,
        Err(e) => {
          let msg = format!(
            "[{label} {elapsed_ms}ms] JSON parse error ({e}); stderr={}",
            if stderr.is_empty() { "<empty>" } else { &stderr }
          );
          push_yt_diag("resolve_attempt", Some(&clean_id), false, &msg);
          strategy_errors.push(msg);
          continue;
        }
      };

      let fmt_summary = summarize_formats_for_diag(&info);
      let Some(selection) = select_best_youtube_streams(&info, max_res) else {
        let msg = format!(
          "[{label} {elapsed_ms}ms] no direct HTTP stream matched ({fmt_summary}); stderr={}",
          if stderr.is_empty() { "<none>" } else { &stderr }
        );
        push_yt_diag("resolve_attempt", Some(&clean_id), false, &msg);
        strategy_errors.push(msg);
        continue;
      };

      let (video_fmt, audio_fmt_opt) = match selection {
        SelectedYouTubeStreams::Progressive(v) => (v, None),
        SelectedYouTubeStreams::AdaptivePair { video, audio } => (video, Some(audio)),
      };

      let Some(video_url) = video_fmt
        .get("url")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|u| !u.is_empty())
      else {
        let msg = format!("[{label} {elapsed_ms}ms] selected video format missing URL ({fmt_summary})");
        push_yt_diag("resolve_attempt", Some(&clean_id), false, &msg);
        strategy_errors.push(msg);
        continue;
      };

      let (v_ua, v_ref, v_extra) = extract_format_headers(video_fmt, &info);
      let v_ext = video_fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("mp4");
      let v_mime = mime_for_video_ext(v_ext);
      let v_desc = describe_format_short(video_fmt);
      let v_host = extract_url_host(&video_url).unwrap_or_else(|| "?".to_string());

      let v_probe = match probe_googlevideo_range(
        &video_url,
        v_ua.as_deref(),
        v_ref.as_deref(),
        &v_extra,
      ) {
        Ok(p) => p,
        Err(probe_err) => {
          let msg = format!(
            "[{label} {elapsed_ms}ms] upstream video probe FAILED host={v_host} fmt=[{v_desc}]: {probe_err}"
          );
          push_yt_diag("probe_video", Some(&clean_id), false, &msg);
          strategy_errors.push(msg);
          continue;
        }
      };

      let mut audio_pair_verified = None;
      let mut a_desc_log = "none(progressive)".to_string();
      let mut a_probe_log = "n/a".to_string();
      let mut audio_probe_failed: Option<String> = None;

      if let Some(audio_fmt) = audio_fmt_opt {
        let Some(audio_url) = audio_fmt
          .get("url")
          .and_then(|v| v.as_str())
          .map(|s| s.trim().to_string())
          .filter(|u| !u.is_empty())
        else {
          let msg = format!("[{label} {elapsed_ms}ms] selected audio format missing URL");
          push_yt_diag("resolve_attempt", Some(&clean_id), false, &msg);
          strategy_errors.push(msg);
          continue;
        };
        let (a_ua, a_ref, a_extra) = extract_format_headers(audio_fmt, &info);
        let a_ext = audio_fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("m4a");
        let a_mime = mime_for_audio_ext(a_ext);
        let a_desc = describe_format_short(audio_fmt);
        let a_host = extract_url_host(&audio_url).unwrap_or_else(|| "?".to_string());

        match probe_googlevideo_range(
          &audio_url,
          a_ua.as_deref(),
          a_ref.as_deref(),
          &a_extra,
        ) {
          Ok(ap) => {
            a_desc_log = format!("{a_desc} host={a_host}");
            a_probe_log = ap;
            audio_pair_verified = Some((audio_url, a_ua, a_ref, a_extra, a_mime));
          }
          Err(probe_err) => {
            audio_probe_failed = Some(format!(
              "[{label} {elapsed_ms}ms] upstream audio probe FAILED host={a_host} fmt=[{a_desc}]: {probe_err}"
            ));
          }
        }
      }

      if let Some(msg) = audio_probe_failed {
        push_yt_diag("probe_audio", Some(&clean_id), false, &msg);
        strategy_errors.push(msg);
        continue;
      }

      let v_width = video_fmt
        .get("width")
        .or_else(|| info.get("width"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32);
      let v_height = video_fmt
        .get("height")
        .or_else(|| info.get("height"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32);
      let v_fps = video_fmt
        .get("fps")
        .or_else(|| info.get("fps"))
        .and_then(|v| v.as_f64());

      push_yt_diag(
        "resolve",
        Some(&clean_id),
        true,
        format!(
          "OK strategy={label} ({elapsed_ms}ms) ytdlp={bin_ver} maxRes={max_res} | video=[{v_desc}] host={v_host} probe=[{v_probe}] | audio=[{a_desc_log}] aProbe=[{a_probe_log}] | {fmt_summary}"
        ),
      );

      verified_choice = Some(VerifiedYouTubeStreamChoice {
        info,
        strategy_label: label.to_string(),
        video_url,
        v_ua,
        v_ref,
        v_extra,
        v_mime,
        v_width,
        v_height,
        v_fps,
        audio_pair: audio_pair_verified,
      });
      break;
    }

    let chosen = verified_choice.ok_or_else(|| {
      let combined = if strategy_errors.is_empty() {
        format!("yt-dlp ({bin_ver}) could not resolve a playable YouTube stream.")
      } else {
        strategy_errors.join(" | ")
      };
      push_yt_diag(
        "resolve",
        Some(&clean_id),
        false,
        format!("ALL_STRATEGIES_FAILED (ytdlp={bin_ver}): {combined}"),
      );
      combined
    })?;

    let VerifiedYouTubeStreamChoice {
      info,
      strategy_label: _strategy_label,
      video_url,
      v_ua,
      v_ref,
      v_extra,
      v_mime,
      v_width,
      v_height,
      v_fps,
      audio_pair,
    } = chosen;

    let proxy_url = register_proxy_target(YouTubeProxyTarget {
      video_id: clean_id.clone(),
      stream_kind: if audio_pair.is_some() {
        "adaptive-video".to_string()
      } else {
        "progressive".to_string()
      },
      upstream_url: video_url,
      user_agent: v_ua,
      referer: v_ref,
      extra_headers: v_extra,
      mime_type: v_mime.clone(),
      created_at: Instant::now(),
    })?;

    let (audio_proxy_url, audio_mime_type) =
      if let Some((audio_url, a_ua, a_ref, a_extra, a_mime)) = audio_pair {
        let a_proxy = register_proxy_target(YouTubeProxyTarget {
          video_id: clean_id.clone(),
          stream_kind: "adaptive-audio".to_string(),
          upstream_url: audio_url,
          user_agent: a_ua,
          referer: a_ref,
          extra_headers: a_extra,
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
      width: v_width,
      height: v_height,
      fps: v_fps,
      mime_type: Some(v_mime),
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

    let sub_out = cmd.output();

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
    let stderr_note = match &sub_out {
      Ok(o) => String::from_utf8_lossy(&o.stderr).trim().to_string(),
      Err(e) => format!("spawn error: {e}"),
    };
    push_yt_diag(
      "subtitles",
      Some(&clean_id),
      !tracks.is_empty() || stderr_note.is_empty(),
      format!(
        "tracks_found={}{}",
        tracks.len(),
        if stderr_note.is_empty() {
          String::new()
        } else {
          format!(" | stderr={stderr_note}")
        }
      ),
    );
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

    let mut out = run_cache_dl(&["--force-ipv4", "--extractor-args", "youtube:player_client=android_vr"])
      .map_err(|e| {
        let msg = format!("Failed to cache YouTube video: {e}");
        push_yt_diag("cache", Some(&clean_id), false, &msg);
        msg
      })?;
    if !out.status.success() {
      if let Ok(fallback_out) = run_cache_dl(&[]) {
        out = fallback_out;
      }
    }
    if !out.status.success() {
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
      let msg = if stderr.is_empty() {
        "yt-dlp download failed.".to_string()
      } else {
        stderr
      };
      push_yt_diag("cache", Some(&clean_id), false, &msg);
      return Err(msg);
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
      let msg = "yt-dlp finished but output MP4 was not found.".to_string();
      push_yt_diag("cache", Some(&clean_id), false, &msg);
      return Err(msg);
    };

    let _ = fs::remove_file(&final_path);
    fs::rename(&dl_path, &final_path)
      .map_err(|e| format!("Failed to finalize cached YouTube MP4: {e}"))?;

    let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    push_yt_diag(
      "cache",
      Some(&clean_id),
      true,
      format!("Cached locally: {} ({} bytes)", final_path.to_string_lossy(), size),
    );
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
