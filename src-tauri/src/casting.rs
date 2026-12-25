use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;

static CAST_HTTP_AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static CAST_SERVER_PORT: OnceLock<Mutex<Option<u16>>> = OnceLock::new();
static CAST_ACTIVE_MEDIA: OnceLock<Mutex<Option<ActiveCastMedia>>> = OnceLock::new();
static CAST_DEVICES_CACHE: OnceLock<Mutex<HashMap<String, CastDeviceInfo>>> = OnceLock::new();
static CAST_TOKEN_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone)]
struct ActiveCastMedia {
  token: String,
  path: String,
  title: String,
  mime: String,
  is_photo: bool,
  size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastCapabilities {
  pub is_windows: bool,
  pub supports_miracast: bool,
  pub supports_dlna: bool,
  pub supports_roku: bool,
  pub supports_kodi: bool,
  pub supports_chromecast_discovery: bool,
  pub supports_lan_web_player: bool,
  pub supports_multi_monitor: bool,
  pub lan_ip: Option<String>,
  pub server_port: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastDeviceInfo {
  pub id: String,
  pub name: String,
  pub protocol: String, // "dlna" | "roku" | "chromecast" | "kodi"
  pub host: String,
  pub port: u16,
  pub model: String,
  pub manufacturer: String,
  pub control_url: Option<String>,
  pub rendering_control_url: Option<String>,
  pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastStreamInfo {
  pub token: String,
  pub lan_ip: String,
  pub port: u16,
  pub media_url: String,
  pub watch_url: String,
  pub title: String,
  pub mime: String,
  pub is_photo: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastSendResult {
  pub ok: bool,
  pub mode: String, // "direct" | "browser" | "message"
  pub message: String,
  pub watch_url: String,
  pub media_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastMonitorInfo {
  pub index: usize,
  pub name: String,
  pub width: u32,
  pub height: u32,
  pub x: i32,
  pub y: i32,
  pub is_primary: bool,
}

fn http_agent() -> &'static ureq::Agent {
  CAST_HTTP_AGENT.get_or_init(|| {
    ureq::AgentBuilder::new()
      .timeout_connect(Duration::from_millis(1800))
      .timeout_read(Duration::from_millis(3200))
      .build()
  })
}

fn device_cache() -> &'static Mutex<HashMap<String, CastDeviceInfo>> {
  CAST_DEVICES_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn active_media_slot() -> &'static Mutex<Option<ActiveCastMedia>> {
  CAST_ACTIVE_MEDIA.get_or_init(|| Mutex::new(None))
}

fn server_port_slot() -> &'static Mutex<Option<u16>> {
  CAST_SERVER_PORT.get_or_init(|| Mutex::new(None))
}

fn generate_token() -> String {
  let seq = CAST_TOKEN_SEQ.fetch_add(1, Ordering::Relaxed);
  let nanos = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_nanos())
    .unwrap_or(0);
  let pid = std::process::id();
  format!("{:x}{:x}{:x}", pid, seq, nanos & 0xFFFF_FFFF)
}

fn detect_lan_ip() -> Option<String> {
  // UDP connect never sends packets; it only asks the OS routing table for our primary LAN interface IP.
  for probe in ["8.8.8.8:80", "192.168.1.1:80", "10.0.0.1:80", "172.16.0.1:80"] {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
      if sock.connect(probe).is_ok() {
        if let Ok(local) = sock.local_addr() {
          if let IpAddr::V4(ip) = local.ip() {
            if !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local() {
              return Some(ip.to_string());
            }
          }
        }
      }
    }
  }
  None
}

fn guess_mime_and_kind(path: &str) -> (&'static str, bool) {
  let lower = path.to_ascii_lowercase();
  if lower.ends_with(".mp4") || lower.ends_with(".m4v") {
    ("video/mp4", false)
  } else if lower.ends_with(".mov") {
    ("video/quicktime", false)
  } else if lower.ends_with(".webm") {
    ("video/webm", false)
  } else if lower.ends_with(".mkv") {
    ("video/x-matroska", false)
  } else if lower.ends_with(".avi") {
    ("video/x-msvideo", false)
  } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
    ("image/jpeg", true)
  } else if lower.ends_with(".png") {
    ("image/png", true)
  } else if lower.ends_with(".webp") {
    ("image/webp", true)
  } else if lower.ends_with(".gif") {
    ("image/gif", true)
  } else if lower.ends_with(".bmp") {
    ("image/bmp", true)
  } else if lower.ends_with(".heic") {
    ("image/heic", true)
  } else if lower.ends_with(".avif") {
    ("image/avif", true)
  } else {
    ("application/octet-stream", false)
  }
}

fn percent_encode(s: &str) -> String {
  let mut out = String::with_capacity(s.len() + 16);
  for b in s.bytes() {
    match b {
      b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
        out.push(b as char);
      }
      _ => {
        out.push('%');
        out.push_str(&format!("{:02X}", b));
      }
    }
  }
  out
}

fn escape_xml(s: &str) -> String {
  let mut out = String::with_capacity(s.len());
  for c in s.chars() {
    match c {
      '&' => out.push_str("&amp;"),
      '<' => out.push_str("&lt;"),
      '>' => out.push_str("&gt;"),
      '"' => out.push_str("&quot;"),
      '\'' => out.push_str("&apos;"),
      _ => out.push(c),
    }
  }
  out
}

fn escape_html(s: &str) -> String {
  escape_xml(s)
}

fn query_param(url: &str, key: &str) -> Option<String> {
  let q = url.split_once('?')?.1;
  for pair in q.split('&') {
    if let Some((k, v)) = pair.split_once('=') {
      if k == key {
        return Some(v.to_string());
      }
    }
  }
  None
}

fn make_header(name: &str, value: &str) -> Option<tiny_http::Header> {
  tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()).ok()
}

