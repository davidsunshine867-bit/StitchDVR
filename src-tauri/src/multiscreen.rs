use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Label of the undocked player window, matching `panel_label("player")`.
const PLAYER_LABEL: &str = "dock-player";

/// Creates the main window from tauri.conf.json ("create": false there), so that it can open the
/// undocked player as its own child page. That page shares this window's script context, which lets
/// one <video> element feed both windows. Only a blank page may be opened
/// (see playerPopup.ts); every other window.open() request is refused.
pub fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
  let config = app
    .config()
    .app
    .windows
    .iter()
    .find(|w| w.label == "main")
    .cloned()
    .ok_or(tauri::Error::WindowNotFound)?;
  let handle = app.handle().clone();
  WebviewWindowBuilder::from_config(app, &config)?
    .on_new_window(move |url, features| {
      if !url.as_str().starts_with("about:blank") || handle.get_webview_window(PLAYER_LABEL).is_some() {
        return NewWindowResponse::Deny;
      }
      let blank = WebviewUrl::External("about:blank".parse().expect("valid url"));
      match WebviewWindowBuilder::new(&handle, PLAYER_LABEL, blank)
        .window_features(features)
        .title("StitchDVR Player")
        .min_inner_size(480.0, 320.0)
        .resizable(true)
        .focused(true)
        .build()
      {
        Ok(window) => NewWindowResponse::Create { window },
        Err(e) => {
          log::error!("Failed to open the undocked player window: {e}");
          NewWindowResponse::Deny
        }
      }
    })
    .on_page_load(|window, payload| {
      // The undocked player is drawn by the main page, so it cannot outlive a reload of it.
      if matches!(payload.event(), PageLoadEvent::Started) {
        if let Some(player) = window.app_handle().get_webview_window(PLAYER_LABEL) {
          let _ = player.close();
        }
      }
    })
    .build()?;
  Ok(())
}

#[tauri::command]
pub fn set_detached_panel_fullscreen(
  app: tauri::AppHandle,
  panel_id: String,
  fullscreen: bool,
) -> Result<bool, String> {
  let Some(win) = app.get_webview_window(&panel_label(&panel_id)) else {
    return Ok(false);
  };
  win.set_fullscreen(fullscreen).map_err(|e| e.to_string())?;
  let _ = win.set_focus();
  Ok(true)
}

#[tauri::command]
pub fn is_detached_panel_fullscreen(app: tauri::AppHandle, panel_id: String) -> bool {
  app
    .get_webview_window(&panel_label(&panel_id))
    .and_then(|w| w.is_fullscreen().ok())
    .unwrap_or(false)
}

