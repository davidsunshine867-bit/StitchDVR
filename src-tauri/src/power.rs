//! The Power button of Cinema: standby, hibernate, restart and shut down.

use crate::{startup, window_watchdog};

#[derive(serde::Serialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct PowerOptions {
  /// False where none of this can be done, such as on another system than Windows.
  available: bool,
  can_sleep: bool,
  /// Windows has its hibernation file, so hibernating works now.
  can_hibernate: bool,
}

#[cfg(windows)]
mod system {
  use super::PowerOptions;
  use std::ffi::c_void;
  use std::os::windows::process::CommandExt;
  use std::process::Command;

  const CREATE_NO_WINDOW: u32 = 0x0800_0000;

  #[repr(C)]
  struct Luid {
    low: u32,
    high: i32,
  }

  #[repr(C)]
  struct TokenPrivileges {
    count: u32,
    luid: Luid,
    attributes: u32,
  }

  /// SYSTEM_POWER_CAPABILITIES is 76 bytes, and every field read here is a single byte.
  #[repr(C, align(8))]
  struct Capabilities([u8; 128]);
  const S1: usize = 3;
  const S2: usize = 4;
  const S3: usize = 5;
  const S4: usize = 6;
  const HIBER_FILE_PRESENT: usize = 8;
  const MODERN_STANDBY: usize = 20;

  #[link(name = "powrprof")]
  unsafe extern "system" {
    fn GetPwrCapabilities(capabilities: *mut Capabilities) -> u8;
    fn SetSuspendState(hibernate: u8, force: u8, wakeup_events_disabled: u8) -> u8;
  }
  #[link(name = "kernel32")]
  unsafe extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn CloseHandle(handle: *mut c_void) -> i32;
  }
  #[link(name = "advapi32")]
  unsafe extern "system" {
    fn OpenProcessToken(process: *mut c_void, access: u32, token: *mut *mut c_void) -> i32;
    fn LookupPrivilegeValueW(system: *const u16, name: *const u16, luid: *mut Luid) -> i32;
    fn AdjustTokenPrivileges(
      token: *mut c_void,
      disable_all: i32,
      new_state: *const TokenPrivileges,
      length: u32,
      previous: *mut c_void,
      previous_length: *mut u32,
    ) -> i32;
  }
  #[link(name = "user32")]
  unsafe extern "system" {
    fn GetForegroundWindow() -> *mut c_void;
    fn PostMessageW(window: *mut c_void, message: u32, wparam: usize, lparam: isize) -> i32;
  }

  fn capabilities() -> Option<Capabilities> {
    let mut found = Capabilities([0; 128]);
    // SAFETY: the buffer is larger than the structure that Windows fills in.
    (unsafe { GetPwrCapabilities(&mut found) } != 0).then_some(found)
  }

  pub fn options() -> PowerOptions {
    let Some(Capabilities(has)) = capabilities() else {
      return PowerOptions { available: true, can_sleep: true, can_hibernate: false };
    };
    PowerOptions {
      available: true,
      can_sleep: [S1, S2, S3, MODERN_STANDBY].iter().any(|i| has[*i] != 0),
      can_hibernate: has[S4] != 0 && has[HIBER_FILE_PRESENT] != 0,
    }
  }

  /// Windows asks for this before a program may suspend the computer.
  fn allow_shutdown_rights() {
    const TOKEN_ADJUST_PRIVILEGES: u32 = 0x20;
    const TOKEN_QUERY: u32 = 0x8;
    const SE_PRIVILEGE_ENABLED: u32 = 0x2;
    let name: Vec<u16> = "SeShutdownPrivilege\0".encode_utf16().collect();
    let mut state = TokenPrivileges {
      count: 1,
      luid: Luid { low: 0, high: 0 },
      attributes: SE_PRIVILEGE_ENABLED,
    };
    let mut token = std::ptr::null_mut();
    // SAFETY: every pointer is to a local that outlives the calls, and the token is closed.
    unsafe {
      if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut token) == 0 {
        return;
      }
      if LookupPrivilegeValueW(std::ptr::null(), name.as_ptr(), &mut state.luid) != 0 {
        AdjustTokenPrivileges(token, 0, &state, 0, std::ptr::null_mut(), std::ptr::null_mut());
      }
      CloseHandle(token);
    }
  }

  pub fn suspend(hibernate: bool) -> Result<(), String> {
    let has = capabilities().map(|c| c.0).unwrap_or([0; 128]);
    if !hibernate && has[S3] == 0 && has[MODERN_STANDBY] != 0 {
      const WM_SYSCOMMAND: u32 = 0x0112;
      const SC_MONITORPOWER: usize = 0xF170;
      const OFF: isize = 2;
      // These computers go into standby by themselves when their screen is turned off.
      // SAFETY: a message without pointers.
      let sent = unsafe { PostMessageW(GetForegroundWindow(), WM_SYSCOMMAND, SC_MONITORPOWER, OFF) };
      return if sent != 0 { Ok(()) } else { Err("Windows refused standby.".into()) };
    }
    allow_shutdown_rights();
    // SAFETY: plain values only.
    if unsafe { SetSuspendState(hibernate as u8, 0, 0) } != 0 {
      return Ok(());
    }
    Err(format!("Windows refused: {}", std::io::Error::last_os_error()))
  }

  pub fn shut_down(restart: bool) -> Result<(), String> {
    let out = Command::new("shutdown.exe")
      .args([if restart { "/r" } else { "/s" }, "/t", "0"])
      .creation_flags(CREATE_NO_WINDOW)
      .output()
      .map_err(|e| format!("Could not run shutdown.exe: {e}"))?;
    if out.status.success() {
      return Ok(());
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
  }

  /// Windows shows its own question for administrator rights first.
  pub fn enable_hibernate() -> Result<(), String> {
    let script = "$p = Start-Process powercfg.exe -ArgumentList '/hibernate','on' -Verb RunAs \
      -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode";
    Command::new("powershell.exe")
      .args(["-NoProfile", "-NonInteractive", "-Command", script])
      .creation_flags(CREATE_NO_WINDOW)
      .output()
      .map_err(|e| format!("Could not run PowerShell: {e}"))?;
    if options().can_hibernate {
      return Ok(());
    }
    Err("Hibernate was not turned on. It needs administrator rights, and a computer that supports it.".into())
  }
}