fn parse_range_header(range_val: &str, total_size: u64) -> Option<(u64, u64)> {
  if total_size == 0 {
    return None;
  }
  let trimmed = range_val.trim();
  let spec = trimmed.strip_prefix("bytes=")?;
  let first = spec.split(',').next()?.trim();
  let (start_s, end_s) = first.split_once('-')?;
  if start_s.is_empty() {
    let suffix: u64 = end_s.parse().ok()?;
    let len = suffix.min(total_size);
    return Some((total_size - len, total_size - 1));
  }
  let start: u64 = start_s.parse().ok()?;
  if start >= total_size {
    return None;
  }
  let end = if end_s.is_empty() {
    total_size - 1
  } else {
    end_s.parse::<u64>().ok()?.min(total_size - 1)
  };
  if end < start {
    return None;
  }
  Some((start, end))
}

fn build_watch_html(title: &str, media_url: &str, is_photo: bool) -> String {
  let safe_title = escape_html(title);
  let safe_url = escape_html(media_url);
  let media_markup = if is_photo {
    format!(r#"<img id="m" src="{safe_url}" alt="{safe_title}" />"#)
  } else {
    format!(
      r#"<video id="m" src="{safe_url}" controls autoplay playsinline x-webkit-airplay="allow"></video>"#
    )
  };
  format!(
    r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{safe_title} | StitchDVR TV</title>
<style>
  html,body{{margin:0;padding:0;width:100%;height:100%;background:#000;color:#fff;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}}
  #wrap{{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000}}
  video,img{{max-width:100vw;max-height:100vh;width:100%;height:100%;object-fit:contain;background:#000}}
  #bar{{position:fixed;top:0;left:0;right:0;padding:12px 18px;background:linear-gradient(to bottom,rgba(0,0,0,.78),transparent);display:flex;align-items:center;justify-content:space-between;gap:12px;transition:opacity .35s}}
  #bar.hide{{opacity:0;pointer-events:none}}
  .title{{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
  button{{background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:8px;padding:6px 12px;font-size:12px;cursor:pointer}}
  button:hover{{background:rgba(255,255,255,.28)}}
</style>
</head>
<body>
<div id="wrap">{media_markup}</div>
<div id="bar">
  <div class="title">{safe_title}</div>
  <div><button id="fsBtn">Fullscreen</button></div>
</div>
<script>
const bar=document.getElementById('bar');
let tm;
function bump(){{bar.classList.remove('hide');clearTimeout(tm);tm=setTimeout(()=>bar.classList.add('hide'),3200);}}
document.addEventListener('mousemove',bump);
document.addEventListener('touchstart',bump);
bump();
document.getElementById('fsBtn').onclick=()=>{{
  if(!document.fullscreenElement){{document.documentElement.requestFullscreen?.().catch(()=>{{}});}}
  else{{document.exitFullscreen?.().catch(()=>{{}});}}
}};
</script>
</body>
</html>"#
  )
}

fn handle_cast_http_request(request: tiny_http::Request) {
  let method = request.method().clone();
  let url = request.url().to_string();

  if method == tiny_http::Method::Options {
    let mut headers = Vec::new();
    if let Some(h) = make_header("Access-Control-Allow-Origin", "*") {
      headers.push(h);
    }
    if let Some(h) = make_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS") {
      headers.push(h);
    }
    if let Some(h) = make_header("Access-Control-Allow-Headers", "Range, Content-Type") {
      headers.push(h);
    }
    let resp = tiny_http::Response::new(tiny_http::StatusCode(204), headers, std::io::empty(), Some(0), None);
    let _ = request.respond(resp);
    return;
  }

  let is_head = method == tiny_http::Method::Head;
  if !is_head && method != tiny_http::Method::Get {
    let _ = request.respond(tiny_http::Response::from_string("Method not allowed").with_status_code(405));
    return;
  }

  let path_part = url.split('?').next().unwrap_or("/");
  let token = match query_param(&url, "t") {
    Some(t) => t,
    None => {
      let _ = request.respond(tiny_http::Response::from_string("Missing stream token").with_status_code(403));
      return;
    }
  };

  let active = match active_media_slot().lock() {
    Ok(guard) => guard.clone(),
    Err(_) => None,
  };
  let media = match active {
    Some(m) if m.token == token => m,
    _ => {
      let _ = request.respond(tiny_http::Response::from_string("Stream expired or unavailable").with_status_code(404));
      return;
    }
  };

  if path_part == "/status" {
    let body = serde_json::json!({
      "title": media.title,
      "mime": media.mime,
      "isPhoto": media.is_photo,
      "size": media.size,
    })
    .to_string();
    let mut headers = Vec::new();
    if let Some(h) = make_header("Content-Type", "application/json; charset=utf-8") {
      headers.push(h);
    }
    if let Some(h) = make_header("Access-Control-Allow-Origin", "*") {
      headers.push(h);
    }
    let len = body.len();
    let resp = tiny_http::Response::new(
      tiny_http::StatusCode(200),
      headers,
      std::io::Cursor::new(body),
      Some(len),
      None,
    );
    let _ = request.respond(resp);
    return;
  }

  if path_part == "/watch" || path_part == "/" {
    let media_rel = format!("/media?t={}", media.token);
    let html = build_watch_html(&media.title, &media_rel, media.is_photo);
    let mut headers = Vec::new();
    if let Some(h) = make_header("Content-Type", "text/html; charset=utf-8") {
      headers.push(h);
    }
    if let Some(h) = make_header("Cache-Control", "no-store") {
      headers.push(h);
    }
    let len = html.len();
    let resp = tiny_http::Response::new(
      tiny_http::StatusCode(200),
      headers,
      std::io::Cursor::new(html),
      Some(len),
      None,
    );
    let _ = request.respond(resp);
    return;
  }

  if path_part != "/media" {
    let _ = request.respond(tiny_http::Response::from_string("Not found").with_status_code(404));
    return;
  }

  let mut file = match File::open(&media.path) {
    Ok(f) => f,
    Err(_) => {
      let _ = request.respond(tiny_http::Response::from_string("Media file not accessible").with_status_code(404));
      return;
    }
  };
  let total_size = file.metadata().map(|m| m.len()).unwrap_or(media.size);

  let range_header = request
    .headers()
    .iter()
    .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case("Range"))
    .map(|h| h.value.as_str().to_string());

  let (status_code, start, end) = if let Some(r) = range_header {
    if let Some((s, e)) = parse_range_header(&r, total_size) {
      (206u16, s, e)
    } else {
      let mut headers = Vec::new();
      if let Some(h) = make_header("Content-Range", &format!("bytes */{total_size}")) {
        headers.push(h);
      }
      let resp = tiny_http::Response::new(
        tiny_http::StatusCode(416),
        headers,
        std::io::empty(),
        Some(0),
        None,
      );
      let _ = request.respond(resp);
      return;
    }
  } else {
    (200u16, 0, total_size.saturating_sub(1))
  };

  let content_len = if total_size == 0 {
    0
  } else {
    end.saturating_sub(start) + 1
  };

  let mut headers = Vec::new();
  if let Some(h) = make_header("Content-Type", &media.mime) {
    headers.push(h);
  }
  if let Some(h) = make_header("Accept-Ranges", "bytes") {
    headers.push(h);
  }
  if let Some(h) = make_header("Access-Control-Allow-Origin", "*") {
    headers.push(h);
  }
  if let Some(h) = make_header("transferMode.dlna.org", if media.is_photo { "Interactive" } else { "Streaming" }) {
    headers.push(h);
  }
  if let Some(h) = make_header(
    "contentFeatures.dlna.org",
    "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000",
  ) {
    headers.push(h);
  }
  if status_code == 206 {
    if let Some(h) = make_header("Content-Range", &format!("bytes {start}-{end}/{total_size}")) {
      headers.push(h);
    }
  }

  if is_head {
    let resp = tiny_http::Response::new(
      tiny_http::StatusCode(status_code),
      headers,
      std::io::empty(),
      Some(content_len as usize),
      None,
    );
    let _ = request.respond(resp);
    return;
  }

  if start > 0 {
    let _ = file.seek(SeekFrom::Start(start));
  }
  let reader: Box<dyn Read + Send> = Box::new(file.take(content_len));
  let resp = tiny_http::Response::new(
    tiny_http::StatusCode(status_code),
    headers,
    reader,
    Some(content_len as usize),
    None,
  );
  let _ = request.respond(resp);
}

pub fn ensure_cast_server() -> Result<u16, String> {
  if let Ok(guard) = server_port_slot().lock() {
    if let Some(port) = *guard {
      return Ok(port);
    }
  }

  let server = tiny_http::Server::http("0.0.0.0:0")
    .map_err(|e| format!("Failed to start local cast streaming server: {e}"))?;
  let port = server
    .server_addr()
    .to_ip()
    .map(|a| a.port())
    .ok_or_else(|| "Could not determine cast server port".to_string())?;

  if let Ok(mut guard) = server_port_slot().lock() {
    *guard = Some(port);
  }

  thread::spawn(move || {
    for req in server.incoming_requests() {
      thread::spawn(move || {
        handle_cast_http_request(req);
      });
    }
  });

  Ok(port)
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
  let open = format!("<{tag}");
  let close = format!("</{tag}>");
  let lower = xml.to_ascii_lowercase();
  let open_l = open.to_ascii_lowercase();
  let close_l = close.to_ascii_lowercase();
  let mut search_from = 0usize;
  while let Some(pos) = lower[search_from..].find(&open_l) {
    let abs = search_from + pos;
    let after = abs + open_l.len();
    let next_ch = xml.as_bytes().get(after).copied().unwrap_or(b' ');
    if next_ch == b'>' || next_ch == b' ' || next_ch == b'\t' || next_ch == b'\r' || next_ch == b'\n' {
      if let Some(gt) = xml[after..].find('>') {
        let val_start = after + gt + 1;
        if let Some(end_rel) = lower[val_start..].find(&close_l) {
          let raw = xml[val_start..val_start + end_rel].trim();
          return Some(unescape_xml(raw));
        }
      }
    }
    search_from = after;
  }
  None
}

fn unescape_xml(s: &str) -> String {
  s.replace("&amp;", "&")
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .replace("&quot;", "\"")
    .replace("&apos;", "'")
}

fn resolve_url(base: &str, path_or_url: &str) -> String {
  let trimmed = path_or_url.trim();
  if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
    return trimmed.to_string();
  }
  let scheme_end = base.find("://").map(|i| i + 3).unwrap_or(0);
  let origin_end = base[scheme_end..]
    .find('/')
    .map(|i| scheme_end + i)
    .unwrap_or(base.len());
  let origin = &base[..origin_end];
  if trimmed.starts_with('/') {
    format!("{origin}{trimmed}")
  } else {
    format!("{origin}/{trimmed}")
  }
}

fn parse_host_port(url: &str) -> (String, u16) {
  let without_scheme = url
    .strip_prefix("http://")
    .or_else(|| url.strip_prefix("https://"))
    .unwrap_or(url);
  let host_port = without_scheme.split('/').next().unwrap_or("");
  if let Some((h, p)) = host_port.rsplit_once(':') {
    (h.to_string(), p.parse().unwrap_or(80))
  } else {
    (host_port.to_string(), 80)
  }
}

fn extract_upnp_service_control_url(xml: &str, service_match: &str, location_url: &str) -> Option<String> {
  let lower = xml.to_ascii_lowercase();
  let needle = service_match.to_ascii_lowercase();
  let mut offset = 0usize;
  while let Some(rel) = lower[offset..].find("<service>") {
    let start = offset + rel;
    let end_rel = match lower[start..].find("</service>") {
      Some(e) => e,
      None => break,
    };
    let block = &xml[start..start + end_rel];
    if block.to_ascii_lowercase().contains(&needle) {
      if let Some(ctrl) = extract_xml_tag(block, "controlURL") {
        if !ctrl.is_empty() {
          return Some(resolve_url(location_url, &ctrl));
        }
      }
    }
    offset = start + end_rel + 10;
  }
  None
}

fn fetch_dlna_device_info(location_url: &str) -> Option<CastDeviceInfo> {
  let resp = http_agent().get(location_url).call().ok()?;
  let xml = resp.into_string().ok()?;
  let av_ctrl = extract_upnp_service_control_url(&xml, "avtransport", location_url)?;
  let rc_ctrl = extract_upnp_service_control_url(&xml, "renderingcontrol", location_url);
  let friendly = extract_xml_tag(&xml, "friendlyName").unwrap_or_else(|| "DLNA TV".to_string());
  let manufacturer = extract_xml_tag(&xml, "manufacturer").unwrap_or_default();
  let model = extract_xml_tag(&xml, "modelName").unwrap_or_else(|| "Media Renderer".to_string());
  let (host, port) = parse_host_port(location_url);
  Some(CastDeviceInfo {
    id: format!("dlna:{host}:{port}"),
    name: friendly,
    protocol: "dlna".to_string(),
    host,
    port,
    model,
    manufacturer,
    control_url: Some(av_ctrl),
    rendering_control_url: rc_ctrl,
    note: None,
  })
}

fn fetch_roku_device_info(location_url: &str) -> Option<CastDeviceInfo> {
  let (host, port) = parse_host_port(location_url);
  let info_url = format!("http://{host}:{port}/query/device-info");
  let resp = http_agent().get(&info_url).call().ok()?;
  let xml = resp.into_string().ok()?;
  let name = extract_xml_tag(&xml, "user-device-name")
    .or_else(|| extract_xml_tag(&xml, "friendly-device-name"))
    .or_else(|| extract_xml_tag(&xml, "default-device-name"))
    .unwrap_or_else(|| format!("Roku ({host})"));
  let model = extract_xml_tag(&xml, "model-name").unwrap_or_else(|| "Roku Player".to_string());
  let manufacturer = extract_xml_tag(&xml, "vendor-name").unwrap_or_else(|| "Roku".to_string());
  Some(CastDeviceInfo {
    id: format!("roku:{host}:{port}"),
    name,
    protocol: "roku".to_string(),
    host,
    port,
    model,
    manufacturer,
    control_url: Some(format!("http://{host}:{port}")),
    rendering_control_url: None,
    note: Some("Direct video launch uses Roku Media Assistant if installed, or opens TV web view.".to_string()),
  })
}

fn discover_ssdp_locations(st: &str, listen_ms: u64) -> Vec<String> {
  let mut locations = Vec::new();
  let sock = match UdpSocket::bind("0.0.0.0:0") {
    Ok(s) => s,
    Err(_) => return locations,
  };
  let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));
  let _ = sock.set_broadcast(true);

  let msg = format!(
    "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {st}\r\n\r\n"
  );
  let target: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(239, 255, 255, 250)), 1900);
  let _ = sock.send_to(msg.as_bytes(), target);
  let _ = sock.send_to(msg.as_bytes(), target);

  let deadline = Instant::now() + Duration::from_millis(listen_ms);
  let mut buf = [0u8; 4096];
  while Instant::now() < deadline {
    match sock.recv_from(&mut buf) {
      Ok((n, _src)) => {
        let text = String::from_utf8_lossy(&buf[..n]);
        for line in text.lines() {
          if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("location") {
              let loc = v.trim().to_string();
              if !loc.is_empty() && !locations.contains(&loc) {
                locations.push(loc);
              }
            }
          }
        }
      }
      Err(_) => {
        // timeout tick; continue until deadline
      }
    }
  }
  locations
}

