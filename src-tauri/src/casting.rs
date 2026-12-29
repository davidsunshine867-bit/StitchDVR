use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;

static CAST_HTTP_AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static CAST_SERVER_PORT: OnceLock<Mutex<Option<u16>>> = OnceLock::new();
static CAST_ACTIVE_MEDIA: OnceLock<Mutex<Option<ActiveCastMedia>>> = OnceLock::new();
static CAST_ACTIVE_MIRROR: OnceLock<Mutex<Option<ActiveLiveMirror>>> = OnceLock::new();
static CAST_V2_SESSION: OnceLock<Mutex<Option<CastV2Handle>>> = OnceLock::new();
static CAST_DEVICES_CACHE: OnceLock<Mutex<HashMap<String, CastDeviceInfo>>> = OnceLock::new();
static CAST_TOKEN_SEQ: AtomicU64 = AtomicU64::new(1);
static CAST_REQ_ID_SEQ: AtomicU64 = AtomicU64::new(1);
// Requests received from other devices, used to tell a blocked connection from a playback failure.
static CAST_REMOTE_HITS: AtomicU64 = AtomicU64::new(0);

const CHROMECAST_DEFAULT_RECEIVER_APP_ID: &str = "CC1AD845";
// Chromecast expects transport streams to carry audio, so the live mirror sends a silent track.
#[cfg(target_os = "windows")]
const SILENT_AUDIO_INPUT: &str = "anullsrc=r=48000:cl=stereo";
const CAST_NS_CONN: &str = "urn:x-cast:com.google.cast.tp.connection";
const CAST_NS_HEARTBEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const CAST_NS_RECEIVER: &str = "urn:x-cast:com.google.cast.receiver";
const CAST_NS_MEDIA: &str = "urn:x-cast:com.google.cast.media";

struct ActiveLiveMirror {
  token: String,
  dir: PathBuf,
  child: Child,
  capture_source: String,
  layout_mode: String,
  width: u32,
  height: u32,
  fps: u32,
  layer_count: usize,
  watch_url: String,
  hls_url: String,
}

struct CastV2Handle {
  device_id: String,
  tx: Sender<CastV2Cmd>,
}

enum CastV2Cmd {
  Play,
  Pause,
  Stop,
  Seek(f64),
  Volume(f64),
  Mute(bool),
  Disconnect,
  // Close this connection but leave the TV's player running for a new cast to the same device
  Release,
}

