use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::Emitter;

const YT_PROXY_VIDEO_CHUNK_BYTES: u64 = 3 * 1024 * 1024;
const YT_PROXY_AUDIO_CHUNK_BYTES: u64 = 1024 * 1024;
const YT_PROXY_RETRY_CHUNK_BYTES: u64 = 1024 * 1024;
const YT_AUTO_UPDATE_INTERVAL_SECS: u64 = 24 * 60 * 60;
const YT_MAX_PROXY_AUTO_REFRESHES: u8 = 2;

#[derive(Clone)]
struct YouTubeProxyTarget {
  video_id: String,
  stream_kind: String,
  max_res: u32,
  strategy_label: String,
  paired_token: Option<String>,
  upstream_url: String,
  user_agent: Option<String>,
  referer: Option<String>,
  extra_headers: Vec<(String, String)>,
  mime_type: String,
  refresh_attempts: u8,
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
static YT_HTTP_AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static YT_PROBE_AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static YT_VERSION_CACHE: OnceLock<Mutex<Option<(PathBuf, u64, String)>>> = OnceLock::new();
static YT_REFRESH_LOCKS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
static YT_AUTO_SETUP_RUNNING: AtomicBool = AtomicBool::new(false);

fn shared_http_agent() -> &'static ureq::Agent {
  YT_HTTP_AGENT.get_or_init(|| {
    ureq::AgentBuilder::new()
      .timeout_connect(Duration::from_secs(10))
      .timeout_read(Duration::from_secs(45))
      .max_idle_connections(24)
      .max_idle_connections_per_host(8)
      .build()
  })
}

fn shared_probe_agent() -> &'static ureq::Agent {
  YT_PROBE_AGENT.get_or_init(|| {
    ureq::AgentBuilder::new()
      .timeout_connect(Duration::from_secs(8))
      .timeout_read(Duration::from_secs(12))
      .max_idle_connections(16)
      .max_idle_connections_per_host(6)
      .build()
  })
}

fn video_refresh_lock(video_id: &str) -> Arc<Mutex<()>> {
  let map_mutex = YT_REFRESH_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
  if let Ok(mut map) = map_mutex.lock() {
    return map
      .entry(video_id.to_string())
      .or_insert_with(|| Arc::new(Mutex::new(())))
      .clone();
  }
  Arc::new(Mutex::new(()))
}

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
  crate::storage::place_for("youtube_cache", default_youtube_cache_dir())
}

pub fn default_youtube_cache_dir() -> PathBuf {
  #[cfg(target_os = "windows")]
  {
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
      return PathBuf::from(local)
        .join("com.ds867.stitchdvr")
        .join("youtube_cache");
    }
  }
  #[cfg(not(target_os = "windows"))]
  {
    if let Some(xdg) = std::env::var_os("XDG_CACHE_HOME") {
      return PathBuf::from(xdg)
        .join("com.ds867.stitchdvr")
        .join("youtube_cache");
    }
    if let Some(home) = std::env::var_os("HOME") {
      return PathBuf::from(home)
        .join(".cache")
        .join("com.ds867.stitchdvr")
        .join("youtube_cache");
    }
  }
  std::env::temp_dir().join("stitchdvr-youtube-cache")
}

fn legacy_youtube_cache_dir() -> PathBuf {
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

fn binary_mtime_secs(bin: &Path) -> u64 {
  fs::metadata(bin)
    .and_then(|m| m.modified())
    .ok()
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_secs())
    .unwrap_or(0)
}

fn invalidate_ytdlp_version_cache() {
  if let Some(cache) = YT_VERSION_CACHE.get() {
    if let Ok(mut guard) = cache.lock() {
      *guard = None;
    }
  }
}