/// Returns the new maximized state.
#[tauri::command]
pub fn toggle_detached_panel_maximized(
  app: tauri::AppHandle,
  panel_id: String,
) -> Result<bool, String> {
  let Some(win) = app.get_webview_window(&panel_label(&panel_id)) else {
    return Ok(false);
  };
  if win.is_fullscreen().unwrap_or(false) {
    let _ = win.set_fullscreen(false);
  }
  let next = !win.is_maximized().unwrap_or(false);
  let changed = if next { win.maximize() } else { win.unmaximize() };
  changed.map_err(|e| e.to_string())?;
  Ok(next)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelWindowInfo {
  pub panel_id: String,
  pub label: String,
  pub x: i32,
  pub y: i32,
  pub width: u32,
  pub height: u32,
  pub maximized: bool,
  pub always_on_top: bool,
  pub visible: bool,
  pub monitor_index: Option<usize>,
}

fn sanitize_panel_id(raw: &str) -> String {
  let clean: String = raw
    .trim()
    .to_ascii_lowercase()
    .chars()
    .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
    .collect();
  if clean.is_empty() {
    "panel".to_string()
  } else {
    clean
  }
}

fn panel_label(panel_id: &str) -> String {
  format!("dock-{}", sanitize_panel_id(panel_id))
}

fn detect_monitor_index(app: &tauri::AppHandle, x: i32, y: i32, w: u32, h: u32) -> Option<usize> {
  let monitors = app.available_monitors().ok()?;
  if monitors.is_empty() {
    return None;
  }
  let cx = x + (w as i32) / 2;
  let cy = y + (h as i32) / 2;
  for (idx, m) in monitors.iter().enumerate() {
    let p = m.position();
    let s = m.size();
    if cx >= p.x && cx < p.x + s.width as i32 && cy >= p.y && cy < p.y + s.height as i32 {
      return Some(idx);
    }
  }
  Some(0)
}

fn snapshot_window(app: &tauri::AppHandle, win: &WebviewWindow, panel_id: String) -> PanelWindowInfo {
  let pos = win.outer_position().unwrap_or(PhysicalPosition::new(80, 80));
  let size = win.outer_size().unwrap_or(PhysicalSize::new(1100, 720));
  let maximized = win.is_maximized().unwrap_or(false);
  let always_on_top = win.is_always_on_top().unwrap_or(false);
  let visible = win.is_visible().unwrap_or(true);
  let monitor_index = detect_monitor_index(app, pos.x, pos.y, size.width, size.height);
  PanelWindowInfo {
    panel_id,
    label: win.label().to_string(),
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    maximized,
    always_on_top,
    visible,
    monitor_index,
  }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn open_detached_panel_window(
  app: tauri::AppHandle,
  panel_id: String,
  title: String,
  x: Option<i32>,
  y: Option<i32>,
  width: Option<u32>,
  height: Option<u32>,
  maximized: Option<bool>,
  always_on_top: Option<bool>,
  monitor_index: Option<usize>,
) -> Result<PanelWindowInfo, String> {
  let clean_id = sanitize_panel_id(&panel_id);
  let label = panel_label(&clean_id);

  if let Some(existing) = app.get_webview_window(&label) {
    let _ = existing.unminimize();
    let _ = existing.show();
    if let (Some(px), Some(py)) = (x, y) {
      let _ = existing.set_position(PhysicalPosition::new(px, py));
    }
    if let (Some(pw), Some(ph)) = (width, height) {
      if pw >= 320 && ph >= 220 {
        let _ = existing.set_size(PhysicalSize::new(pw, ph));
      }
    }
    if let Some(aot) = always_on_top {
      let _ = existing.set_always_on_top(aot);
    }
    if maximized == Some(true) {
      let _ = existing.maximize();
    } else if maximized == Some(false) {
      let _ = existing.unmaximize();
    }
    let _ = existing.set_focus();
    return Ok(snapshot_window(&app, &existing, clean_id));
  }

  let url = format!("index.html?detachedPanel={clean_id}");
  let win_title = if title.trim().is_empty() {
    format!("{clean_id} — StitchDVR")
  } else {
    format!("{} — StitchDVR", title.trim())
  };

  let mut init_w = width.unwrap_or(1180).clamp(380, 7680) as f64;
  let mut init_h = height.unwrap_or(760).clamp(280, 4320) as f64;
  let mut target_phys_pos: Option<(i32, i32)> = match (x, y) {
    (Some(px), Some(py)) => Some((px, py)),
    _ => None,
  };

  // If a target monitor index is requested and no explicit x/y were provided, center on that monitor
  if target_phys_pos.is_none() {
    if let Some(idx) = monitor_index {
      if let Ok(monitors) = app.available_monitors() {
        if let Some(m) = monitors.get(idx) {
          let mp = m.position();
          let ms = m.size();
          let scale = m.scale_factor().max(1.0);
          let mw_logical = (ms.width as f64) / scale;
          let mh_logical = (ms.height as f64) / scale;
          init_w = init_w.min((mw_logical * 0.92).max(480.0));
          init_h = init_h.min((mh_logical * 0.90).max(360.0));
          let pw = (init_w * scale) as i32;
          let ph = (init_h * scale) as i32;
          let tx = mp.x + ((ms.width as i32) - pw) / 2;
          let ty = mp.y + ((ms.height as i32) - ph) / 2;
          target_phys_pos = Some((tx, ty));
        }
      }
    }
  }

  let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
    .title(&win_title)
    .inner_size(init_w, init_h)
    .min_inner_size(360.0, 260.0)
    .resizable(true)
    .maximizable(true)
    .minimizable(true)
    .closable(true)
    .decorations(true)
    .always_on_top(always_on_top.unwrap_or(false))
    .focused(true);

  let win = builder
    .build()
    .map_err(|e| format!("Failed to open detached panel window '{clean_id}': {e}"))?;

  if let Some((px, py)) = target_phys_pos {
    let _ = win.set_position(PhysicalPosition::new(px, py));
  } else {
    let _ = win.set_position(LogicalPosition::new(80.0, 60.0));
    let _ = win.set_size(LogicalSize::new(init_w, init_h));
  }
  if let (Some(pw), Some(ph)) = (width, height) {
    if target_phys_pos.is_some() && pw >= 360 && ph >= 260 {
      let _ = win.set_size(PhysicalSize::new(pw, ph));
    }
  }
  if maximized == Some(true) {
    let _ = win.maximize();
  }

  Ok(snapshot_window(&app, &win, clean_id))
}

#[tauri::command]
pub fn close_detached_panel_window(app: tauri::AppHandle, panel_id: String) -> Result<(), String> {
  let label = panel_label(&panel_id);
  if let Some(win) = app.get_webview_window(&label) {
    let _ = win.close();
  }
  Ok(())
}

#[tauri::command]
pub fn focus_detached_panel_window(app: tauri::AppHandle, panel_id: String) -> Result<bool, String> {
  let label = panel_label(&panel_id);
  if let Some(win) = app.get_webview_window(&label) {
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
    return Ok(true);
  }
  Ok(false)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn set_detached_panel_geometry(
  app: tauri::AppHandle,
  panel_id: String,
  x: Option<i32>,
  y: Option<i32>,
  width: Option<u32>,
  height: Option<u32>,
  maximized: Option<bool>,
  always_on_top: Option<bool>,
) -> Result<bool, String> {
  let label = panel_label(&panel_id);
  let Some(win) = app.get_webview_window(&label) else {
    return Ok(false);
  };
  if let Some(aot) = always_on_top {
    let _ = win.set_always_on_top(aot);
  }
  if maximized == Some(false) {
    let _ = win.unmaximize();
  }
  if let (Some(pw), Some(ph)) = (width, height) {
    if pw >= 320 && ph >= 220 {
      let _ = win.set_size(PhysicalSize::new(pw, ph));
    }
  }
  if let (Some(px), Some(py)) = (x, y) {
    let _ = win.set_position(PhysicalPosition::new(px, py));
  }
  if maximized == Some(true) {
    let _ = win.maximize();
  }
  Ok(true)
}

#[tauri::command]
pub fn move_panel_to_monitor(
  app: tauri::AppHandle,
  panel_id: String,
  monitor_index: usize,
  preset: String,
) -> Result<Option<PanelWindowInfo>, String> {
  let clean_id = sanitize_panel_id(&panel_id);
  let label = panel_label(&clean_id);
  let Some(win) = app.get_webview_window(&label) else {
    return Ok(None);
  };
  let monitors = app
    .available_monitors()
    .map_err(|e| format!("Failed to list monitors: {e}"))?;
  let Some(monitor) = monitors.get(monitor_index).or_else(|| monitors.first()) else {
    return Ok(Some(snapshot_window(&app, &win, clean_id)));
  };

  let mp = monitor.position();
  let ms = monitor.size();
  let mw = ms.width as i32;
  let mh = ms.height as i32;
  let _ = win.unminimize();
  let _ = win.unmaximize();

  match preset.trim().to_ascii_lowercase().as_str() {
    "fill" | "maximize" | "fullscreen" => {
      let _ = win.set_position(PhysicalPosition::new(mp.x, mp.y));
      let _ = win.set_size(PhysicalSize::new(ms.width, ms.height));
      let _ = win.maximize();
    }
    "left" => {
      let w = (ms.width / 2).max(400);
      let _ = win.set_position(PhysicalPosition::new(mp.x, mp.y));
      let _ = win.set_size(PhysicalSize::new(w, ms.height));
    }
    "right" => {
      let w = (ms.width / 2).max(400);
      let _ = win.set_position(PhysicalPosition::new(mp.x + mw / 2, mp.y));
      let _ = win.set_size(PhysicalSize::new(w, ms.height));
    }
    "top" => {
      let h = (ms.height / 2).max(300);
      let _ = win.set_position(PhysicalPosition::new(mp.x, mp.y));
      let _ = win.set_size(PhysicalSize::new(ms.width, h));
    }
    "bottom" => {
      let h = (ms.height / 2).max(300);
      let _ = win.set_position(PhysicalPosition::new(mp.x, mp.y + mh / 2));
      let _ = win.set_size(PhysicalSize::new(ms.width, h));
    }
    _ => {
      // center ~78% x 80% on target monitor
      let w = ((ms.width as f64) * 0.78).max(520.0) as u32;
      let h = ((ms.height as f64) * 0.80).max(380.0) as u32;
      let tx = mp.x + (mw - w as i32) / 2;
      let ty = mp.y + (mh - h as i32) / 2;
      let _ = win.set_size(PhysicalSize::new(w, h));
      let _ = win.set_position(PhysicalPosition::new(tx, ty));
    }
  }
  let _ = win.set_focus();
  Ok(Some(snapshot_window(&app, &win, clean_id)))
}

#[tauri::command]
pub fn get_detached_panel_windows(app: tauri::AppHandle) -> Result<Vec<PanelWindowInfo>, String> {
  let mut out = Vec::new();
  for (label, win) in app.webview_windows() {
    if let Some(pid) = label.strip_prefix("dock-") {
      out.push(snapshot_window(&app, &win, pid.to_string()));
    }
  }
  Ok(out)
}

#[tauri::command]
pub fn get_main_window_geometry(app: tauri::AppHandle) -> Result<Option<PanelWindowInfo>, String> {
  if let Some(main) = app.get_webview_window("main") {
    return Ok(Some(snapshot_window(&app, &main, "main".to_string())));
  }
  Ok(None)
}

#[tauri::command]
pub fn set_main_window_geometry(
  app: tauri::AppHandle,
  x: Option<i32>,
  y: Option<i32>,
  width: Option<u32>,
  height: Option<u32>,
  maximized: Option<bool>,
) -> Result<(), String> {
  if let Some(main) = app.get_webview_window("main") {
    if maximized == Some(false) {
      let _ = main.unmaximize();
    }
    if let (Some(pw), Some(ph)) = (width, height) {
      if pw >= 640 && ph >= 420 {
        let _ = main.set_size(PhysicalSize::new(pw, ph));
      }
    }
    if let (Some(px), Some(py)) = (x, y) {
      let _ = main.set_position(PhysicalPosition::new(px, py));
    }
    if maximized == Some(true) {
      let _ = main.maximize();
    }
    let _ = main.set_focus();
  }
  Ok(())
}

#[tauri::command]
pub fn redock_all_panels(app: tauri::AppHandle) -> Result<usize, String> {
  let mut closed = 0usize;
  for (label, win) in app.webview_windows() {
    if label.starts_with("dock-") {
      let _ = win.close();
      closed += 1;
    }
  }
  if let Some(main) = app.get_webview_window("main") {
    let _ = main.unminimize();
    let _ = main.show();
    let _ = main.set_focus();
  }
  Ok(closed)
}

pub fn close_all_detached_panels(app: &tauri::AppHandle) {
  for (label, win) in app.webview_windows() {
    if label.starts_with("dock-") {
      let _ = win.close();
    }
  }
}