fn parse_dns_name(packet: &[u8], mut pos: usize) -> Option<(String, usize)> {
  let mut labels = Vec::new();
  let mut jumped = false;
  let mut next_pos = pos;
  let mut guard = 0usize;
  while pos < packet.len() && guard < 64 {
    guard += 1;
    let len = packet[pos];
    if len == 0 {
      if !jumped {
        next_pos = pos + 1;
      }
      return Some((labels.join("."), next_pos));
    }
    if (len & 0xC0) == 0xC0 {
      if pos + 1 >= packet.len() {
        return None;
      }
      let ptr = (((len & 0x3F) as usize) << 8) | (packet[pos + 1] as usize);
      if !jumped {
        next_pos = pos + 2;
      }
      pos = ptr;
      jumped = true;
      continue;
    }
    let l = len as usize;
    pos += 1;
    if pos + l > packet.len() {
      return None;
    }
    labels.push(String::from_utf8_lossy(&packet[pos..pos + l]).to_string());
    pos += l;
  }
  None
}

fn build_mdns_ptr_query(service: &str) -> Vec<u8> {
  let mut p = Vec::with_capacity(64);
  // Transaction ID, Flags, QDCOUNT=1, ANCOUNT=0, NSCOUNT=0, ARCOUNT=0
  p.extend_from_slice(&[0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  for part in service.split('.') {
    if part.is_empty() {
      continue;
    }
    p.push(part.len() as u8);
    p.extend_from_slice(part.as_bytes());
  }
  p.push(0x00);
  // QTYPE=PTR (12), QCLASS=IN (1)
  p.extend_from_slice(&[0x00, 0x0C, 0x00, 0x01]);
  p
}

fn discover_chromecasts_mdns(listen_ms: u64) -> Vec<CastDeviceInfo> {
  let mut results = Vec::new();
  let sock = match UdpSocket::bind("0.0.0.0:0") {
    Ok(s) => s,
    Err(_) => return results,
  };
  let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));
  let mdns_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(224, 0, 0, 251)), 5353);
  let query = build_mdns_ptr_query("_googlecast._tcp.local");
  let _ = sock.send_to(&query, mdns_addr);

  let mut by_ip: HashMap<String, CastDeviceInfo> = HashMap::new();
  let deadline = Instant::now() + Duration::from_millis(listen_ms);
  let mut buf = [0u8; 4096];

  while Instant::now() < deadline {
    let (n, src) = match sock.recv_from(&mut buf) {
      Ok(pair) => pair,
      Err(_) => continue,
    };
    let pkt = &buf[..n];
    if pkt.len() < 12 {
      continue;
    }
    let qdcount = u16::from_be_bytes([pkt[4], pkt[5]]) as usize;
    let ancount = u16::from_be_bytes([pkt[6], pkt[7]]) as usize;
    let nscount = u16::from_be_bytes([pkt[8], pkt[9]]) as usize;
    let arcount = u16::from_be_bytes([pkt[10], pkt[11]]) as usize;

    let mut pos = 12usize;
    for _ in 0..qdcount {
      if let Some((_n, next)) = parse_dns_name(pkt, pos) {
        if next + 4 > pkt.len() {
          pos = pkt.len();
          break;
        }
        pos = next + 4;
      } else {
        break;
      }
    }

    let mut friendly_name: Option<String> = None;
    let mut model_name: Option<String> = None;
    let mut srv_port: u16 = 8009;
    let mut ip_str = src.ip().to_string();
    let mut looks_like_cast = false;

    let total_rr = ancount + nscount + arcount;
    for _ in 0..total_rr {
      let (rr_name, after_name) = match parse_dns_name(pkt, pos) {
        Some(v) => v,
        None => break,
      };
      if after_name + 10 > pkt.len() {
        break;
      }
      let rtype = u16::from_be_bytes([pkt[after_name], pkt[after_name + 1]]);
      let rdlen = u16::from_be_bytes([pkt[after_name + 8], pkt[after_name + 9]]) as usize;
      let rdata_start = after_name + 10;
      let rdata_end = rdata_start + rdlen;
      if rdata_end > pkt.len() {
        break;
      }
      if rr_name.to_ascii_lowercase().contains("_googlecast") {
        looks_like_cast = true;
      }

      if rtype == 16 {
        // TXT
        let mut tpos = rdata_start;
        while tpos < rdata_end {
          let tlen = pkt[tpos] as usize;
          tpos += 1;
          if tpos + tlen > rdata_end {
            break;
          }
          let kv = String::from_utf8_lossy(&pkt[tpos..tpos + tlen]);
          if let Some(val) = kv.strip_prefix("fn=") {
            friendly_name = Some(val.to_string());
            looks_like_cast = true;
          } else if let Some(val) = kv.strip_prefix("md=") {
            model_name = Some(val.to_string());
          }
          tpos += tlen;
        }
      } else if rtype == 33 && rdlen >= 6 {
        // SRV
        srv_port = u16::from_be_bytes([pkt[rdata_start + 4], pkt[rdata_start + 5]]);
      } else if rtype == 1 && rdlen == 4 {
        // A
        ip_str = format!(
          "{}.{}.{}.{}",
          pkt[rdata_start], pkt[rdata_start + 1], pkt[rdata_start + 2], pkt[rdata_start + 3]
        );
      }

      pos = rdata_end;
    }

    if looks_like_cast {
      let id = format!("chromecast:{ip_str}:{srv_port}");
      by_ip.entry(ip_str.clone()).or_insert(CastDeviceInfo {
        id,
        name: friendly_name.unwrap_or_else(|| format!("Chromecast ({ip_str})")),
        protocol: "chromecast".to_string(),
        host: ip_str,
        port: srv_port,
        model: model_name.unwrap_or_else(|| "Google Cast".to_string()),
        manufacturer: "Google".to_string(),
        control_url: None,
        rendering_control_url: None,
        note: Some("Opens the stream page in Chrome or Edge so you can click Cast with full seek and audio.".to_string()),
      });
    }
  }

  for (_k, dev) in by_ip {
    results.push(dev);
  }
  results
}