fn read_ytdlp_version(bin: &Path) -> Option<String> {
  let mtime = binary_mtime_secs(bin);
  let cache = YT_VERSION_CACHE.get_or_init(|| Mutex::new(None));
  if let Ok(guard) = cache.lock() {
    if let Some((cached_path, cached_mtime, cached_ver)) = guard.as_ref() {
      if cached_path == bin && *cached_mtime == mtime {
        return Some(cached_ver.clone());
      }
    }
  }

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
  if v.is_empty() {
    return None;
  }
  if let Ok(mut guard) = cache.lock() {
    *guard = Some((bin.to_path_buf(), mtime, v.clone()));
  }
  Some(v)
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

fn cap_upstream_range(
  client_range: Option<&str>,
  is_head: bool,
  chunk_bytes: u64,
) -> (Option<String>, bool) {
  if is_head || chunk_bytes == 0 {
    return (client_range.map(|s| s.to_string()), false);
  }
  let Some(raw) = client_range.map(|s| s.trim()).filter(|s| !s.is_empty()) else {
    return (None, false);
  };
  match raw.get(..6) {
    Some(prefix) if prefix.eq_ignore_ascii_case("bytes=") => {}
    _ => return (Some(raw.to_string()), false),
  }
  let spec = raw[6..].trim();
  if spec.contains(',') || spec.starts_with('-') {
    return (Some(raw.to_string()), false);
  }
  let Some((start_s, end_s)) = spec.split_once('-') else {
    return (Some(raw.to_string()), false);
  };
  let Ok(start) = start_s.trim().parse::<u64>() else {
    return (Some(raw.to_string()), false);
  };
  let end_trimmed = end_s.trim();
  if end_trimmed.is_empty() {
    let capped_end = start.saturating_add(chunk_bytes.saturating_sub(1));
    return (Some(format!("bytes={start}-{capped_end}")), true);
  }
  if let Ok(end) = end_trimmed.parse::<u64>() {
    if end >= start && end.saturating_sub(start).saturating_add(1) > chunk_bytes {
      let capped_end = start.saturating_add(chunk_bytes.saturating_sub(1));
      return (Some(format!("bytes={start}-{capped_end}")), true);
    }
    return (Some(format!("bytes={start}-{end}")), false);
  }
  (Some(raw.to_string()), false)
}

fn call_upstream_proxy(
  target: &YouTubeProxyTarget,
  is_head: bool,
  upstream_range: Option<&str>,
) -> Result<ureq::Response, ureq::Error> {
  let agent = shared_http_agent();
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
  if let Some(range_hdr) = upstream_range {
    up_req = up_req.set("Range", range_hdr);
  }
  match up_req.call() {
    Ok(r) => Ok(r),
    Err(ureq::Error::Status(_code, r)) => Ok(r),
    Err(err) => Err(err),
  }
}

fn refresh_proxy_target_transparently(
  token: &str,
  stale_url: &str,
  reason: &str,
) -> Option<YouTubeProxyTarget> {
  let current = proxy_targets().lock().ok()?.get(token).cloned()?;
  if current.refresh_attempts >= YT_MAX_PROXY_AUTO_REFRESHES {
    return None;
  }

  let lock = video_refresh_lock(&current.video_id);
  let _guard = lock.lock().ok()?;

  // Another concurrent request for the same token/video may already have refreshed it.
  if let Ok(map) = proxy_targets().lock() {
    if let Some(latest) = map.get(token) {
      if latest.upstream_url != stale_url {
        return Some(latest.clone());
      }
      if latest.refresh_attempts >= YT_MAX_PROXY_AUTO_REFRESHES {
        return None;
      }
    }
  }

  let old_host = extract_url_host(&current.upstream_url).unwrap_or_else(|| "?".to_string());
  let old_strategy = current.strategy_label.clone();

  // First try excluding the strategy that failed; if all alternatives fail, try once with no
  // exclusions so YouTube can assign a healthier CDN edge host (e.g. rr5-nx57 vs rr5-t8gs).
  let excluded = vec![old_strategy.clone()];
  let chosen = resolve_stream_inner(&current.video_id, current.max_res, &excluded)
    .or_else(|_| resolve_stream_inner(&current.video_id, current.max_res, &[]));

  let chosen = match chosen {
    Ok(c) => c,
    Err(err) => {
      push_yt_diag(
        "proxy_recover",
        Some(&current.video_id),
        false,
        format!(
          "FAILED reason={reason} oldStrategy={old_strategy} oldHost={old_host}: {err}"
        ),
      );
      if let Ok(mut map) = proxy_targets().lock() {
        if let Some(entry) = map.get_mut(token) {
          entry.refresh_attempts = entry.refresh_attempts.saturating_add(1);
        }
      }
      return None;
    }
  };

  let new_strategy = chosen.strategy_label.clone();
  let new_video_host = extract_url_host(&chosen.video_url).unwrap_or_else(|| "?".to_string());

  let mut updated_out: Option<YouTubeProxyTarget> = None;
  if let Ok(mut map) = proxy_targets().lock() {
    let is_audio = current.stream_kind == "adaptive-audio";
    if is_audio {
      if let Some((a_url, a_ua, a_ref, a_extra, a_mime)) = chosen.audio_pair.clone() {
        if let Some(entry) = map.get_mut(token) {
          entry.upstream_url = a_url;
          entry.user_agent = a_ua;
          entry.referer = a_ref;
          entry.extra_headers = a_extra;
          entry.mime_type = a_mime;
          entry.strategy_label = new_strategy.clone();
          entry.refresh_attempts = entry.refresh_attempts.saturating_add(1);
          entry.created_at = Instant::now();
          updated_out = Some(entry.clone());
        }
      }
      if let Some(ref pair_tok) = current.paired_token {
        if let Some(v_entry) = map.get_mut(pair_tok) {
          v_entry.upstream_url = chosen.video_url.clone();
          v_entry.user_agent = chosen.v_ua.clone();
          v_entry.referer = chosen.v_ref.clone();
          v_entry.extra_headers = chosen.v_extra.clone();
          v_entry.mime_type = chosen.v_mime.clone();
          v_entry.strategy_label = new_strategy.clone();
          v_entry.refresh_attempts = v_entry.refresh_attempts.saturating_add(1);
          v_entry.created_at = Instant::now();
        }
      }
    } else {
      let has_audio = chosen.audio_pair.is_some();
      if let Some(entry) = map.get_mut(token) {
        entry.upstream_url = chosen.video_url.clone();
        entry.user_agent = chosen.v_ua.clone();
        entry.referer = chosen.v_ref.clone();
        entry.extra_headers = chosen.v_extra.clone();
        entry.mime_type = chosen.v_mime.clone();
        entry.stream_kind = if has_audio {
          "adaptive-video".to_string()
        } else {
          "progressive".to_string()
        };
        entry.strategy_label = new_strategy.clone();
        entry.refresh_attempts = entry.refresh_attempts.saturating_add(1);
        entry.created_at = Instant::now();
        updated_out = Some(entry.clone());
      }
      if let (Some(pair_tok), Some((a_url, a_ua, a_ref, a_extra, a_mime))) =
        (current.paired_token.as_ref(), chosen.audio_pair)
      {
        if let Some(a_entry) = map.get_mut(pair_tok) {
          a_entry.upstream_url = a_url;
          a_entry.user_agent = a_ua;
          a_entry.referer = a_ref;
          a_entry.extra_headers = a_extra;
          a_entry.mime_type = a_mime;
          a_entry.strategy_label = new_strategy.clone();
          a_entry.refresh_attempts = a_entry.refresh_attempts.saturating_add(1);
          a_entry.created_at = Instant::now();
        }
      }
    }
  }

  push_yt_diag(
    "proxy_recover",
    Some(&current.video_id),
    updated_out.is_some(),
    format!(
      "reason={reason} {old_strategy}({old_host}) -> {new_strategy}({new_video_host}) updated={}",
      updated_out.is_some()
    ),
  );
  updated_out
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

  let Some(mut target) = target else {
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

  let client_range = request
    .headers()
    .iter()
    .find(|h| h.field.equiv("Range"))
    .map(|h| h.value.as_str().to_string());

  let chunk_bytes = if target.stream_kind == "adaptive-audio" {
    YT_PROXY_AUDIO_CHUNK_BYTES
  } else {
    YT_PROXY_VIDEO_CHUNK_BYTES
  };
  let (mut effective_range, mut range_capped) =
    cap_upstream_range(client_range.as_deref(), is_head, chunk_bytes);

  let mut up_result = call_upstream_proxy(&target, is_head, effective_range.as_deref());

  // Check if upstream failed with recoverable auth/expiry/transport status
  let mut needs_recover_reason: Option<String> = match &up_result {
    Ok(r) if matches!(r.status(), 403 | 410 | 404) => Some(format!("HTTP {}", r.status())),
    Err(err) => Some(format!("transport {err}")),
    _ => None,
  };

  // Fast bounded retry once before triggering full re-resolve
  if needs_recover_reason.is_some() && !is_head {
    std::thread::sleep(Duration::from_millis(60));
    let (retry_range, retry_capped) =
      cap_upstream_range(client_range.as_deref(), false, YT_PROXY_RETRY_CHUNK_BYTES);
    let retry_res = call_upstream_proxy(&target, false, retry_range.as_deref());
    let still_bad = match &retry_res {
      Ok(r) if matches!(r.status(), 403 | 410 | 404) => Some(format!("HTTP {}", r.status())),
      Err(err) => Some(format!("transport {err}")),
      _ => None,
    };
    if still_bad.is_none() {
      up_result = retry_res;
      effective_range = retry_range;
      range_capped = retry_capped;
      needs_recover_reason = None;
    } else {
      needs_recover_reason = still_bad;
      up_result = retry_res;
    }
  }

  // Transparent in-proxy re-resolve & retry before surfacing 403/code 4 to <video>
  if let Some(reason) = needs_recover_reason {
    if !is_head {
      let stale_url = target.upstream_url.clone();
      if let Some(refreshed) = refresh_proxy_target_transparently(&token, &stale_url, &reason) {
        if is_allowed_googlevideo_url(&refreshed.upstream_url) {
          target = refreshed;
          up_result = call_upstream_proxy(&target, false, effective_range.as_deref());
        }
      }
    }
  }

  let upstream_host = extract_url_host(&target.upstream_url).unwrap_or_else(|| "unknown".to_string());
  let up_resp = match up_result {
    Ok(r) => r,
    Err(err) => {
      push_yt_diag(
        "proxy",
        Some(&target.video_id),
        false,
        format!(
          "#{req_num} {method_label} ({}) strat={} host={upstream_host} range={} upRange={} -> 502 upstream error: {err}",
          target.stream_kind,
          target.strategy_label,
          client_range.as_deref().unwrap_or("none"),
          effective_range.as_deref().unwrap_or("none"),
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
        "#{req_num} {method_label} ({}) strat={} host={upstream_host} range={} upRange={} -> HTTP {status} ct={ct} len={content_len:?} body=\"{body_snip}\"",
        target.stream_kind,
        target.strategy_label,
        client_range.as_deref().unwrap_or("none"),
        effective_range.as_deref().unwrap_or("none"),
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

  if req_num <= 20 || client_range.as_deref().is_some_and(|r| r.starts_with("bytes=0-")) {
    push_yt_diag(
      "proxy",
      Some(&target.video_id),
      true,
      format!(
        "#{req_num} {method_label} ({}) strat={} host={upstream_host} range={} upRange={} capped={range_capped} -> HTTP {status} ct={ct} cr={} len={content_len:?}",
        target.stream_kind,
        target.strategy_label,
        client_range.as_deref().unwrap_or("none"),
        effective_range.as_deref().unwrap_or("none"),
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

fn register_proxy_target(target: YouTubeProxyTarget) -> Result<(String, String), String> {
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

  Ok((token.clone(), format!("http://127.0.0.1:{port}/yt-stream/{token}")))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeBinaryStatus {
  pub available: bool,
  pub connecting: bool,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct YouTubeCacheMeta {
  video_id: String,
  height: Option<u32>,
  width: Option<u32>,
  resolution_label: Option<String>,
  requested_max_res: Option<u32>,
  size_bytes: u64,
  cached_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeCacheStatusResult {
  pub video_id: String,
  pub cached: bool,
  pub local_path: Option<String>,
  pub size_bytes: u64,
  pub height: Option<u32>,
  pub width: Option<u32>,
  pub resolution_label: Option<String>,
  pub requested_max_res: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeCacheProgressPayload {
  pub video_id: String,
  pub phase: String,
  pub percent: f64,
  pub speed_text: Option<String>,
  pub eta_text: Option<String>,
  pub downloaded_bytes: u64,
  pub total_bytes: u64,
  pub resolution_label: Option<String>,
  pub error: Option<String>,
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

fn update_marker_path() -> PathBuf {
  youtube_bin_dir().join(".yt_engine_updated_at")
}

fn should_check_auto_update() -> bool {
  let path = update_marker_path();
  let Ok(content) = fs::read_to_string(&path) else {
    return true;
  };
  let Ok(last_secs) = content.trim().parse::<u64>() else {
    return true;
  };
  let now_secs = std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  now_secs.saturating_sub(last_secs) >= YT_AUTO_UPDATE_INTERVAL_SECS
}

fn mark_auto_update_checked() {
  let dir = youtube_bin_dir();
  let _ = fs::create_dir_all(&dir);
  let now_secs = std::time::SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  let _ = fs::write(update_marker_path(), now_secs.to_string());
}

fn collect_binary_status_sync() -> YouTubeBinaryStatus {
  let proxy_port = start_youtube_proxy_server();
  let cache_dir = Some(youtube_cache_dir().to_string_lossy().to_string());
  let connecting = YT_AUTO_SETUP_RUNNING.load(Ordering::Relaxed);
  if let Some(bin) = find_ytdlp_binary() {
    let version = read_ytdlp_version(&bin);
    YouTubeBinaryStatus {
      available: true,
      connecting,
      binary_path: Some(bin.to_string_lossy().to_string()),
      version,
      proxy_port,
      cache_dir,
      error: None,
    }
  } else {
    YouTubeBinaryStatus {
      available: false,
      connecting,
      binary_path: None,
      version: None,
      proxy_port,
      cache_dir,
      error: if connecting {
        None
      } else {
        Some("YouTube integration is disconnected.".to_string())
      },
    }
  }
}

fn update_binary_sync() -> YouTubeBinaryActionResult {
  let Some(mut bin) = find_ytdlp_binary() else {
    return YouTubeBinaryActionResult {
      ok: false,
      message: "YouTube engine is not installed yet.".to_string(),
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

  invalidate_ytdlp_version_cache();

  match out_res {
    Ok(out) => {
      if out.status.success() {
        mark_auto_update_checked();
      }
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
          "YouTube engine update check completed.".to_string()
        } else {
          combined
        },
        binary_path: Some(bin.to_string_lossy().to_string()),
        version,
      }
    }
    Err(err) => YouTubeBinaryActionResult {
      ok: false,
      message: format!("Failed to update YouTube engine: {err}"),
      binary_path: Some(bin.to_string_lossy().to_string()),
      version: None,
    },
  }
}

fn install_binary_sync() -> YouTubeBinaryActionResult {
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
      message: format!("Failed to create YouTube engine folder: {err}"),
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
        message: format!("Failed to download YouTube engine: {err}"),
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
          message: format!("Failed to write YouTube engine file: {err}"),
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
        message: format!("Failed to install YouTube engine ({err} / {err2})"),
        binary_path: None,
        version: None,
      };
    }
  }

  invalidate_ytdlp_version_cache();
  mark_auto_update_checked();
  let version = read_ytdlp_version(&dest);
  YouTubeBinaryActionResult {
    ok: version.is_some(),
    message: match &version {
      Some(v) => format!("YouTube engine ready (v{v})."),
      None => "Downloaded YouTube engine, but version check failed.".to_string(),
    },
    binary_path: Some(dest.to_string_lossy().to_string()),
    version,
  }
}

pub fn spawn_background_auto_setup() {
  if YT_AUTO_SETUP_RUNNING
    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
    .is_err()
  {
    return;
  }

  std::thread::spawn(|| {
    let _ = start_youtube_proxy_server();
    if find_ytdlp_binary().is_none() {
      let res = install_binary_sync();
      push_yt_diag(
        "auto_setup",
        None,
        res.ok,
        format!("auto_install ok={} msg=\"{}\"", res.ok, res.message),
      );
    } else if should_check_auto_update() {
      let res = update_binary_sync();
      push_yt_diag(
        "auto_setup",
        None,
        res.ok,
        format!(
          "auto_update ok={} ver={:?} msg=\"{}\"",
          res.ok,
          res.version,
          res.message.lines().next().unwrap_or("")
        ),
      );
    }
    YT_AUTO_SETUP_RUNNING.store(false, Ordering::SeqCst);
  });
}

#[tauri::command]
pub async fn yt_check_status() -> Result<YouTubeBinaryStatus, String> {
  tauri::async_runtime::spawn_blocking(collect_binary_status_sync)
    .await
    .map_err(|e| format!("yt_check_status task failed: {e}"))
}

#[tauri::command]
pub async fn yt_ensure_ready() -> Result<YouTubeBinaryStatus, String> {
  tauri::async_runtime::spawn_blocking(|| {
    let needs_setup = find_ytdlp_binary().is_none() || should_check_auto_update();
    if needs_setup {
      spawn_background_auto_setup();
    }
    collect_binary_status_sync()
  })
  .await
  .map_err(|e| format!("yt_ensure_ready task failed: {e}"))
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
  tauri::async_runtime::spawn_blocking(update_binary_sync)
    .await
    .map_err(|e| format!("yt_update_binary task failed: {e}"))
}

#[tauri::command]
pub async fn yt_install_binary() -> Result<YouTubeBinaryActionResult, String> {
  tauri::async_runtime::spawn_blocking(install_binary_sync)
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
    let bin = find_ytdlp_binary().ok_or_else(|| {
      spawn_background_auto_setup();
      "YouTube integration is connecting in the background. Please try again in a moment."
        .to_string()
    })?;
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
      .map_err(|e| format!("Failed to start YouTube search: {e}"))?;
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
        return Err(format!("YouTube search failed: {stderr}"));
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
    let bin = find_ytdlp_binary().ok_or_else(|| {
      spawn_background_auto_setup();
      "YouTube integration is connecting in the background. Please try again in a moment."
        .to_string()
    })?;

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
      .map_err(|e| format!("Failed to sync YouTube playlist: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let root: Value = serde_json::from_str(stdout.trim()).map_err(|e| {
      let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
      if stderr.is_empty() {
        format!("Invalid YouTube playlist response: {e}")
      } else {
        format!("YouTube playlist sync failed: {stderr}")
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
  let agent = shared_probe_agent();
  let mut req = agent
    .get(url)
    .set("Range", "bytes=0-16383")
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

  // Drain the 16KB probe slice fully so the socket returns cleanly to the keep-alive pool.
  let mut total_read = 0usize;
  let mut buf = [0u8; 4096];
  let mut reader = resp.into_reader();
  loop {
    match reader.read(&mut buf) {
      Ok(0) => break,
      Ok(n) => {
        total_read += n;
        if total_read >= 16_384 {
          break;
        }
      }
      Err(_) => break,
    }
  }
  if total_read == 0 {
    return Err("HTTP probe returned 0 media bytes".to_string());
  }
  Ok(format!(
    "HTTP {status} ct={ct} cr={cr} len={cl} read={total_read}B"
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

fn resolve_stream_inner(
  clean_id: &str,
  max_res: u32,
  exclude_strategies: &[String],
) -> Result<VerifiedYouTubeStreamChoice, String> {
  let bin = find_ytdlp_binary().ok_or_else(|| {
    spawn_background_auto_setup();
    let msg = "YouTube integration is connecting in the background. Please try again in a moment."
      .to_string();
    push_yt_diag("resolve", Some(clean_id), false, &msg);
    msg
  })?;
  let bin_display = bin.to_string_lossy().to_string();
  let bin_ver = read_ytdlp_version(&bin).unwrap_or_else(|| "unknown".to_string());

  let watch_url = format!("https://www.youtube.com/watch?v={clean_id}");
  // Prefer default-ipv4 first because it yields full 1080p/2160p adaptive streams immediately,
  // avoiding the 4-9s delay and 403-prone 360p progressive URLs seen with android_vr-ipv4 first.
  let client_strategies: &[(&str, &[&str])] = &[
    ("default-ipv4", &["--force-ipv4"]),
    (
      "tv_simply-ipv4",
      &["--force-ipv4", "--extractor-args", "youtube:player_client=tv_simply"],
    ),
    (
      "android_sdkless-ipv4",
      &["--force-ipv4", "--extractor-args", "youtube:player_client=android_sdkless"],
    ),
    ("default-autoip", &[]),
    (
      "tv,android-autoip",
      &["--extractor-args", "youtube:player_client=tv,android"],
    ),
    (
      "android_vr-ipv4",
      &["--force-ipv4", "--extractor-args", "youtube:player_client=android_vr"],
    ),
    (
      "android_vr-autoip",
      &["--extractor-args", "youtube:player_client=android_vr"],
    ),
  ];

  let mut verified_choice: Option<VerifiedYouTubeStreamChoice> = None;
  let mut strategy_errors: Vec<String> = Vec::new();

  for (label, extra_args) in client_strategies {
    if exclude_strategies.iter().any(|s| s.eq_ignore_ascii_case(label)) {
      continue;
    }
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
        push_yt_diag("resolve_attempt", Some(clean_id), false, &err_msg);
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
      push_yt_diag("resolve_attempt", Some(clean_id), false, &msg);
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
        push_yt_diag("resolve_attempt", Some(clean_id), false, &msg);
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
      push_yt_diag("resolve_attempt", Some(clean_id), false, &msg);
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
      push_yt_diag("resolve_attempt", Some(clean_id), false, &msg);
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
        push_yt_diag("probe_video", Some(clean_id), false, &msg);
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
        push_yt_diag("resolve_attempt", Some(clean_id), false, &msg);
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
      push_yt_diag("probe_audio", Some(clean_id), false, &msg);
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
      Some(clean_id),
      true,
      format!(
        "OK strategy={label} ({elapsed_ms}ms) ytdlp={bin_ver} maxRes={max_res} excluded={exclude_strategies:?} | video=[{v_desc}] host={v_host} probe=[{v_probe}] | audio=[{a_desc_log}] aProbe=[{a_probe_log}] | {fmt_summary}"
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

  verified_choice.ok_or_else(|| {
    let combined = if strategy_errors.is_empty() {
      "Could not resolve a playable YouTube stream.".to_string()
    } else {
      strategy_errors.join(" | ")
    };
    push_yt_diag(
      "resolve",
      Some(clean_id),
      false,
      format!("ALL_STRATEGIES_FAILED (ytdlp={bin_ver}, excluded={exclude_strategies:?}): {combined}"),
    );
    combined
  })
}

#[tauri::command]
pub async fn yt_resolve_stream(
  video_id: String,
  max_resolution: Option<u32>,
  exclude_strategies: Option<Vec<String>>,
) -> Result<YouTubeResolvedStreamPayload, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean_id = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean_id) {
      return Err("Invalid 11-character YouTube video ID.".to_string());
    }
    let max_res = normalize_max_resolution(max_resolution);
    let excluded = exclude_strategies.unwrap_or_default();
    let chosen = resolve_stream_inner(&clean_id, max_res, &excluded)
      .or_else(|err| {
        if !excluded.is_empty() {
          resolve_stream_inner(&clean_id, max_res, &[])
        } else {
          Err(err)
        }
      })?;

    let VerifiedYouTubeStreamChoice {
      info,
      strategy_label,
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

    let has_audio = audio_pair.is_some();
    let (video_token, proxy_url) = register_proxy_target(YouTubeProxyTarget {
      video_id: clean_id.clone(),
      stream_kind: if has_audio {
        "adaptive-video".to_string()
      } else {
        "progressive".to_string()
      },
      max_res,
      strategy_label: strategy_label.clone(),
      paired_token: None,
      upstream_url: video_url,
      user_agent: v_ua,
      referer: v_ref,
      extra_headers: v_extra,
      mime_type: v_mime.clone(),
      refresh_attempts: 0,
      created_at: Instant::now(),
    })?;

    let (audio_proxy_url, audio_mime_type) =
      if let Some((audio_url, a_ua, a_ref, a_extra, a_mime)) = audio_pair {
        let (audio_token, a_proxy) = register_proxy_target(YouTubeProxyTarget {
          video_id: clean_id.clone(),
          stream_kind: "adaptive-audio".to_string(),
          max_res,
          strategy_label: strategy_label.clone(),
          paired_token: Some(video_token.clone()),
          upstream_url: audio_url,
          user_agent: a_ua,
          referer: a_ref,
          extra_headers: a_extra,
          mime_type: a_mime.clone(),
          refresh_attempts: 0,
          created_at: Instant::now(),
        })?;
        if let Ok(mut map) = proxy_targets().lock() {
          if let Some(v_entry) = map.get_mut(&video_token) {
            v_entry.paired_token = Some(audio_token);
          }
        }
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
    let bin = find_ytdlp_binary().ok_or_else(|| {
      spawn_background_auto_setup();
      "YouTube integration is connecting in the background.".to_string()
    })?;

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

fn format_resolution_label(height: Option<u32>, width: Option<u32>) -> Option<String> {
  let h = height.unwrap_or(0);
  let w = width.unwrap_or(0);
  if h >= 2000 || w >= 3600 {
    Some("4K".to_string())
  } else if h >= 1400 || w >= 2500 {
    Some("1440p".to_string())
  } else if h >= 1000 || w >= 1800 {
    Some("1080p".to_string())
  } else if h >= 680 || w >= 1200 {
    Some("720p".to_string())
  } else if h >= 450 {
    Some("480p".to_string())
  } else if h >= 320 {
    Some("360p".to_string())
  } else if h > 0 {
    Some(format!("{h}p"))
  } else {
    None
  }
}

fn format_speed_bps(bps: f64) -> Option<String> {
  if !bps.is_finite() || bps <= 0.0 {
    return None;
  }
  if bps >= 1024.0 * 1024.0 * 1024.0 {
    Some(format!("{:.2} GB/s", bps / (1024.0 * 1024.0 * 1024.0)))
  } else if bps >= 1024.0 * 1024.0 {
    Some(format!("{:.1} MB/s", bps / (1024.0 * 1024.0)))
  } else if bps >= 1024.0 {
    Some(format!("{:.0} KB/s", bps / 1024.0))
  } else {
    Some(format!("{:.0} B/s", bps))
  }
}

fn format_eta_secs(secs: f64) -> Option<String> {
  if !secs.is_finite() || secs < 0.0 {
    return None;
  }
  let total = secs.round() as u64;
  let h = total / 3600;
  let m = (total % 3600) / 60;
  let s = total % 60;
  if h > 0 {
    Some(format!("{h}:{m:02}:{s:02}"))
  } else {
    Some(format!("{m:02}:{s:02}"))
  }
}

fn parse_opt_f64(raw: &str) -> Option<f64> {
  let clean = raw.trim().trim_end_matches('%').trim();
  if clean.is_empty() || clean.eq_ignore_ascii_case("na") || clean.eq_ignore_ascii_case("none") || clean.eq_ignore_ascii_case("unknown") {
    return None;
  }
  clean.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn parse_opt_u64(raw: &str) -> Option<u64> {
  parse_opt_f64(raw).map(|v| v.max(0.0).round() as u64)
}

fn parse_opt_u32(raw: &str) -> Option<u32> {
  parse_opt_f64(raw).and_then(|v| {
    if v > 0.0 && v <= u32::MAX as f64 {
      Some(v.round() as u32)
    } else {
      None
    }
  })
}

fn cache_meta_path(dir: &Path, video_id: &str) -> PathBuf {
  dir.join(format!("{video_id}.meta.json"))
}

fn read_cache_meta(dir: &Path, video_id: &str) -> Option<YouTubeCacheMeta> {
  let raw = fs::read_to_string(cache_meta_path(dir, video_id)).ok()?;
  serde_json::from_str::<YouTubeCacheMeta>(&raw).ok()
}

fn write_cache_meta(dir: &Path, meta: &YouTubeCacheMeta) {
  if let Ok(json) = serde_json::to_string_pretty(meta) {
    let _ = fs::write(cache_meta_path(dir, &meta.video_id), json);
  }
}

fn find_existing_cached_entry(video_id: &str) -> Option<(PathBuf, u64, Option<YouTubeCacheMeta>)> {
  let durable = youtube_cache_dir();
  let legacy = legacy_youtube_cache_dir();
  let dirs = if durable == legacy {
    vec![durable]
  } else {
    vec![durable, legacy]
  };
  for dir in dirs {
    let mp4 = dir.join(format!("{video_id}.mp4"));
    if let Ok(fs_meta) = fs::metadata(&mp4) {
      if fs_meta.is_file() && fs_meta.len() > 10_240 {
        let sidecar = read_cache_meta(&dir, video_id);
        return Some((mp4, fs_meta.len(), sidecar));
      }
    }
  }
  None
}

fn build_cache_status_for_id(video_id: &str) -> YouTubeCacheStatusResult {
  if let Some((path, size, sidecar)) = find_existing_cached_entry(video_id) {
    let height = sidecar.as_ref().and_then(|m| m.height);
    let width = sidecar.as_ref().and_then(|m| m.width);
    let resolution_label = sidecar
      .as_ref()
      .and_then(|m| m.resolution_label.clone())
      .or_else(|| format_resolution_label(height, width));
    let requested_max_res = sidecar.as_ref().and_then(|m| m.requested_max_res);
    YouTubeCacheStatusResult {
      video_id: video_id.to_string(),
      cached: true,
      local_path: Some(path.to_string_lossy().to_string()),
      size_bytes: size,
      height,
      width,
      resolution_label,
      requested_max_res,
    }
  } else {
    YouTubeCacheStatusResult {
      video_id: video_id.to_string(),
      cached: false,
      local_path: None,
      size_bytes: 0,
      height: None,
      width: None,
      resolution_label: None,
      requested_max_res: None,
    }
  }
}

fn cleanup_partial_cache_files(dir: &Path, video_id: &str) {
  let prefix = format!("{video_id}.part.");
  if let Ok(entries) = fs::read_dir(dir) {
    for entry in entries.flatten() {
      let path = entry.path();
      if path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with(&prefix))
      {
        let _ = fs::remove_file(path);
      }
    }
  }
}

fn delete_cached_files_for_id(video_id: &str) -> bool {
  let durable = youtube_cache_dir();
  let legacy = legacy_youtube_cache_dir();
  let dirs = if durable == legacy {
    vec![durable]
  } else {
    vec![durable, legacy]
  };
  let mut removed_any = false;
  for dir in dirs {
    let mp4 = dir.join(format!("{video_id}.mp4"));
    if mp4.is_file() && fs::remove_file(&mp4).is_ok() {
      removed_any = true;
    }
    let meta = cache_meta_path(&dir, video_id);
    if meta.is_file() {
      let _ = fs::remove_file(&meta);
    }
    cleanup_partial_cache_files(&dir, video_id);
  }
  removed_any
}

fn emit_cache_progress(app: &tauri::AppHandle, payload: YouTubeCacheProgressPayload) {
  let _ = app.emit("yt-cache-progress", payload);
}

fn run_cache_download_streaming(
  app: &tauri::AppHandle,
  bin: &Path,
  fmt: &str,
  ffmpeg_dir: Option<&Path>,
  part_str: &str,
  watch_url: &str,
  video_id: &str,
  extra: &[&str],
) -> Result<(bool, String, Option<u32>, Option<u32>), String> {
  let mut cmd = Command::new(bin);
  cmd.args([
    "--no-playlist",
    "--no-warnings",
    "--newline",
    "--progress",
    "--no-simulate",
    "--progress-template",
    "download:STITCH_PROG|%(progress._percent_str)s|%(progress.speed)s|%(progress.eta)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s",
    "--print",
    "after_move:STITCH_META|%(height)s|%(width)s",
    "-f",
    fmt,
    "--merge-output-format",
    "mp4",
  ]);
  if !extra.is_empty() {
    cmd.args(extra);
  }
  if let Some(ff_dir) = ffmpeg_dir {
    cmd.arg("--ffmpeg-location").arg(ff_dir);
  }
  cmd
    .args(["-o", part_str, "--", watch_url])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
  apply_no_window_flags_yt(&mut cmd);

  let mut child = cmd
    .spawn()
    .map_err(|e| format!("Failed to start YouTube download: {e}"))?;

  let stdout = child
    .stdout
    .take()
    .ok_or_else(|| "Failed to capture download stdout.".to_string())?;
  let stderr = child.stderr.take();

  let stderr_handle = std::thread::spawn(move || {
    let mut buf = String::new();
    if let Some(err_pipe) = stderr {
      let mut reader = BufReader::new(err_pipe);
      let _ = reader.read_to_string(&mut buf);
    }
    buf
  });

  let mut detected_height: Option<u32> = None;
  let mut detected_width: Option<u32> = None;
  let mut stream_idx: u32 = 0;
  let mut last_emit = Instant::now() - Duration::from_secs(1);
  let has_ffmpeg = ffmpeg_dir.is_some();

  let reader = BufReader::new(stdout);
  for line_res in reader.lines() {
    let Ok(line) = line_res else {
      break;
    };
    let trimmed = line.trim();
    if trimmed.is_empty() {
      continue;
    }

    if let Some(rest) = trimmed.strip_prefix("STITCH_META|") {
      let mut parts = rest.split('|');
      if let Some(hs) = parts.next() {
        if let Some(h) = parse_opt_u32(hs) {
          detected_height = Some(h);
        }
      }
      if let Some(ws) = parts.next() {
        if let Some(w) = parse_opt_u32(ws) {
          detected_width = Some(w);
        }
      }
      continue;
    }

    if let Some(rest) = trimmed.strip_prefix("STITCH_PROG|") {
      let parts: Vec<&str> = rest.split('|').collect();
      if parts.len() >= 6 {
        let raw_pct = parse_opt_f64(parts[0]).unwrap_or(0.0).clamp(0.0, 100.0);
        let speed_bps = parse_opt_f64(parts[1]);
        let eta_secs = parse_opt_f64(parts[2]);
        let dl_bytes = parse_opt_u64(parts[3]).unwrap_or(0);
        let total_bytes = parse_opt_u64(parts[4])
          .or_else(|| parse_opt_u64(parts[5]))
          .unwrap_or(0);

        let overall_pct = if has_ffmpeg {
          if stream_idx <= 1 {
            raw_pct * 0.88
          } else {
            (88.0 + raw_pct * 0.10).min(98.5)
          }
        } else {
          raw_pct.min(99.0)
        };

        if last_emit.elapsed() >= Duration::from_millis(120) || raw_pct >= 99.9 {
          last_emit = Instant::now();
          emit_cache_progress(
            app,
            YouTubeCacheProgressPayload {
              video_id: video_id.to_string(),
              phase: "downloading".to_string(),
              percent: overall_pct,
              speed_text: speed_bps.and_then(format_speed_bps),
              eta_text: eta_secs.and_then(format_eta_secs),
              downloaded_bytes: dl_bytes,
              total_bytes,
              resolution_label: format_resolution_label(detected_height, detected_width),
              error: None,
            },
          );
        }
      }
      continue;
    }

    if trimmed.contains("[download] Destination:") {
      stream_idx = stream_idx.saturating_add(1);
      continue;
    }

    if trimmed.contains("[Merger]")
      || trimmed.contains("[ExtractAudio]")
      || trimmed.contains("Merging formats into")
    {
      emit_cache_progress(
        app,
        YouTubeCacheProgressPayload {
          video_id: video_id.to_string(),
          phase: "merging".to_string(),
          percent: 99.0,
          speed_text: None,
          eta_text: None,
          downloaded_bytes: 0,
          total_bytes: 0,
          resolution_label: format_resolution_label(detected_height, detected_width),
          error: None,
        },
      );
    }
  }

  let status = child
    .wait()
    .map_err(|e| format!("Failed waiting for YouTube download: {e}"))?;
  let stderr_text = stderr_handle.join().unwrap_or_default().trim().to_string();

  Ok((status.success(), stderr_text, detected_height, detected_width))
}

#[tauri::command]
pub async fn yt_cache_video_locally(
  app: tauri::AppHandle,
  video_id: String,
  max_resolution: Option<u32>,
  force_redownload: Option<bool>,
) -> Result<YouTubeCacheStatusResult, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean_id = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean_id) {
      return Err("Invalid YouTube video ID.".to_string());
    }
    let max_res = normalize_max_resolution(max_resolution);
    let force = force_redownload.unwrap_or(false);

    if !force {
      let existing = build_cache_status_for_id(&clean_id);
      if existing.cached {
        let same_target = match existing.requested_max_res {
          Some(prev_res) => prev_res == max_res,
          None => max_resolution.is_none(),
        };
        if same_target {
          emit_cache_progress(
            &app,
            YouTubeCacheProgressPayload {
              video_id: clean_id.clone(),
              phase: "done".to_string(),
              percent: 100.0,
              speed_text: None,
              eta_text: None,
              downloaded_bytes: existing.size_bytes,
              total_bytes: existing.size_bytes,
              resolution_label: existing.resolution_label.clone(),
              error: None,
            },
          );
          return Ok(existing);
        }
      }
    }

    let bin = find_ytdlp_binary().ok_or_else(|| {
      spawn_background_auto_setup();
      "YouTube integration is connecting in the background. Please try again in a moment."
        .to_string()
    })?;

    let dir = youtube_cache_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create YouTube cache dir: {e}"))?;
    cleanup_partial_cache_files(&dir, &clean_id);

    let target_label = format_resolution_label(Some(max_res), None);
    emit_cache_progress(
      &app,
      YouTubeCacheProgressPayload {
        video_id: clean_id.clone(),
        phase: "starting".to_string(),
        percent: 0.0,
        speed_text: None,
        eta_text: None,
        downloaded_bytes: 0,
        total_bytes: 0,
        resolution_label: target_label.clone(),
        error: None,
      },
    );

    let final_path = dir.join(format!("{clean_id}.mp4"));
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

    let cache_strategies: &[&[&str]] = &[
      &["--force-ipv4"],
      &["--force-ipv4", "--extractor-args", "youtube:player_client=tv_simply"],
      &[],
      &["--force-ipv4", "--extractor-args", "youtube:player_client=android_vr"],
    ];

    let mut succeeded = false;
    let mut last_stderr = String::new();
    let mut detected_height: Option<u32> = None;
    let mut detected_width: Option<u32> = None;

    for strat in cache_strategies {
      cleanup_partial_cache_files(&dir, &clean_id);
      match run_cache_download_streaming(
        &app,
        &bin,
        &fmt,
        ffmpeg_dir.as_deref(),
        &part_str,
        &watch_url,
        &clean_id,
        strat,
      ) {
        Ok((ok, stderr, h, w)) => {
          last_stderr = stderr;
          if h.is_some() {
            detected_height = h;
          }
          if w.is_some() {
            detected_width = w;
          }
          if ok {
            succeeded = true;
            break;
          }
        }
        Err(e) => {
          last_stderr = e;
        }
      }
    }

    if !succeeded {
      cleanup_partial_cache_files(&dir, &clean_id);
      let msg = if last_stderr.is_empty() {
        "YouTube offline download failed.".to_string()
      } else {
        last_stderr
      };
      emit_cache_progress(
        &app,
        YouTubeCacheProgressPayload {
          video_id: clean_id.clone(),
          phase: "error".to_string(),
          percent: 0.0,
          speed_text: None,
          eta_text: None,
          downloaded_bytes: 0,
          total_bytes: 0,
          resolution_label: None,
          error: Some(msg.clone()),
        },
      );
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
      let msg = "YouTube download finished but output MP4 was not found.".to_string();
      emit_cache_progress(
        &app,
        YouTubeCacheProgressPayload {
          video_id: clean_id.clone(),
          phase: "error".to_string(),
          percent: 0.0,
          speed_text: None,
          eta_text: None,
          downloaded_bytes: 0,
          total_bytes: 0,
          resolution_label: None,
          error: Some(msg.clone()),
        },
      );
      push_yt_diag("cache", Some(&clean_id), false, &msg);
      return Err(msg);
    };

    let _ = fs::remove_file(&final_path);
    fs::rename(&dl_path, &final_path)
      .map_err(|e| format!("Failed to finalize cached YouTube MP4: {e}"))?;
    cleanup_partial_cache_files(&dir, &clean_id);

    // Clean up any stale legacy temp copy now that the durable copy is saved
    let legacy_mp4 = legacy_youtube_cache_dir().join(format!("{clean_id}.mp4"));
    if legacy_mp4 != final_path && legacy_mp4.is_file() {
      let _ = fs::remove_file(&legacy_mp4);
      let _ = fs::remove_file(cache_meta_path(&legacy_youtube_cache_dir(), &clean_id));
    }

    let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    let final_height = detected_height;
    let final_width = detected_width;
    let res_label = format_resolution_label(final_height, final_width)
      .or_else(|| format_resolution_label(Some(max_res), None));

    write_cache_meta(
      &dir,
      &YouTubeCacheMeta {
        video_id: clean_id.clone(),
        height: final_height,
        width: final_width,
        resolution_label: res_label.clone(),
        requested_max_res: Some(max_res),
        size_bytes: size,
        cached_at_ms: now_unix_ms(),
      },
    );

    emit_cache_progress(
      &app,
      YouTubeCacheProgressPayload {
        video_id: clean_id.clone(),
        phase: "done".to_string(),
        percent: 100.0,
        speed_text: None,
        eta_text: None,
        downloaded_bytes: size,
        total_bytes: size,
        resolution_label: res_label.clone(),
        error: None,
      },
    );

    push_yt_diag(
      "cache",
      Some(&clean_id),
      true,
      format!(
        "Cached locally: {} ({} bytes, res={:?}, reqMax={}p)",
        final_path.to_string_lossy(),
        size,
        res_label,
        max_res
      ),
    );
    Ok(YouTubeCacheStatusResult {
      video_id: clean_id,
      cached: true,
      local_path: Some(final_path.to_string_lossy().to_string()),
      size_bytes: size,
      height: final_height,
      width: final_width,
      resolution_label: res_label,
      requested_max_res: Some(max_res),
    })
  })
  .await
  .map_err(|e| format!("yt_cache_video_locally task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_delete_cached_video(video_id: String) -> Result<bool, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let clean = video_id.trim().to_string();
    if !is_valid_youtube_id(&clean) {
      return Err("Invalid YouTube video ID.".to_string());
    }
    let deleted = delete_cached_files_for_id(&clean);
    push_yt_diag(
      "cache_delete",
      Some(&clean),
      true,
      format!("deleted={deleted}"),
    );
    Ok(deleted)
  })
  .await
  .map_err(|e| format!("yt_delete_cached_video task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_delete_cached_videos(video_ids: Vec<String>) -> Result<Vec<String>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let mut deleted_ids = Vec::new();
    for id in video_ids {
      let clean = id.trim().to_string();
      if !is_valid_youtube_id(&clean) {
        continue;
      }
      if delete_cached_files_for_id(&clean) {
        deleted_ids.push(clean);
      }
    }
    push_yt_diag(
      "cache_delete",
      None,
      true,
      format!("bulk_deleted={}", deleted_ids.len()),
    );
    Ok(deleted_ids)
  })
  .await
  .map_err(|e| format!("yt_delete_cached_videos task failed: {e}"))?
}

#[tauri::command]
pub async fn yt_check_cached_videos(
  video_ids: Vec<String>,
) -> Result<Vec<YouTubeCacheStatusResult>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let mut results = Vec::new();
    for id in video_ids {
      let clean = id.trim().to_string();
      if !is_valid_youtube_id(&clean) {
        continue;
      }
      results.push(build_cache_status_for_id(&clean));
    }
    Ok(results)
  })
  .await
  .map_err(|e| format!("yt_check_cached_videos task failed: {e}"))?
}