#[cfg(not(windows))]
mod system {
  use super::PowerOptions;
  const ONLY_WINDOWS: &str = "Only available on Windows.";

  pub fn options() -> PowerOptions {
    PowerOptions::default()
  }
  pub fn suspend(_hibernate: bool) -> Result<(), String> {
    Err(ONLY_WINDOWS.into())
  }
  pub fn shut_down(_restart: bool) -> Result<(), String> {
    Err(ONLY_WINDOWS.into())
  }
  pub fn enable_hibernate() -> Result<(), String> {
    Err(ONLY_WINDOWS.into())
  }
}

#[tauri::command(async)]
pub fn get_power_options() -> PowerOptions {
  system::options()
}

/// "sleep", "hibernate", "restart" or "shutdown". The page saves its state before it calls this.
#[tauri::command]
pub async fn run_power_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
  window_watchdog::run_off_window_thread(app, "run_power_action", move || match action.as_str() {
    "sleep" => system::suspend(false),
    "hibernate" => system::suspend(true),
    "restart" | "shutdown" => {
      // Comes back after this one restart even when it doesn't start with Windows otherwise.
      if let Err(e) = startup::start_once_after_restart() {
        log::warn!("StitchDVR will not come back by itself after the restart: {e}");
      }
      system::shut_down(action == "restart")
    }
    _ => Err(format!("Unknown power action: {action}")),
  })
  .await?
}

#[tauri::command]
pub async fn enable_hibernate(app: tauri::AppHandle) -> Result<(), String> {
  window_watchdog::run_off_window_thread(app, "enable_hibernate", system::enable_hibernate).await?
}