fn probe_kodi(host: &str, port: u16) -> Option<CastDeviceInfo> {
  let url = format!("http://{host}:{port}/jsonrpc");
  let payload = serde_json::json!({
    "jsonrpc": "2.0",
    "method": "Application.GetProperties",
    "params": { "properties": ["name", "version"] },
    "id": 1
  })
  .to_string();
  let resp = http_agent()
    .post(&url)
    .set("Content-Type", "application/json")
    .send_string(&payload)
    .ok()?;
  let text = resp.into_string().ok()?;
  let val: serde_json::Value = serde_json::from_str(&text).ok()?;
  let name = val
    .pointer("/result/name")
    .and_then(|v| v.as_str())
    .unwrap_or("Kodi")
    .to_string();
  let major = val
    .pointer("/result/version/major")
    .and_then(|v| v.as_u64())
    .unwrap_or(0);
  Some(CastDeviceInfo {
    id: format!("kodi:{host}:{port}"),
    name: format!("{name} ({host})"),
    protocol: "kodi".to_string(),
    host: host.to_string(),
    port,
    model: if major > 0 { format!("Kodi v{major}") } else { "Media Station".to_string() },
    manufacturer: "XBMC / Kodi".to_string(),
    control_url: Some(url),
    rendering_control_url: None,
    note: None,
  })
}