enum CastLoadState {
  Playing,
  Failed(String),
  Pending,
}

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
  pub supports_chromecast_direct: bool,
  pub supports_live_mirror: bool,
  pub supports_lan_web_player: bool,
  pub supports_multi_monitor: bool,
  pub lan_ip: Option<String>,
  pub server_port: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastLayerConfig {
  pub source: String,
  pub monitor_index: Option<usize>,
  pub x_pct: f64,
  pub y_pct: f64,
  pub w_pct: f64,
  pub h_pct: f64,
  pub opacity: Option<f64>,
  pub fit: Option<String>,
  pub border_px: Option<u32>,
  pub border_color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastLayoutConfig {
  pub layout_mode: Option<String>,
  pub output_width: Option<u32>,
  pub output_height: Option<u32>,
  pub fps: Option<u32>,
  pub bitrate_kbps: Option<u32>,
  pub show_cursor: Option<bool>,
  pub background_color: Option<String>,
  pub layers: Option<Vec<CastLayerConfig>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMirrorInfo {
  pub active: bool,
  pub token: String,
  pub hls_url: String,
  pub watch_url: String,
  pub capture_source: String,
  pub layout_mode: String,
  pub width: u32,
  pub height: u32,
  pub fps: u32,
  pub layer_count: usize,
  pub message: String,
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

fn active_mirror_slot() -> &'static Mutex<Option<ActiveLiveMirror>> {
  CAST_ACTIVE_MIRROR.get_or_init(|| Mutex::new(None))
}

fn cast_v2_slot() -> &'static Mutex<Option<CastV2Handle>> {
  CAST_V2_SESSION.get_or_init(|| Mutex::new(None))
}

fn next_cast_req_id() -> u64 {
  CAST_REQ_ID_SEQ.fetch_add(1, Ordering::Relaxed)
}

fn find_ffmpeg_sidecar() -> Option<PathBuf> {
  crate::find_sidecar_binary(&[
    "ffmpeg-x86_64-pc-windows-msvc.exe",
    "ffmpeg.exe",
    "ffmpeg",
  ])
}

// =========================================================================
// Minimal Pure-Rust CastV2 Wire Codec & Native TLS Session (Chromecast)
// =========================================================================

struct CastMessage {
  source_id: String,
  destination_id: String,
  namespace: String,
  payload_utf8: String,
}

fn pb_write_varint(out: &mut Vec<u8>, mut val: u64) {
  loop {
    let mut byte = (val & 0x7F) as u8;
    val >>= 7;
    if val != 0 {
      byte |= 0x80;
    }
    out.push(byte);
    if val == 0 {
      break;
    }
  }
}

fn pb_write_string(out: &mut Vec<u8>, field_num: u8, s: &str) {
  let tag = ((field_num as u64) << 3) | 2;
  pb_write_varint(out, tag);
  pb_write_varint(out, s.len() as u64);
  out.extend_from_slice(s.as_bytes());
}

fn pb_read_varint(buf: &[u8], pos: &mut usize) -> Option<u64> {
  let mut result: u64 = 0;
  let mut shift: u32 = 0;
  loop {
    if *pos >= buf.len() || shift > 63 {
      return None;
    }
    let b = buf[*pos];
    *pos += 1;
    result |= ((b & 0x7F) as u64) << shift;
    if (b & 0x80) == 0 {
      return Some(result);
    }
    shift += 7;
  }
}

fn castv2_encode(msg: &CastMessage) -> Vec<u8> {
  let mut body = Vec::with_capacity(
    64 + msg.source_id.len() + msg.destination_id.len() + msg.namespace.len() + msg.payload_utf8.len(),
  );
  // field 1: protocol_version = 0 (CASTV2_1_0)
  pb_write_varint(&mut body, 1 << 3);
  pb_write_varint(&mut body, 0);
  pb_write_string(&mut body, 2, &msg.source_id);
  pb_write_string(&mut body, 3, &msg.destination_id);
  pb_write_string(&mut body, 4, &msg.namespace);
  // field 5: payload_type = 0 (STRING)
  pb_write_varint(&mut body, 5 << 3);
  pb_write_varint(&mut body, 0);
  pb_write_string(&mut body, 6, &msg.payload_utf8);

  let mut frame = Vec::with_capacity(4 + body.len());
  frame.extend_from_slice(&(body.len() as u32).to_be_bytes());
  frame.extend_from_slice(&body);
  frame
}

fn castv2_decode(body: &[u8]) -> Option<CastMessage> {
  let mut pos = 0usize;
  let mut source_id = String::new();
  let mut destination_id = String::new();
  let mut namespace = String::new();
  let mut payload_utf8 = String::new();

  while pos < body.len() {
    let key = pb_read_varint(body, &mut pos)?;
    let field_num = key >> 3;
    let wire_type = key & 0x07;
    match wire_type {
      0 => {
        let _ = pb_read_varint(body, &mut pos)?;
      }
      2 => {
        let len = pb_read_varint(body, &mut pos)? as usize;
        let end = pos.checked_add(len)?;
        if end > body.len() {
          return None;
        }
        let slice = &body[pos..end];
        pos = end;
        match field_num {
          2 => source_id = String::from_utf8_lossy(slice).to_string(),
          3 => destination_id = String::from_utf8_lossy(slice).to_string(),
          4 => namespace = String::from_utf8_lossy(slice).to_string(),
          6 => payload_utf8 = String::from_utf8_lossy(slice).to_string(),
          _ => {}
        }
      }
      1 => {
        pos = pos.checked_add(8)?;
      }
      5 => {
        pos = pos.checked_add(4)?;
      }
      _ => return None,
    }
  }

  Some(CastMessage {
    source_id,
    destination_id,
    namespace,
    payload_utf8,
  })
}

fn castv2_send_raw<S: Write>(
  stream: &mut S,
  source_id: &str,
  dest_id: &str,
  namespace: &str,
  payload: &str,
) -> Result<(), String> {
  let msg = CastMessage {
    source_id: source_id.to_string(),
    destination_id: dest_id.to_string(),
    namespace: namespace.to_string(),
    payload_utf8: payload.to_string(),
  };
  let bytes = castv2_encode(&msg);
  stream
    .write_all(&bytes)
    .map_err(|e| format!("CastV2 send failed: {e}"))?;
  let _ = stream.flush();
  Ok(())
}

fn castv2_try_read_msg<S: Read>(stream: &mut S) -> Result<Option<CastMessage>, String> {
  let mut len_buf = [0u8; 4];
  match stream.read(&mut len_buf[..1]) {
    Ok(0) => return Err("Chromecast closed the connection.".to_string()),
    Ok(_) => {}
    Err(ref e) if e.kind() == io::ErrorKind::WouldBlock || e.kind() == io::ErrorKind::TimedOut => {
      return Ok(None);
    }
    Err(e) => return Err(format!("CastV2 read failed: {e}")),
  }
  stream
    .read_exact(&mut len_buf[1..4])
    .map_err(|e| format!("CastV2 header read failed: {e}"))?;
  let msg_len = u32::from_be_bytes(len_buf) as usize;
  if msg_len == 0 || msg_len > 2 * 1024 * 1024 {
    return Err("Invalid CastV2 frame length.".to_string());
  }
  let mut body = vec![0u8; msg_len];
  stream
    .read_exact(&mut body)
    .map_err(|e| format!("CastV2 body read failed: {e}"))?;
  Ok(castv2_decode(&body))
}

fn disconnect_cast_v2_session() {
  if let Ok(mut slot) = cast_v2_slot().lock() {
    if let Some(handle) = slot.take() {
      let _ = handle.tx.send(CastV2Cmd::Disconnect);
    }
  }
}

fn release_cast_v2_session_for(device_id: &str) {
  if let Ok(mut slot) = cast_v2_slot().lock() {
    if let Some(handle) = slot.take() {
      // Stopping the player here would race with, and could kill, the new cast to the same device.
      let cmd = if handle.device_id == device_id {
        CastV2Cmd::Release
      } else {
        CastV2Cmd::Disconnect
      };
      let _ = handle.tx.send(cmd);
    }
  }
}

fn classify_cast_media_message(val: &serde_json::Value) -> CastLoadState {
  let kind = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
  let detail = val
    .get("detailedErrorCode")
    .and_then(|v| v.as_i64())
    .map(|c| format!(" (Chromecast error {c})"))
    .unwrap_or_default();
  match kind {
    "LOAD_FAILED" => CastLoadState::Failed(format!("The Chromecast could not play this video{detail}.")),
    "LOAD_CANCELLED" => CastLoadState::Failed("The Chromecast cancelled the cast.".to_string()),
    "INVALID_REQUEST" | "INVALID_PLAYER_STATE" => {
      let reason = val.get("reason").and_then(|v| v.as_str()).unwrap_or(kind);
      CastLoadState::Failed(format!("The Chromecast rejected the cast request ({reason})."))
    }
    "ERROR" => CastLoadState::Failed(format!("The Chromecast reported a playback error{detail}.")),
    "MEDIA_STATUS" => {
      let state = val.pointer("/status/0/playerState").and_then(|v| v.as_str()).unwrap_or("");
      let idle = val.pointer("/status/0/idleReason").and_then(|v| v.as_str()).unwrap_or("");
      if state == "PLAYING" || state == "PAUSED" {
        CastLoadState::Playing
      } else if state == "IDLE" && idle == "ERROR" {
        CastLoadState::Failed(format!("The Chromecast stopped with a playback error{detail}."))
      } else {
        CastLoadState::Pending
      }
    }
    _ => CastLoadState::Pending,
  }
}

fn connect_and_load_chromecast(
  device_id: String,
  host: String,
  port: u16,
  content_url: String,
  content_type: String,
  stream_type: String,
  title: String,
  start_sec: f64,
) -> Result<(), String> {
  release_cast_v2_session_for(&device_id);

  let addr_str = format!("{host}:{port}");
  let sock_addr: SocketAddr = addr_str
    .parse()
    .map_err(|_| format!("Invalid Chromecast address: {addr_str}"))?;
  let tcp = TcpStream::connect_timeout(&sock_addr, Duration::from_millis(4000))
    .map_err(|e| format!("Could not reach Chromecast at {addr_str}: {e}"))?;
  let _ = tcp.set_read_timeout(Some(Duration::from_millis(250)));
  let _ = tcp.set_write_timeout(Some(Duration::from_millis(3000)));
  let _ = tcp.set_nodelay(true);

  let connector = native_tls::TlsConnector::builder()
    .danger_accept_invalid_certs(true)
    .danger_accept_invalid_hostnames(true)
    .build()
    .map_err(|e| format!("TLS setup failed for CastV2: {e}"))?;

  let mut stream = connector
    .connect(&host, tcp)
    .map_err(|e| format!("TLS handshake with Chromecast failed: {e}"))?;

  let sender_id = "sender-0";
  let connect_json = r#"{"type":"CONNECT"}"#;
  castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_CONN, connect_json)?;

  let launch_payload = serde_json::json!({
    "type": "LAUNCH",
    "appId": CHROMECAST_DEFAULT_RECEIVER_APP_ID,
    "requestId": next_cast_req_id(),
  })
  .to_string();
  castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_RECEIVER, &launch_payload)?;

  // Wait up to 9 seconds for receiver status with the launched Default Media Receiver transportId
  let mut transport_id: Option<String> = None;
  let mut session_id: Option<String> = None;
  let launch_deadline = Instant::now() + Duration::from_secs(9);
  while Instant::now() < launch_deadline {
    if let Some(msg) = castv2_try_read_msg(&mut stream)? {
      if msg.namespace == CAST_NS_HEARTBEAT && msg.payload_utf8.contains("\"PING\"") {
        let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_HEARTBEAT, r#"{"type":"PONG"}"#);
      } else if msg.namespace == CAST_NS_RECEIVER {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&msg.payload_utf8) {
          if let Some(apps) = val.pointer("/status/applications").and_then(|a| a.as_array()) {
            for app in apps {
              let app_id = app.get("appId").and_then(|v| v.as_str()).unwrap_or("");
              if app_id == CHROMECAST_DEFAULT_RECEIVER_APP_ID {
                transport_id = app.get("transportId").and_then(|v| v.as_str()).map(|s| s.to_string());
                session_id = app.get("sessionId").and_then(|v| v.as_str()).map(|s| s.to_string());
              }
            }
          }
          if transport_id.is_some() {
            break;
          }
        }
      }
    }
  }

  let app_transport = transport_id
    .ok_or_else(|| "Chromecast did not launch the media receiver app in time. Make sure it is awake on the same Wi-Fi.".to_string())?;

  castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_CONN, connect_json)?;

  let mut load_obj = serde_json::json!({
    "type": "LOAD",
    "requestId": next_cast_req_id(),
    "autoplay": true,
    "media": {
      "contentId": content_url,
      "streamType": stream_type,
      "contentType": content_type,
      "metadata": {
        "metadataType": 0,
        "title": title,
      }
    }
  });
  if stream_type == "BUFFERED" && start_sec > 1.0 {
    if let Some(map) = load_obj.as_object_mut() {
      map.insert("currentTime".to_string(), serde_json::json!(start_sec));
    }
  }
  let hits_before = CAST_REMOTE_HITS.load(Ordering::Relaxed);
  castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_MEDIA, &load_obj.to_string())?;

  // Wait for the TV to actually play, so failures are shown instead of a false "now playing"
  let mut loaded_media_session: Option<u64> = None;
  let mut failure: Option<String> = None;
  let mut playing = false;
  let load_deadline = Instant::now() + Duration::from_secs(15);
  let mut last_load_ping = Instant::now();
  while Instant::now() < load_deadline && !playing && failure.is_none() {
    if last_load_ping.elapsed() >= Duration::from_secs(5) {
      castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_HEARTBEAT, r#"{"type":"PING"}"#)?;
      last_load_ping = Instant::now();
    }
    let Some(msg) = castv2_try_read_msg(&mut stream)? else { continue };
    if msg.namespace == CAST_NS_HEARTBEAT && msg.payload_utf8.contains("\"PING\"") {
      let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_HEARTBEAT, r#"{"type":"PONG"}"#);
    } else if msg.namespace == CAST_NS_MEDIA {
      if let Ok(val) = serde_json::from_str::<serde_json::Value>(&msg.payload_utf8) {
        if let Some(id) = val.pointer("/status/0/mediaSessionId").and_then(|v| v.as_u64()) {
          loaded_media_session = Some(id);
        }
        match classify_cast_media_message(&val) {
          CastLoadState::Playing => playing = true,
          CastLoadState::Failed(reason) => failure = Some(reason),
          CastLoadState::Pending => {}
        }
      }
    }
  }

  if !playing {
    let tv_reached_pc = CAST_REMOTE_HITS.load(Ordering::Relaxed) != hits_before;
    let problem = if !tv_reached_pc {
      Some("The Chromecast connected but could not fetch the video from this PC. Allow StitchDVR through Windows Firewall on your network, then cast again.".to_string())
    } else {
      failure
    };
    if let Some(reason) = problem {
      if let Some(sid) = session_id.as_deref() {
        let p = serde_json::json!({
          "type": "STOP",
          "sessionId": sid,
          "requestId": next_cast_req_id(),
        });
        let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_RECEIVER, &p.to_string());
      }
      return Err(reason);
    }
    // The TV is fetching the video without reporting an error, so leave a slow start running.
  }

  let (tx, rx): (Sender<CastV2Cmd>, Receiver<CastV2Cmd>) = mpsc::channel();
  if let Ok(mut slot) = cast_v2_slot().lock() {
    *slot = Some(CastV2Handle {
      device_id: device_id.clone(),
      tx,
    });
  }

  let worker_device_id = device_id;
  let worker_session_id = session_id;
  thread::spawn(move || {
    let mut media_session_id: Option<u64> = loaded_media_session;
    let mut last_ping = Instant::now();

    loop {
      // 1) Process queued control commands
      while let Ok(cmd) = rx.try_recv() {
        match cmd {
          CastV2Cmd::Play => {
            if let Some(msid) = media_session_id {
              let p = serde_json::json!({
                "type": "PLAY",
                "mediaSessionId": msid,
                "requestId": next_cast_req_id(),
              });
              let _ = castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_MEDIA, &p.to_string());
            }
          }
          CastV2Cmd::Pause => {
            if let Some(msid) = media_session_id {
              let p = serde_json::json!({
                "type": "PAUSE",
                "mediaSessionId": msid,
                "requestId": next_cast_req_id(),
              });
              let _ = castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_MEDIA, &p.to_string());
            }
          }
          CastV2Cmd::Seek(sec) => {
            if let Some(msid) = media_session_id {
              let p = serde_json::json!({
                "type": "SEEK",
                "mediaSessionId": msid,
                "currentTime": sec.max(0.0),
                "requestId": next_cast_req_id(),
              });
              let _ = castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_MEDIA, &p.to_string());
            }
          }
          CastV2Cmd::Volume(pct) => {
            let level = (pct / 100.0).clamp(0.0, 1.0);
            let p = serde_json::json!({
              "type": "SET_VOLUME",
              "volume": { "level": level },
              "requestId": next_cast_req_id(),
            });
            let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_RECEIVER, &p.to_string());
          }
          CastV2Cmd::Mute(muted) => {
            let p = serde_json::json!({
              "type": "SET_VOLUME",
              "volume": { "muted": muted },
              "requestId": next_cast_req_id(),
            });
            let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_RECEIVER, &p.to_string());
          }
          CastV2Cmd::Release => return,
          CastV2Cmd::Stop | CastV2Cmd::Disconnect => {
            if let Some(sid) = worker_session_id.as_deref() {
              let p = serde_json::json!({
                "type": "STOP",
                "sessionId": sid,
                "requestId": next_cast_req_id(),
              });
              let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_RECEIVER, &p.to_string());
            } else if let Some(msid) = media_session_id {
              let p = serde_json::json!({
                "type": "STOP",
                "mediaSessionId": msid,
                "requestId": next_cast_req_id(),
              });
              let _ = castv2_send_raw(&mut stream, sender_id, &app_transport, CAST_NS_MEDIA, &p.to_string());
            }
            if let Ok(mut slot) = cast_v2_slot().lock() {
              if slot.as_ref().map(|h| h.device_id.as_str()) == Some(worker_device_id.as_str()) {
                *slot = None;
              }
            }
            return;
          }
        }
      }

      // 2) Keepalive heartbeat every 5s
      if last_ping.elapsed() >= Duration::from_secs(5) {
        if castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_HEARTBEAT, r#"{"type":"PING"}"#).is_err() {
          break;
        }
        last_ping = Instant::now();
      }

      // 3) Read incoming status & reply to PING
      match castv2_try_read_msg(&mut stream) {
        Ok(Some(msg)) => {
          if msg.namespace == CAST_NS_HEARTBEAT && msg.payload_utf8.contains("\"PING\"") {
            let _ = castv2_send_raw(&mut stream, sender_id, "receiver-0", CAST_NS_HEARTBEAT, r#"{"type":"PONG"}"#);
          } else if msg.namespace == CAST_NS_MEDIA {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&msg.payload_utf8) {
              if let Some(id) = val.pointer("/status/0/mediaSessionId").and_then(|v| v.as_u64()) {
                media_session_id = Some(id);
              }
            }
          }
        }
        Ok(None) => {}
        Err(_) => break,
      }
    }

    if let Ok(mut slot) = cast_v2_slot().lock() {
      if slot.as_ref().map(|h| h.device_id.as_str()) == Some(worker_device_id.as_str()) {
        *slot = None;
      }
    }
  });

  Ok(())
}

