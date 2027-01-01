//! Starting with Windows, and the small file with what was on screen. The page's own storage can be
//! up to a minute behind when the computer is shut down, so that is written here as well.

use crate::window_watchdog;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// Tells a start by Windows from a start by the user: drives may still be coming up.
const AUTOSTART_ARG: &str = "--autostart";
const SAFE_MODE_ARG: &str = "--safe-mode";
static SAFE_MODE_KEY_LATCH: AtomicBool = AtomicBool::new(false);

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupInfo {
  /// None where StitchDVR can't be started with the computer.
  starts_with_windows: Option<bool>,
  was_started_by_windows: bool,
}

#[cfg(windows)]
mod run_key {
  use super::AUTOSTART_ARG;
  use std::os::windows::process::CommandExt;
  use std::process::{Command, Output};

  const KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
  const ONCE_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\RunOnce";
  const NAME: &str = "StitchDVR";
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;

  fn reg(args: &[&str]) -> Result<Output, String> {
    Command::new("reg.exe")
      .args(args)
      .creation_flags(CREATE_NO_WINDOW)
      .output()
      .map_err(|e| format!("Could not run reg.exe: {e}"))
  }

  pub fn get() -> Option<bool> {
    reg(&["query", KEY, "/v", NAME]).ok().map(|out| out.status.success())
  }

  fn add(key: &str) -> Result<Output, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let command = format!("\"{}\" {AUTOSTART_ARG}", exe.display());
    reg(&["add", key, "/v", NAME, "/t", "REG_SZ", "/d", &command, "/f"])
  }

  /// Windows starts it once after the next sign-in, and then forgets it.
  pub fn set_once() -> Result<(), String> {
    let out = add(ONCE_KEY)?;
    if out.status.success() {
      return Ok(());
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
  }

  pub fn set(is_on: bool) -> Result<(), String> {
    let out = if is_on {
      add(KEY)?
    } else if get() == Some(true) {
      reg(&["delete", KEY, "/v", NAME, "/f"])?
    } else {
      return Ok(());
    };
    if out.status.success() {
      return Ok(());
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
  }
}

#[cfg(not(windows))]
mod run_key {
  pub fn get() -> Option<bool> {
    None
  }
  pub fn set(_is_on: bool) -> Result<(), String> {
    Err("Only available on Windows.".to_string())
  }
  pub fn set_once() -> Result<(), String> {
    Ok(())
  }
}

/// Does nothing when it starts with Windows anyway.
pub fn start_once_after_restart() -> Result<(), String> {
  if run_key::get() == Some(true) {
    return Ok(());
  }
  run_key::set_once()
}

#[cfg(windows)]
fn is_s_key_pressed_now() -> bool {
  #[link(name = "user32")]
  unsafe extern "system" {
    fn GetAsyncKeyState(v_key: i32) -> i16;
  }
  const VK_S: i32 = 0x53;
  const VK_CONTROL: i32 = 0x11;
  const VK_MENU: i32 = 0x12; // Alt
  unsafe {
    let s_down = GetAsyncKeyState(VK_S) < 0;
    let ctrl_down = GetAsyncKeyState(VK_CONTROL) < 0;
    let alt_down = GetAsyncKeyState(VK_MENU) < 0;
    s_down && !ctrl_down && !alt_down
  }
}

#[cfg(not(windows))]
fn is_s_key_pressed_now() -> bool {
  false
}

/// Checks as early as possible on launch whether the user is holding S (or passed --safe-mode)
/// and latches the flag so releasing S before the WebView finishes loading still enters Safe Mode.
pub fn capture_safe_mode_key_on_launch() {
  if std::env::args().any(|arg| arg == SAFE_MODE_ARG) || is_s_key_pressed_now() {
    SAFE_MODE_KEY_LATCH.store(true, Ordering::SeqCst);
  }
}

#[tauri::command(async)]
pub fn is_safe_mode_key_held() -> bool {
  if SAFE_MODE_KEY_LATCH.load(Ordering::SeqCst) {
    return true;
  }
  if is_s_key_pressed_now() {
    SAFE_MODE_KEY_LATCH.store(true, Ordering::SeqCst);
    return true;
  }
  false
}

#[tauri::command(async)]
pub fn get_startup_info() -> StartupInfo {
  StartupInfo {
    starts_with_windows: run_key::get(),
    was_started_by_windows: std::env::args().any(|arg| arg == AUTOSTART_ARG),
  }
}

#[tauri::command(async)]
pub fn set_starts_with_windows(is_on: bool) -> Result<(), String> {
  run_key::set(is_on)
}

fn resume_file() -> Result<PathBuf, String> {
  let root = crate::persisted_user_state_dir().ok_or("Could not resolve app data directory.")?;
  Ok(root.join("resume_state.json"))
}

#[tauri::command(async)]
pub fn load_resume_state() -> Option<String> {
  fs::read_to_string(resume_file().ok()?).ok()
}

#[tauri::command]
pub async fn save_resume_state(app: tauri::AppHandle, json: String) -> Result<(), String> {
  window_watchdog::run_off_window_thread(app, "save_resume_state", move || {
    static SAVE_LOCK: Mutex<()> = Mutex::new(());
    let _guard = SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = resume_file()?;
    let temp = path.with_extension("tmp");
    if let Some(folder) = path.parent() {
      fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    fs::write(&temp, json).map_err(|e| e.to_string())?;
    // Replaces the old file in one step, also on Windows.
    fs::rename(&temp, &path).map_err(|e| e.to_string())
  })
  .await?
}