fn soap_request(control_url: &str, service_urn: &str, action: &str, inner_xml: &str) -> Result<String, String> {
  let body = format!(
    r#"<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:{action} xmlns:u="{service_urn}">{inner_xml}</u:{action}></s:Body></s:Envelope>"#
  );
  let soap_action = format!("\"{service_urn}#{action}\"");
  let resp = http_agent()
    .post(control_url)
    .set("Content-Type", "text/xml; charset=\"utf-8\"")
    .set("SOAPAction", &soap_action)
    .send_string(&body)
    .map_err(|e| format!("TV command {action} failed: {e}"))?;
  resp
    .into_string()
    .map_err(|e| format!("TV response read failed: {e}"))
}

fn format_hms(secs: f64) -> String {
  let total = secs.max(0.0).floor() as u64;
  let h = total / 3600;
  let m = (total % 3600) / 60;
  let s = total % 60;
  format!("{h:02}:{m:02}:{s:02}")
}

fn open_url_in_browser(url: &str, prefer_cast_browser: bool) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    if prefer_cast_browser {
      // Try Chrome first, then Edge (both have built-in Google Cast senders!)
      for exe in ["chrome", "msedge"] {
        if Command::new("cmd")
          .args(["/C", "start", "", exe, url])
          .spawn()
          .is_ok()
        {
          return Ok(());
        }
      }
    }
    Command::new("cmd")
      .args(["/C", "start", "", url])
      .spawn()
      .map_err(|e| format!("Could not open browser: {e}"))?;
    return Ok(());
  }
  #[cfg(target_os = "macos")]
  {
    let _ = prefer_cast_browser;
    Command::new("open")
      .arg(url)
      .spawn()
      .map_err(|e| format!("Could not open browser: {e}"))?;
    return Ok(());
  }
  #[cfg(not(any(target_os = "windows", target_os = "macos")))]
  {
    let _ = prefer_cast_browser;
    Command::new("xdg-open")
      .arg(url)
      .spawn()
      .map_err(|e| format!("Could not open browser: {e}"))?;
    return Ok(());
  }
}