fn send_cast_v2_cmd(device_id: &str, cmd: CastV2Cmd) -> bool {
  if let Ok(slot) = cast_v2_slot().lock() {
    if let Some(handle) = slot.as_ref() {
      if handle.device_id == device_id {
        return handle.tx.send(cmd).is_ok();
      }
    }
  }
  false
}

fn stop_live_mirror_internal() {
  if let Ok(mut slot) = active_mirror_slot().lock() {
    if let Some(mut mirror) = slot.take() {
      let _ = mirror.child.kill();
      let _ = mirror.child.wait();
      let _ = fs::remove_dir_all(&mirror.dir);
    }
  }
}

fn build_mirror_watch_html(hls_url: &str) -> String {
  let safe_hls = escape_html(hls_url);
  format!(
    r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>StitchDVR Live Mirror</title>
<style>
  html,body{{margin:0;padding:0;width:100%;height:100%;background:#000;color:#fff;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}}
  #wrap{{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000}}
  video{{max-width:100vw;max-height:100vh;width:100%;height:100%;object-fit:contain;background:#000}}
</style>
</head>
<body>
<div id="wrap"><video id="v" src="{safe_hls}" autoplay muted playsinline controls></video></div>
</body>
</html>"#
  )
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

// FFmpeg lists bare segment names, and players drop the playlist's own query string when they
// resolve them, so each segment needs the stream token added or it is refused with a 403.
fn add_token_to_playlist(playlist: &str, token: &str) -> String {
  let mut out = String::with_capacity(playlist.len() + 256);
  for line in playlist.lines() {
    out.push_str(line);
    if !line.trim().is_empty() && !line.starts_with('#') {
      out.push_str("?t=");
      out.push_str(token);
    }
    out.push('\n');
  }
  out
}

fn handle_cast_http_request(request: tiny_http::Request) {
  if request.remote_addr().map(|a| !a.ip().is_loopback()).unwrap_or(false) {
    CAST_REMOTE_HITS.fetch_add(1, Ordering::Relaxed);
  }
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

  // Live App Mirror HLS endpoints (/live/live.m3u8, /live/seg_00001.ts, /live/watch)
  if path_part.starts_with("/live/") {
    let mirror_meta = active_mirror_slot()
      .lock()
      .ok()
      .and_then(|g| g.as_ref().filter(|m| m.token == token).map(|m| (m.dir.clone(), m.hls_url.clone())));
    let (dir, hls_url) = match mirror_meta {
      Some(v) => v,
      None => {
        let _ = request.respond(tiny_http::Response::from_string("Live mirror stream stopped").with_status_code(404));
        return;
      }
    };

    if path_part == "/live/watch" {
      let html = build_mirror_watch_html(&format!("/live/live.m3u8?t={token}"));
      let mut headers = Vec::new();
      if let Some(h) = make_header("Content-Type", "text/html; charset=utf-8") {
        headers.push(h);
      }
      if let Some(h) = make_header("Cache-Control", "no-store") {
        headers.push(h);
      }
      if let Some(h) = make_header("Access-Control-Allow-Origin", "*") {
        headers.push(h);
      }
      let _ = hls_url;
      let len = html.len();
      let _ = request.respond(tiny_http::Response::new(
        tiny_http::StatusCode(200),
        headers,
        std::io::Cursor::new(html),
        Some(len),
        None,
      ));
      return;
    }

    let file_name = path_part.trim_start_matches("/live/");
    let safe_name = !file_name.is_empty()
      && file_name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
      && (file_name == "live.m3u8" || file_name.ends_with(".ts"));
    if !safe_name {
      let _ = request.respond(tiny_http::Response::from_string("Forbidden").with_status_code(403));
      return;
    }

    let full_path = dir.join(file_name);
    let is_m3u8 = file_name.ends_with(".m3u8");
    let opened: io::Result<(Box<dyn Read + Send>, usize)> = if is_m3u8 {
      fs::read_to_string(&full_path).map(|text| {
        let body = add_token_to_playlist(&text, &token).into_bytes();
        let len = body.len();
        (Box::new(io::Cursor::new(body)) as Box<dyn Read + Send>, len)
      })
    } else {
      File::open(&full_path).map(|f| {
        let len = f.metadata().map(|m| m.len()).unwrap_or(0) as usize;
        (Box::new(f) as Box<dyn Read + Send>, len)
      })
    };
    let (body, len) = match opened {
      Ok(v) => v,
      Err(_) => {
        let _ = request.respond(tiny_http::Response::from_string("Segment not ready").with_status_code(404));
        return;
      }
    };
    let mut headers = Vec::new();
    let mime = if is_m3u8 { "application/vnd.apple.mpegurl" } else { "video/MP2T" };
    if let Some(h) = make_header("Content-Type", mime) {
      headers.push(h);
    }
    if let Some(h) = make_header("Access-Control-Allow-Origin", "*") {
      headers.push(h);
    }
    if let Some(h) = make_header("Cache-Control", if is_m3u8 { "no-store" } else { "public, max-age=60" }) {
      headers.push(h);
    }
    if is_head {
      let _ = request.respond(tiny_http::Response::new(
        tiny_http::StatusCode(200),
        headers,
        std::io::empty(),
        Some(len),
        None,
      ));
      return;
    }
    let _ = request.respond(tiny_http::Response::new(
      tiny_http::StatusCode(200),
      headers,
      body,
      Some(len),
      None,
    ));
    return;
  }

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
  let id = format!("roku:{host}:{port}");
  let control_url = format!("http://{host}:{port}");
  Some(CastDeviceInfo {
    id,
    name,
    protocol: "roku".to_string(),
    host,
    port,
    model,
    manufacturer,
    control_url: Some(control_url),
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
        note: Some("Casts the entire live app view or media files directly to your Chromecast over your local Wi-Fi.".to_string()),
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
    supports_chromecast_direct: true,
    supports_live_mirror: find_ffmpeg_sidecar().is_some(),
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
      stop_live_mirror_internal();
      let start = start_sec.unwrap_or(0.0);
      connect_and_load_chromecast(
        dev.id.clone(),
        dev.host.clone(),
        dev.port,
        media_url.clone(),
        mime.clone(),
        "BUFFERED".to_string(),
        media_title.clone(),
        start,
      )?;
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!("Now playing directly on {}.", dev.name),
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
    "chromecast" => {
      match action.as_str() {
        "play" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Play);
        }
        "pause" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Pause);
        }
        "stop" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Stop);
          stop_live_mirror_internal();
        }
        "seek" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Seek(value.unwrap_or(0.0)));
        }
        "volume" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Volume(value.unwrap_or(50.0)));
        }
        "mute" => {
          let _ = send_cast_v2_cmd(&dev.id, CastV2Cmd::Mute(value.unwrap_or(0.0) > 0.5));
        }
        _ => {}
      }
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