#[tauri::command]
pub fn cast_get_capabilities() -> CastCapabilities {
  let server_port = server_port_slot().lock().ok().and_then(|g| *g);
  CastCapabilities {
    is_windows: cfg!(target_os = "windows"),
    supports_miracast: cfg!(target_os = "windows"),
    supports_dlna: true,
    supports_roku: true,
    supports_kodi: true,
    supports_chromecast_discovery: true,
    supports_lan_web_player: true,
    supports_multi_monitor: true,
    lan_ip: detect_lan_ip(),
    server_port,
  }
}

#[tauri::command]
pub async fn cast_discover_devices() -> Result<Vec<CastDeviceInfo>, String> {
  let found = tauri::async_runtime::spawn_blocking(|| {
    let dlna_handle = thread::spawn(|| {
      let mut locs = discover_ssdp_locations("urn:schemas-upnp-org:device:MediaRenderer:1", 1700);
      if locs.is_empty() {
        locs = discover_ssdp_locations("ssdp:all", 1500);
      }
      let mut devs = Vec::new();
      for loc in locs.into_iter().take(24) {
        if let Some(d) = fetch_dlna_device_info(&loc) {
          devs.push(d);
        }
      }
      devs
    });

    let roku_handle = thread::spawn(|| {
      let locs = discover_ssdp_locations("roku:ecp", 1600);
      let mut devs = Vec::new();
      for loc in locs.into_iter().take(12) {
        if let Some(d) = fetch_roku_device_info(&loc) {
          devs.push(d);
        }
      }
      devs
    });

    let cast_handle = thread::spawn(|| discover_chromecasts_mdns(1700));

    let mut all = Vec::new();
    if let Ok(v) = dlna_handle.join() {
      all.extend(v);
    }
    if let Ok(v) = roku_handle.join() {
      all.extend(v);
    }
    if let Ok(v) = cast_handle.join() {
      all.extend(v);
    }

    let mut dedup: HashMap<String, CastDeviceInfo> = HashMap::new();
    for d in all {
      dedup.insert(d.id.clone(), d);
    }

    if let Ok(mut cache) = device_cache().lock() {
      for (k, v) in &dedup {
        cache.insert(k.clone(), v.clone());
      }
    }

    let mut list: Vec<CastDeviceInfo> = dedup.into_values().collect();
    list.sort_by(|a, b| {
      a.protocol
        .cmp(&b.protocol)
        .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    list
  })
  .await
  .map_err(|e| format!("Network discovery failed: {e}"))?;

  Ok(found)
}

#[tauri::command]
pub async fn cast_add_custom_device(host: String, port: Option<u16>, kind: String) -> Result<CastDeviceInfo, String> {
  let clean_host = host
    .trim()
    .trim_start_matches("http://")
    .trim_start_matches("https://")
    .split('/')
    .next()
    .unwrap_or("")
    .to_string();
  if clean_host.is_empty() {
    return Err("Enter a valid IP address or hostname.".to_string());
  }

  let dev = tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
    "kodi" => probe_kodi(&clean_host, port.unwrap_or(8080))
      .ok_or_else(|| format!("No Kodi media station responded at {clean_host}:{}", port.unwrap_or(8080))),
    "roku" => {
      let loc = format!("http://{clean_host}:{}/", port.unwrap_or(8060));
      fetch_roku_device_info(&loc)
        .ok_or_else(|| format!("No Roku device responded at {clean_host}:{}", port.unwrap_or(8060)))
    }
    "dlna" => {
      let trimmed_url = if host.trim().starts_with("http") {
        host.trim().to_string()
      } else {
        format!("http://{clean_host}:{}/description.xml", port.unwrap_or(49152))
      };
      fetch_dlna_device_info(&trimmed_url)
        .ok_or_else(|| format!("No DLNA MediaRenderer XML found at {trimmed_url}"))
    }
    _ => Err("Unsupported device type.".to_string()),
  })
  .await
  .map_err(|e| format!("Device probe failed: {e}"))??;

  if let Ok(mut cache) = device_cache().lock() {
    cache.insert(dev.id.clone(), dev.clone());
  }
  Ok(dev)
}

#[tauri::command]
pub fn cast_start_stream(file_path: String, title: Option<String>) -> Result<CastStreamInfo, String> {
  let clean = file_path.trim().to_string();
  if clean.is_empty() {
    return Err("No local media file is selected to stream.".to_string());
  }
  let path_obj = Path::new(&clean);
  if !path_obj.exists() {
    return Err(format!("Media file not found: {clean}"));
  }
  let size = path_obj.metadata().map(|m| m.len()).unwrap_or(0);
  let (mime, is_photo) = guess_mime_and_kind(&clean);
  let display_title = title
    .filter(|t| !t.trim().is_empty())
    .unwrap_or_else(|| {
      path_obj
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("StitchDVR Media")
        .to_string()
    });

  let port = ensure_cast_server()?;
  let lan_ip = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
  let token = generate_token();

  if let Ok(mut slot) = active_media_slot().lock() {
    *slot = Some(ActiveCastMedia {
      token: token.clone(),
      path: clean,
      title: display_title.clone(),
      mime: mime.to_string(),
      is_photo,
      size,
    });
  }

  let media_url = format!("http://{lan_ip}:{port}/media?t={token}");
  let watch_url = format!("http://{lan_ip}:{port}/watch?t={token}");
  Ok(CastStreamInfo {
    token,
    lan_ip,
    port,
    media_url,
    watch_url,
    title: display_title,
    mime: mime.to_string(),
    is_photo,
  })
}

#[tauri::command]
pub fn cast_stop_stream() -> Result<(), String> {
  if let Ok(mut slot) = active_media_slot().lock() {
    *slot = None;
  }
  Ok(())
}

#[tauri::command]
pub async fn cast_send_media(
  device_id: String,
  file_path: String,
  title: Option<String>,
  start_sec: Option<f64>,
) -> Result<CastSendResult, String> {
  let stream = cast_start_stream(file_path, title)?;
  let dev = device_cache()
    .lock()
    .ok()
    .and_then(|m| m.get(&device_id).cloned())
    .ok_or_else(|| "Selected device was not found. Click Scan Network and try again.".to_string())?;

  let watch_url = stream.watch_url.clone();
  let media_url = stream.media_url.clone();
  let media_title = stream.title.clone();
  let mime = stream.mime.clone();
  let is_photo = stream.is_photo;

  tauri::async_runtime::spawn_blocking(move || match dev.protocol.as_str() {
    "dlna" => {
      let ctrl = dev
        .control_url
        .as_deref()
        .ok_or_else(|| "This DLNA device does not advertise an AVTransport control URL.".to_string())?;
      let upnp_class = if is_photo {
        "object.item.imageItem.photo"
      } else {
        "object.item.videoItem.movie"
      };
      let protocol_info = format!("http-get:*:{mime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0");
      let didl = format!(
        r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>{}</dc:title><upnp:class>{upnp_class}</upnp:class><res protocolInfo="{protocol_info}">{}</res></item></DIDL-Lite>"#,
        escape_xml(&media_title),
        escape_xml(&media_url)
      );
      let set_args = format!(
        "<InstanceID>0</InstanceID><CurrentURI>{}</CurrentURI><CurrentURIMetaData>{}</CurrentURIMetaData>",
        escape_xml(&media_url),
        escape_xml(&didl)
      );
      soap_request(
        ctrl,
        "urn:schemas-upnp-org:service:AVTransport:1",
        "SetAVTransportURI",
        &set_args,
      )?;
      let _ = soap_request(
        ctrl,
        "urn:schemas-upnp-org:service:AVTransport:1",
        "Play",
        "<InstanceID>0</InstanceID><Speed>1</Speed>",
      );
      if let Some(sec) = start_sec {
        if sec > 1.0 && !is_photo {
          let seek_args = format!(
            "<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>{}</Target>",
            format_hms(sec)
          );
          let _ = soap_request(
            ctrl,
            "urn:schemas-upnp-org:service:AVTransport:1",
            "Seek",
            &seek_args,
          );
        }
      }
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!("Now playing on {}.", dev.name),
        watch_url,
        media_url,
      })
    }
    "roku" => {
      let base = format!("http://{}:{}", dev.host, dev.port);
      let kind_flag = if is_photo { "p" } else { "v" };
      let url = format!(
        "{base}/input/15985?t={kind_flag}&u={}&videoName={}&videoFormat=mp4",
        percent_encode(&media_url),
        percent_encode(&media_title)
      );
      match http_agent().post(&url).call() {
        Ok(_) => Ok(CastSendResult {
          ok: true,
          mode: "direct".to_string(),
          message: format!("Sent to {} (Roku Media Assistant channel 15985).", dev.name),
          watch_url,
          media_url,
        }),
        Err(_) => Ok(CastSendResult {
          ok: false,
          mode: "message".to_string(),
          message: format!(
            "Install the free Media Assistant channel on {} for direct launch, or open the LAN Stream URL in your Roku or TV browser.",
            dev.name
          ),
          watch_url,
          media_url,
        }),
      }
    }
    "kodi" => {
      let rpc_url = dev
        .control_url
        .as_deref()
        .unwrap_or("")
        .to_string();
      let payload = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "Player.Open",
        "params": { "item": { "file": media_url } },
        "id": 1
      })
      .to_string();
      http_agent()
        .post(&rpc_url)
        .set("Content-Type", "application/json")
        .send_string(&payload)
        .map_err(|e| format!("Kodi playback failed: {e}"))?;
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!("Now playing on Kodi ({}).", dev.name),
        watch_url,
        media_url,
      })
    }
    "chromecast" => {
      open_url_in_browser(&watch_url, true)?;
      Ok(CastSendResult {
        ok: true,
        mode: "browser".to_string(),
        message: format!(
          "Opened the stream page in Chrome or Edge. Click Menu then Cast and choose {}.",
          dev.name
        ),
        watch_url,
        media_url,
      })
    }
    _ => Err("Unsupported cast protocol.".to_string()),
  })
  .await
  .map_err(|e| format!("Cast task error: {e}"))?
}