fn sanitize_hex_color(input: Option<&str>, fallback: &str) -> String {
  if let Some(raw) = input {
    let trimmed = raw.trim().trim_start_matches('#');
    if trimmed.len() == 6 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
      return trimmed.to_ascii_lowercase();
    }
  }
  fallback.to_string()
}

fn clamp_even_u32(val: f64, min_v: u32, max_v: u32) -> u32 {
  let clamped = if val.is_finite() {
    val.round().clamp(min_v as f64, max_v as f64) as u32
  } else {
    min_v
  };
  (clamped & !1).max(min_v & !1)
}

fn clamp_even_i32(val: f64, min_v: i32, max_v: i32) -> i32 {
  let clamped = if val.is_finite() {
    val.round().clamp(min_v as f64, max_v as f64) as i32
  } else {
    min_v
  };
  clamped & !1
}

fn resolve_all_monitors_union_rect(app: &tauri::AppHandle) -> Result<(i32, i32, u32, u32), String> {
  let monitors = app
    .available_monitors()
    .map_err(|e| format!("Failed to read displays: {e}"))?;
  if monitors.is_empty() {
    return Err("No monitors were detected.".to_string());
  }
  let mut min_x = i32::MAX;
  let mut min_y = i32::MAX;
  let mut max_x = i32::MIN;
  let mut max_y = i32::MIN;
  for mon in &monitors {
    let p = mon.position();
    let s = mon.size();
    let right = p.x.saturating_add(s.width as i32);
    let bottom = p.y.saturating_add(s.height as i32);
    if p.x < min_x {
      min_x = p.x;
    }
    if p.y < min_y {
      min_y = p.y;
    }
    if right > max_x {
      max_x = right;
    }
    if bottom > max_y {
      max_y = bottom;
    }
  }
  let w = ((max_x - min_x).max(320) as u32) & !1;
  let h = ((max_y - min_y).max(240) as u32) & !1;
  Ok((min_x, min_y, w, h))
}

fn resolve_capture_rect(
  app: &tauri::AppHandle,
  capture_source: &str,
  monitor_index: Option<usize>,
) -> Result<(i32, i32, u32, u32), String> {
  if capture_source == "all_span" {
    return resolve_all_monitors_union_rect(app);
  }

  let monitors = app
    .available_monitors()
    .map_err(|e| format!("Failed to read displays: {e}"))?;

  if capture_source == "window" {
    if let Some(win) = app.get_webview_window("main") {
      if let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) {
        let w = size.width.max(320) & !1;
        let h = size.height.max(240) & !1;
        return Ok((pos.x, pos.y, w, h));
      }
    }
  }

  if let Some(idx) = monitor_index {
    if let Some(mon) = monitors.get(idx) {
      let p = mon.position();
      let s = mon.size();
      return Ok((p.x, p.y, s.width.max(320) & !1, s.height.max(240) & !1));
    }
  }

  // Default: capture the monitor currently containing the main StitchDVR window
  if let Some(win) = app.get_webview_window("main") {
    if let Ok(Some(mon)) = win.current_monitor() {
      let p = mon.position();
      let s = mon.size();
      return Ok((p.x, p.y, s.width.max(320) & !1, s.height.max(240) & !1));
    }
  }

  if let Some(mon) = monitors.first() {
    let p = mon.position();
    let s = mon.size();
    return Ok((p.x, p.y, s.width.max(320) & !1, s.height.max(240) & !1));
  }

  Err("Could not determine screen capture bounds.".to_string())
}

struct ResolvedMirrorLayer {
  rect: (i32, i32, u32, u32),
  x_px: i32,
  y_px: i32,
  w_px: u32,
  h_px: u32,
  opacity: f64,
  fit: String,
  border_px: u32,
  border_color: String,
}