#[tauri::command]
pub async fn cast_control(
  device_id: String,
  action: String, // "play" | "pause" | "stop" | "seek" | "volume" | "mute"
  value: Option<f64>,
) -> Result<(), String> {
  let dev = device_cache()
    .lock()
    .ok()
    .and_then(|m| m.get(&device_id).cloned())
    .ok_or_else(|| "Device not found.".to_string())?;

  tauri::async_runtime::spawn_blocking(move || match dev.protocol.as_str() {
    "dlna" => {
      let av = dev
        .control_url
        .as_deref()
        .ok_or_else(|| "Missing AVTransport control URL.".to_string())?;
      match action.as_str() {
        "play" => {
          soap_request(
            av,
            "urn:schemas-upnp-org:service:AVTransport:1",
            "Play",
            "<InstanceID>0</InstanceID><Speed>1</Speed>",
          )?;
        }
        "pause" => {
          soap_request(
            av,
            "urn:schemas-upnp-org:service:AVTransport:1",
            "Pause",
            "<InstanceID>0</InstanceID>",
          )?;
        }
        "stop" => {
          soap_request(
            av,
            "urn:schemas-upnp-org:service:AVTransport:1",
            "Stop",
            "<InstanceID>0</InstanceID>",
          )?;
        }
        "seek" => {
          let target = format_hms(value.unwrap_or(0.0));
          soap_request(
            av,
            "urn:schemas-upnp-org:service:AVTransport:1",
            "Seek",
            &format!("<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>{target}</Target>"),
          )?;
        }
        "volume" => {
          if let Some(rc) = dev.rendering_control_url.as_deref() {
            let vol = value.unwrap_or(50.0).clamp(0.0, 100.0).round() as u32;
            soap_request(
              rc,
              "urn:schemas-upnp-org:service:RenderingControl:1",
              "SetVolume",
              &format!("<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>{vol}</DesiredVolume>"),
            )?;
          }
        }
        "mute" => {
          if let Some(rc) = dev.rendering_control_url.as_deref() {
            let muted = if value.unwrap_or(0.0) > 0.5 { 1 } else { 0 };
            soap_request(
              rc,
              "urn:schemas-upnp-org:service:RenderingControl:1",
              "SetMute",
              &format!("<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>{muted}</DesiredMute>"),
            )?;
          }
        }
        _ => {}
      }
      Ok(())
    }
    "roku" => {
      let base = format!("http://{}:{}", dev.host, dev.port);
      let key = match action.as_str() {
        "play" | "pause" => "Play",
        "stop" => "Back",
        "mute" => "VolumeMute",
        _ => return Ok(()),
      };
      let _ = http_agent().post(&format!("{base}/keypress/{key}")).call();
      Ok(())
    }
    "kodi" => {
      let rpc = dev.control_url.as_deref().unwrap_or("");
      let payload = match action.as_str() {
        "play" | "pause" => serde_json::json!({
          "jsonrpc": "2.0",
          "method": "Player.PlayPause",
          "params": { "playerid": 1 },
          "id": 2
        }),
        "stop" => serde_json::json!({
          "jsonrpc": "2.0",
          "method": "Player.Stop",
          "params": { "playerid": 1 },
          "id": 3
        }),
        "volume" => serde_json::json!({
          "jsonrpc": "2.0",
          "method": "Application.SetVolume",
          "params": { "volume": value.unwrap_or(50.0).clamp(0.0, 100.0).round() as u32 },
          "id": 4
        }),
        "mute" => serde_json::json!({
          "jsonrpc": "2.0",
          "method": "Application.SetMute",
          "params": { "mute": value.unwrap_or(0.0) > 0.5 },
          "id": 5
        }),
        _ => return Ok(()),
      };
      let _ = http_agent()
        .post(rpc)
        .set("Content-Type", "application/json")
        .send_string(&payload.to_string());
      Ok(())
    }
    _ => Ok(()),
  })
  .await
  .map_err(|e| format!("Cast control failed: {e}"))?
}

#[tauri::command]
pub fn cast_open_miracast() -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    Command::new("cmd")
      .args(["/C", "start", "", "ms-settings-connectabledevices:devicediscovery"])
      .spawn()
      .map_err(|e| format!("Could not open Windows Wireless Display picker: {e}"))?;
    return Ok(());
  }
  #[cfg(not(target_os = "windows"))]
  {
    Err("Miracast is only available on Windows 10 and Windows 11.".to_string())
  }
}

#[tauri::command]
pub fn cast_list_monitors(app: tauri::AppHandle) -> Result<Vec<CastMonitorInfo>, String> {
  let monitors = app
    .available_monitors()
    .map_err(|e| format!("Failed to list monitors: {e}"))?;
  let primary_name = app
    .primary_monitor()
    .ok()
    .flatten()
    .and_then(|m| m.name().cloned());

  let mut out = Vec::new();
  for (idx, m) in monitors.into_iter().enumerate() {
    let raw_name = m
      .name()
      .cloned()
      .unwrap_or_else(|| format!("Display {}", idx + 1));
    let is_primary = primary_name.as_ref().map(|p| p == &raw_name).unwrap_or(idx == 0);
    let size = m.size();
    let pos = m.position();
    out.push(CastMonitorInfo {
      index: idx,
      name: raw_name,
      width: size.width,
      height: size.height,
      x: pos.x,
      y: pos.y,
      is_primary,
    });
  }
  Ok(out)
}

#[tauri::command]
pub fn cast_open_tv_window(
  app: tauri::AppHandle,
  media_path: String,
  title: Option<String>,
  monitor_index: usize,
) -> Result<(), String> {
  let clean = media_path.trim().to_string();
  if clean.is_empty() || !Path::new(&clean).exists() {
    return Err("Select a local video or photo before opening the TV output window.".to_string());
  }
  let monitors = app
    .available_monitors()
    .map_err(|e| format!("Failed to list monitors: {e}"))?;
  let mon = monitors
    .get(monitor_index)
    .or_else(|| monitors.first())
    .ok_or_else(|| "No monitor found.".to_string())?;
  let pos = mon.position();
  let size = mon.size();

  if let Some(existing) = app.get_webview_window("tv-output") {
    let _ = existing.close();
    std::thread::sleep(Duration::from_millis(150));
  }

  let url_str = format!("index.html?standaloneMedia={}", percent_encode(&clean));
  let win_title = title.unwrap_or_else(|| "StitchDVR TV Display".to_string());

  tauri::WebviewWindowBuilder::new(&app, "tv-output", tauri::WebviewUrl::App(url_str.into()))
    .title(&format!("{win_title} | TV Output"))
    .position(pos.x as f64, pos.y as f64)
    .inner_size(size.width.max(640) as f64, size.height.max(360) as f64)
    .decorations(false)
    .fullscreen(true)
    .build()
    .map_err(|e| format!("Failed to open TV display window: {e}"))?;

  Ok(())
}

#[tauri::command]
pub fn cast_open_in_browser(url: String, prefer_cast_browser: bool) -> Result<(), String> {
  let trimmed = url.trim();
  if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
    return Err("Invalid stream URL.".to_string());
  }
  open_url_in_browser(trimmed, prefer_cast_browser)
}