fn build_compositor_filter(
  layers: &[ResolvedMirrorLayer],
  out_w: u32,
  out_h: u32,
  fps: u32,
  bg_hex: &str,
) -> (Vec<(i32, i32, u32, u32)>, String) {
  let mut unique_rects: Vec<(i32, i32, u32, u32)> = Vec::new();
  let mut layer_input_idx: Vec<usize> = Vec::with_capacity(layers.len());
  let mut use_counts: Vec<usize> = Vec::new();

  for layer in layers {
    if let Some(existing) = unique_rects.iter().position(|r| *r == layer.rect) {
      layer_input_idx.push(existing);
      if let Some(c) = use_counts.get_mut(existing) {
        *c += 1;
      }
    } else {
      let idx = unique_rects.len();
      unique_rects.push(layer.rect);
      use_counts.push(1);
      layer_input_idx.push(idx);
    }
  }

  let mut parts: Vec<String> = Vec::new();
  parts.push(format!("color=c=0x{bg_hex}:s={out_w}x{out_h}:r={fps}[base]"));

  let mut split_cursors: Vec<usize> = vec![0; unique_rects.len()];
  let mut input_labels: Vec<String> = Vec::with_capacity(layers.len());

  for (u, count) in use_counts.iter().enumerate() {
    if *count > 1 {
      let mut outs = String::new();
      for k in 0..*count {
        outs.push_str(&format!("[sp{u}_{k}]"));
      }
      parts.push(format!("[{u}:v]split={count}{outs}"));
    }
  }

  for input_idx in &layer_input_idx {
    let count = use_counts.get(*input_idx).copied().unwrap_or(1);
    if count > 1 {
      let k = split_cursors.get(*input_idx).copied().unwrap_or(0);
      if let Some(cur) = split_cursors.get_mut(*input_idx) {
        *cur += 1;
      }
      input_labels.push(format!("[sp{input_idx}_{k}]"));
    } else {
      input_labels.push(format!("[{input_idx}:v]"));
    }
  }

  let mut prev_label = "[base]".to_string();
  for (i, layer) in layers.iter().enumerate() {
    let in_lbl = input_labels.get(i).cloned().unwrap_or_else(|| "[0:v]".to_string());
    let layer_lbl = format!("[ly{i}]");
    let step_lbl = if i + 1 == layers.len() {
      "[vcomp]".to_string()
    } else {
      format!("[st{i}]")
    };

    let mut chain: Vec<String> = Vec::new();
    match layer.fit.as_str() {
      "cover" => {
        chain.push(format!(
          "scale={}:{}:force_original_aspect_ratio=increase",
          layer.w_px, layer.h_px
        ));
        chain.push(format!("crop={}:{}", layer.w_px, layer.h_px));
      }
      "stretch" => {
        chain.push(format!("scale={}:{}", layer.w_px, layer.h_px));
      }
      _ => {
        chain.push(format!(
          "scale={}:{}:force_original_aspect_ratio=decrease",
          layer.w_px, layer.h_px
        ));
      }
    }
    chain.push("setsar=1".to_string());
    if layer.border_px > 0 {
      chain.push(format!(
        "drawbox=x=0:y=0:w=iw:h=ih:color=0x{}@0.95:t={}",
        layer.border_color, layer.border_px
      ));
    }
    chain.push("format=rgba".to_string());
    if layer.opacity < 0.995 {
      chain.push(format!("colorchannelmixer=aa={:.2}", layer.opacity));
    }

    parts.push(format!("{in_lbl}{}{layer_lbl}", chain.join(",")));

    if layer.fit == "contain" {
      parts.push(format!(
        "{prev_label}{layer_lbl}overlay=x={}+({}-overlay_w)/2:y={}+({}-overlay_h)/2:eof_action=repeat:shortest=0{step_lbl}",
        layer.x_px, layer.w_px, layer.y_px, layer.h_px
      ));
    } else {
      parts.push(format!(
        "{prev_label}{layer_lbl}overlay=x={}:y={}:eof_action=repeat:shortest=0{step_lbl}",
        layer.x_px, layer.y_px
      ));
    }
    prev_label = step_lbl;
  }

  parts.push("[vcomp]format=yuv420p[vout]".to_string());
  (unique_rects, parts.join(";"))
}

#[tauri::command]
pub async fn cast_start_live_mirror(
  app: tauri::AppHandle,
  capture_source: Option<String>,
  monitor_index: Option<usize>,
  layout_config: Option<CastLayoutConfig>,
) -> Result<LiveMirrorInfo, String> {
  let raw_source = capture_source.unwrap_or_else(|| "desktop".to_string());
  let cfg = layout_config.unwrap_or(CastLayoutConfig {
    layout_mode: None,
    output_width: None,
    output_height: None,
    fps: None,
    bitrate_kbps: None,
    show_cursor: None,
    background_color: None,
    layers: None,
  });

  let layout_mode = cfg
    .layout_mode
    .clone()
    .unwrap_or_else(|| {
      if raw_source == "all_span" {
        "all_span".to_string()
      } else {
        "single".to_string()
      }
    });

  let out_w = clamp_even_u32(cfg.output_width.unwrap_or(1280) as f64, 640, 1920);
  let out_h = clamp_even_u32(cfg.output_height.unwrap_or(720) as f64, 360, 1080);
  let fps = cfg.fps.unwrap_or(24).clamp(10, 60);
  let bitrate_kbps = cfg.bitrate_kbps.unwrap_or(if out_w >= 1920 { 6500 } else { 3500 }).clamp(1000, 12000);
  let show_cursor = cfg.show_cursor.unwrap_or(true);
  let bg_hex = sanitize_hex_color(cfg.background_color.as_deref(), "09090b");

  let mut resolved_layers: Vec<ResolvedMirrorLayer> = Vec::new();
  if let Some(layer_cfgs) = cfg.layers.as_ref().filter(|v| !v.is_empty()) {
    for lcfg in layer_cfgs.iter().take(4) {
      let src_kind = match lcfg.source.as_str() {
        "window" => "window",
        "all_span" => "all_span",
        _ => "monitor",
      };
      let rect = resolve_capture_rect(&app, src_kind, lcfg.monitor_index)?;
      let x_pct = if lcfg.x_pct.is_finite() { lcfg.x_pct.clamp(0.0, 95.0) } else { 0.0 };
      let y_pct = if lcfg.y_pct.is_finite() { lcfg.y_pct.clamp(0.0, 95.0) } else { 0.0 };
      let w_pct = if lcfg.w_pct.is_finite() { lcfg.w_pct.clamp(5.0, 100.0 - x_pct) } else { 100.0 };
      let h_pct = if lcfg.h_pct.is_finite() { lcfg.h_pct.clamp(5.0, 100.0 - y_pct) } else { 100.0 };
      let w_px = clamp_even_u32((out_w as f64) * w_pct / 100.0, 64, out_w);
      let h_px = clamp_even_u32((out_h as f64) * h_pct / 100.0, 48, out_h);
      let max_x = (out_w.saturating_sub(w_px)) as i32;
      let max_y = (out_h.saturating_sub(h_px)) as i32;
      let x_px = clamp_even_i32((out_w as f64) * x_pct / 100.0, 0, max_x.max(0));
      let y_px = clamp_even_i32((out_h as f64) * y_pct / 100.0, 0, max_y.max(0));
      let opacity = lcfg
        .opacity
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(0.05, 1.0))
        .unwrap_or(1.0);
      let fit = match lcfg.fit.as_deref() {
        Some("cover") => "cover".to_string(),
        Some("stretch") => "stretch".to_string(),
        _ => "contain".to_string(),
      };
      let border_px = lcfg.border_px.unwrap_or(0).min(12);
      let border_color = sanitize_hex_color(lcfg.border_color.as_deref(), "3b82f6");

      resolved_layers.push(ResolvedMirrorLayer {
        rect,
        x_px,
        y_px,
        w_px,
        h_px,
        opacity,
        fit,
        border_px,
        border_color,
      });
    }
  } else {
    let rect_source = if layout_mode == "all_span" {
      "all_span"
    } else if raw_source == "window" {
      "window"
    } else {
      "monitor"
    };
    let rect = resolve_capture_rect(&app, rect_source, monitor_index)?;
    resolved_layers.push(ResolvedMirrorLayer {
      rect,
      x_px: 0,
      y_px: 0,
      w_px: out_w,
      h_px: out_h,
      opacity: 1.0,
      fit: "contain".to_string(),
      border_px: 0,
      border_color: "000000".to_string(),
    });
  }

  let layer_count = resolved_layers.len();
  let port = ensure_cast_server()?;
  let lan_ip = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
  let source_label = raw_source.clone();
  let mode_label = layout_mode.clone();

  tauri::async_runtime::spawn_blocking(move || {
    stop_live_mirror_internal();

    let ffmpeg = find_ffmpeg_sidecar().ok_or_else(|| {
      "FFmpeg was not found. Make sure FFmpeg is bundled with the Windows app to mirror the live screen.".to_string()
    })?;

    let token = generate_token();
    let dir = std::env::temp_dir().join(format!("stitchdvr-live-cast-{token}"));
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create temp mirror folder: {e}"))?;
    let playlist_path = dir.join("live.m3u8");
    let seg_pattern = dir.join("seg_%05d.ts");

    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-hide_banner").arg("-loglevel").arg("error");

    #[cfg(not(target_os = "windows"))]
    {
      let _ = (
        resolved_layers,
        out_w,
        out_h,
        fps,
        bitrate_kbps,
        show_cursor,
        bg_hex,
        playlist_path,
        seg_pattern,
        dir,
        source_label,
        mode_label,
        layer_count,
        port,
        lan_ip,
        token,
      );
      return Err("Live screen mirroring to Chromecast is supported on the Windows desktop app.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
      use std::os::windows::process::CommandExt;
      cmd.creation_flags(0x0800_0000);

      let draw_mouse = if show_cursor { "1" } else { "0" };
      let is_simple_single = resolved_layers.len() == 1
        && resolved_layers
          .first()
          .map(|l| l.x_px == 0 && l.y_px == 0 && l.w_px == out_w && l.h_px == out_h && l.opacity >= 0.995 && l.border_px == 0)
          .unwrap_or(false);

      if is_simple_single {
        if let Some(layer) = resolved_layers.first() {
          let (x, y, width, height) = layer.rect;
          cmd
            .arg("-f")
            .arg("gdigrab")
            .arg("-framerate")
            .arg(fps.to_string())
            .arg("-draw_mouse")
            .arg(draw_mouse)
            .arg("-offset_x")
            .arg(x.to_string())
            .arg("-offset_y")
            .arg(y.to_string())
            .arg("-video_size")
            .arg(format!("{width}x{height}"))
            .arg("-i")
            .arg("desktop")
            .arg("-f")
            .arg("lavfi")
            .arg("-i")
            .arg(SILENT_AUDIO_INPUT);

          let vf = match layer.fit.as_str() {
            "cover" => format!("scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},format=yuv420p"),
            "stretch" => format!("scale={out_w}:{out_h},format=yuv420p"),
            _ => format!("scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:color=0x{bg_hex},format=yuv420p"),
          };
          cmd
            .arg("-map")
            .arg("0:v")
            .arg("-map")
            .arg("1:a")
            .arg("-vf")
            .arg(vf);
        }
      } else {
        let (unique_rects, filter_complex) =
          build_compositor_filter(&resolved_layers, out_w, out_h, fps, &bg_hex);
        let audio_input_idx = unique_rects.len();
        for (x, y, width, height) in unique_rects {
          cmd
            .arg("-f")
            .arg("gdigrab")
            .arg("-framerate")
            .arg(fps.to_string())
            .arg("-draw_mouse")
            .arg(draw_mouse)
            .arg("-offset_x")
            .arg(x.to_string())
            .arg("-offset_y")
            .arg(y.to_string())
            .arg("-video_size")
            .arg(format!("{width}x{height}"))
            .arg("-i")
            .arg("desktop");
        }
        cmd
          .arg("-f")
          .arg("lavfi")
          .arg("-i")
          .arg(SILENT_AUDIO_INPUT)
          .arg("-filter_complex")
          .arg(filter_complex)
          .arg("-map")
          .arg("[vout]")
          .arg("-map")
          .arg(format!("{audio_input_idx}:a"));
      }

      let maxrate_kbps = ((bitrate_kbps as f64) * 1.3).round() as u32;
      let bufsize_kbps = bitrate_kbps * 2;
      let h264_level = if out_w >= 1920 && fps > 30 { "4.2" } else { "4.0" };

      cmd
        .arg("-c:v")
        .arg("libx264")
        .arg("-preset")
        .arg("ultrafast")
        .arg("-tune")
        .arg("zerolatency")
        .arg("-profile:v")
        .arg("main")
        .arg("-level")
        .arg(h264_level)
        .arg("-r")
        .arg(fps.to_string())
        .arg("-g")
        .arg(fps.to_string())
        .arg("-keyint_min")
        .arg(fps.to_string())
        .arg("-sc_threshold")
        .arg("0")
        .arg("-b:v")
        .arg(format!("{bitrate_kbps}k"))
        .arg("-maxrate")
        .arg(format!("{maxrate_kbps}k"))
        .arg("-bufsize")
        .arg(format!("{bufsize_kbps}k"))
        .arg("-c:a")
        .arg("aac")
        .arg("-b:a")
        .arg("128k")
        .arg("-f")
        .arg("hls")
        .arg("-hls_time")
        .arg("1")
        .arg("-hls_list_size")
        .arg("6")
        .arg("-hls_flags")
        .arg("delete_segments+independent_segments+omit_endlist")
        .arg("-hls_segment_filename")
        .arg(&seg_pattern)
        .arg(&playlist_path)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

      let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start FFmpeg screen mirror: {e}"))?;

      // Wait briefly until first HLS segment is written so Chromecast starts instantly without 404
      let ready_deadline = Instant::now() + Duration::from_secs(10);
      let mut ready = false;
      while Instant::now() < ready_deadline {
        if let Ok(Some(status)) = child.try_wait() {
          let mut err_text = String::new();
          if let Some(mut se) = child.stderr.take() {
            let _ = se.read_to_string(&mut err_text);
          }
          let _ = fs::remove_dir_all(&dir);
          return Err(format!(
            "Screen mirror encoder exited early ({status}). {}",
            err_text.trim()
          ));
        }
        if let Ok(content) = fs::read_to_string(&playlist_path) {
          if content.contains(".ts") {
            ready = true;
            break;
          }
        }
        thread::sleep(Duration::from_millis(180));
      }

      if !ready {
        let _ = child.kill();
        let _ = child.wait();
        let _ = fs::remove_dir_all(&dir);
        return Err("Timed out waiting for live screen mirror stream to initialize.".to_string());
      }

      let hls_url = format!("http://{lan_ip}:{port}/live/live.m3u8?t={token}");
      let watch_url = format!("http://{lan_ip}:{port}/live/watch?t={token}");

      if let Ok(mut slot) = active_mirror_slot().lock() {
        *slot = Some(ActiveLiveMirror {
          token: token.clone(),
          dir,
          child,
          capture_source: source_label.clone(),
          layout_mode: mode_label.clone(),
          width: out_w,
          height: out_h,
          fps,
          layer_count,
          watch_url: watch_url.clone(),
          hls_url: hls_url.clone(),
        });
      }

      Ok(LiveMirrorInfo {
        active: true,
        token,
        hls_url,
        watch_url,
        capture_source: source_label,
        layout_mode: mode_label,
        width: out_w,
        height: out_h,
        fps,
        layer_count,
        message: format!("Live stream active ({out_w}x{out_h} at {fps} fps, {layer_count} layer{}).", if layer_count == 1 { "" } else { "s" }),
      })
    }
  })
  .await
  .map_err(|e| format!("Live mirror task failed: {e}"))?
}

#[tauri::command]
pub fn cast_stop_live_mirror() -> Result<(), String> {
  disconnect_cast_v2_session();
  stop_live_mirror_internal();
  Ok(())
}

#[tauri::command]
pub fn cast_get_live_mirror_status() -> Option<LiveMirrorInfo> {
  let guard = active_mirror_slot().lock().ok()?;
  let m = guard.as_ref()?;
  Some(LiveMirrorInfo {
    active: true,
    token: m.token.clone(),
    hls_url: m.hls_url.clone(),
    watch_url: m.watch_url.clone(),
    capture_source: m.capture_source.clone(),
    layout_mode: m.layout_mode.clone(),
    width: m.width,
    height: m.height,
    fps: m.fps,
    layer_count: m.layer_count,
    message: "Live screen mirror is active.".to_string(),
  })
}

#[tauri::command]
pub async fn cast_send_live_mirror(
  app: tauri::AppHandle,
  device_id: String,
  capture_source: Option<String>,
  monitor_index: Option<usize>,
  layout_config: Option<CastLayoutConfig>,
) -> Result<CastSendResult, String> {
  let dev = device_cache()
    .lock()
    .ok()
    .and_then(|m| m.get(&device_id).cloned())
    .ok_or_else(|| "Selected device was not found. Click Scan Network and try again.".to_string())?;

  let mut layout_config = layout_config;
  if dev.protocol == "chromecast" {
    // Older Chromecasts top out at 1080p30 or 720p60 (H.264 level 4.1)
    if let Some(cfg) = layout_config.as_mut() {
      if cfg.output_height.unwrap_or(720) > 720 {
        cfg.fps = cfg.fps.map(|f| f.min(30));
      }
    }
  }

  let mirror = cast_start_live_mirror(app, capture_source, monitor_index, layout_config).await?;
  let hls_url = mirror.hls_url.clone();
  let watch_url = mirror.watch_url.clone();

  tauri::async_runtime::spawn_blocking(move || match dev.protocol.as_str() {
    "chromecast" => {
      connect_and_load_chromecast(
        dev.id.clone(),
        dev.host.clone(),
        dev.port,
        hls_url.clone(),
        "application/vnd.apple.mpegurl".to_string(),
        "LIVE".to_string(),
        "StitchDVR Live App".to_string(),
        0.0,
      )
      .map_err(|e| {
        stop_live_mirror_internal();
        e
      })?;
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!(
          "Mirroring the entire StitchDVR app directly to {}. Switch to Full Screen Player or Map Discovery Mode anytime.",
          dev.name
        ),
        watch_url,
        media_url: hls_url,
      })
    }
    "dlna" => {
      let ctrl = dev
        .control_url
        .as_deref()
        .ok_or_else(|| "This DLNA device does not advertise an AVTransport control URL.".to_string())?;
      let didl = format!(
        r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>StitchDVR Live App</dc:title><upnp:class>object.item.videoItem.videoBroadcast</upnp:class><res protocolInfo="http-get:*:application/vnd.apple.mpegurl:*">{}</res></item></DIDL-Lite>"#,
        escape_xml(&hls_url)
      );
      let set_args = format!(
        "<InstanceID>0</InstanceID><CurrentURI>{}</CurrentURI><CurrentURIMetaData>{}</CurrentURIMetaData>",
        escape_xml(&hls_url),
        escape_xml(&didl)
      );
      soap_request(ctrl, "urn:schemas-upnp-org:service:AVTransport:1", "SetAVTransportURI", &set_args)?;
      let _ = soap_request(
        ctrl,
        "urn:schemas-upnp-org:service:AVTransport:1",
        "Play",
        "<InstanceID>0</InstanceID><Speed>1</Speed>",
      );
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!("Mirroring live StitchDVR app to {}.", dev.name),
        watch_url,
        media_url: hls_url,
      })
    }
    "kodi" => {
      let rpc_url = dev.control_url.as_deref().unwrap_or("").to_string();
      let payload = serde_json::json!({
        "jsonrpc": "2.0",
        "method": "Player.Open",
        "params": { "item": { "file": hls_url } },
        "id": 1
      })
      .to_string();
      http_agent()
        .post(&rpc_url)
        .set("Content-Type", "application/json")
        .send_string(&payload)
        .map_err(|e| format!("Kodi live mirror playback failed: {e}"))?;
      Ok(CastSendResult {
        ok: true,
        mode: "direct".to_string(),
        message: format!("Mirroring live StitchDVR app to Kodi ({}).", dev.name),
        watch_url,
        media_url: hls_url,
      })
    }
    "roku" => {
      let base = format!("http://{}:{}", dev.host, dev.port);
      let url = format!(
        "{base}/input/15985?t=v&u={}&videoName={}&videoFormat=hls",
        percent_encode(&hls_url),
        percent_encode("StitchDVR Live App")
      );
      match http_agent().post(&url).call() {
        Ok(_) => Ok(CastSendResult {
          ok: true,
          mode: "direct".to_string(),
          message: format!("Mirroring live StitchDVR app to {} (Roku Media Assistant).", dev.name),
          watch_url,
          media_url: hls_url,
        }),
        Err(_) => Ok(CastSendResult {
          ok: false,
          mode: "message".to_string(),
          message: format!(
            "Install Media Assistant on {} for direct HLS launch, or open the Live Mirror URL below on your TV.",
            dev.name
          ),
          watch_url,
          media_url: hls_url,
        }),
      }
    }
    _ => Err("Unsupported cast protocol.".to_string()),
  })
  .await
  .map_err(|e| format!("Live mirror cast error: {e}"))?
}
