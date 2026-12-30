//! Shows a file or folder in Windows Explorer: the right window comes to the front, scrolled to the
//! file, with the file selected.
//!
//! Starting `explorer.exe /select,...` alone does not do that. It does not say which window it opened,
//! that window can stay behind the app, and in a big folder the list is still loading when it tries to
//! select. So the window is looked up by the folder it shows, and told to select the file until it has.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{
  CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
};
use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::{
  GPFIDL_DEFAULT, IFolderView, ILFindLastID, ILIsEqual, IPersistFolder2, IShellBrowser, IShellView,
  IShellWindows, IUnknown_QueryService, IWebBrowser2, SHGetPathFromIDListEx, SHOpenFolderAndSelectItems,
  SHParseDisplayName, SID_STopLevelBrowser, SVGIO_ALLVIEW, SVGIO_SELECTION, SVSI_DESELECTOTHERS,
  SVSI_ENSUREVISIBLE, SVSI_FOCUSED, SVSI_SELECT, ShellWindows,
};
use windows::Win32::UI::WindowsAndMessaging::{
  BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, HWND_NOTOPMOST, HWND_TOPMOST, IsIconic,
  IsWindowVisible, SW_RESTORE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SetForegroundWindow, SetWindowPos,
  ShowWindow,
};
use windows::core::{HSTRING, Interface, Result as WinResult};

/// A sleeping hard drive or a folder with thousands of files can take this long to appear.
const WINDOW_WAIT: Duration = Duration::from_secs(12);
const SELECT_WAIT: Duration = Duration::from_secs(10);
/// The command line of Explorer gives up on longer paths.
const MAX_COMMAND_PATH: usize = 250;

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RevealOutcome {
  /// The folder that is shown.
  pub folder: String,
  /// The path is gone, so its nearest folder is shown instead.
  pub missing: bool,
  pub selected: bool,
  pub in_front: bool,
}

struct ExplorerView {
  hwnd: HWND,
  view: IShellView,
}

struct Pidl(*mut ITEMIDLIST);

impl Pidl {
  fn parse(path: &str) -> WinResult<Self> {
    let mut raw = std::ptr::null_mut();
    unsafe { SHParseDisplayName(&HSTRING::from(path), None, &mut raw, 0, None)? };
    Ok(Self(raw))
  }

  /// The last part, which is what a folder window knows its items by.
  fn child(&self) -> *const ITEMIDLIST {
    unsafe { ILFindLastID(self.0) }
  }
}

impl Drop for Pidl {
  fn drop(&mut self) {
    unsafe { CoTaskMemFree(Some(self.0 as *const _)) };
  }
}

fn path_key(path: &str) -> String {
  path.replace('/', r"\").trim_end_matches('\\').to_lowercase()
}

fn folder_of_view(view: &IShellView) -> WinResult<String> {
  unsafe {
    let folder: IPersistFolder2 = view.cast::<IFolderView>()?.GetFolder()?;
    let pidl = Pidl(folder.GetCurFolder()?);
    let mut buf = vec![0u16; 32768];
    if !SHGetPathFromIDListEx(pidl.0, &mut buf, GPFIDL_DEFAULT).as_bool() {
      return Ok(String::new());
    }
    let len = buf.iter().position(|c| *c == 0).unwrap_or(0);
    Ok(String::from_utf16_lossy(&buf[..len]))
  }
}

/// The Explorer window that shows this folder in its open tab.
fn find_view(windows: &IShellWindows, folder_key: &str) -> Option<ExplorerView> {
  let count = unsafe { windows.Count() }.unwrap_or(0);
  // The newest window is last
  (0..count).rev().find_map(|i| unsafe {
    let item = windows.Item(&VARIANT::from(i)).ok()?;
    let browser: IWebBrowser2 = item.cast().ok()?;
    let shell: IShellBrowser = IUnknown_QueryService(&item, &SID_STopLevelBrowser).ok()?;
    let view = shell.QueryActiveShellView().ok()?;
    // Every tab is listed, but only the one in front is visible
    if !IsWindowVisible(view.GetWindow().ok()?).as_bool() || path_key(&folder_of_view(&view).ok()?) != folder_key {
      return None;
    }
    let hwnd = HWND(browser.HWND().ok()?.0 as *mut _);
    Some(ExplorerView { hwnd, view })
  })
}

fn is_selected(folder_view: &IFolderView, item: *const ITEMIDLIST) -> bool {
  unsafe {
    if folder_view.ItemCount(SVGIO_SELECTION).unwrap_or(0) != 1 {
      return false;
    }
    let Ok(focused) = folder_view.GetFocusedItem() else { return false };
    let Ok(pidl) = folder_view.Item(focused) else { return false };
    ILIsEqual(Pidl(pidl).0, item).as_bool()
  }
}

/// Selects the file and scrolls to it, again and again until the folder has finished loading.
fn select_item(view: &IShellView, item: *const ITEMIDLIST) -> bool {
  let Ok(folder_view) = view.cast::<IFolderView>() else { return false };
  let flags = (SVSI_SELECT.0 | SVSI_DESELECTOTHERS.0 | SVSI_ENSUREVISIBLE.0 | SVSI_FOCUSED.0) as u32;
  let start = Instant::now();
  let mut last_count = -1;
  loop {
    let _ = unsafe { view.SelectItem(item, flags) };
    std::thread::sleep(Duration::from_millis(150));
    let count = unsafe { folder_view.ItemCount(SVGIO_ALLVIEW) }.unwrap_or(0);
    let selected = is_selected(&folder_view, item);
    if (selected && count == last_count) || start.elapsed() > SELECT_WAIT {
      // Files that loaded in the meantime can have pushed it out of sight
      let _ = unsafe { view.SelectItem(item, flags) };
      return selected;
    }
    last_count = count;
  }
}

fn bring_to_front(hwnd: HWND) -> bool {
  unsafe {
    if IsIconic(hwnd).as_bool() {
      let _ = ShowWindow(hwnd, SW_RESTORE);
    }
    for _ in 0..6 {
      let _ = SetForegroundWindow(hwnd);
      if GetForegroundWindow() == hwnd {
        return true;
      }
      // Windows refuses when it thinks another program is in use. Sharing its input lifts that, and
      // a moment on top puts the window above the app even if the refusal stands.
      let mine = GetCurrentThreadId();
      let front = GetWindowThreadProcessId(GetForegroundWindow(), None);
      let is_attached = front != 0 && front != mine && AttachThreadInput(mine, front, true).as_bool();
      let keep = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW;
      let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, keep);
      let _ = SetWindowPos(hwnd, Some(HWND_NOTOPMOST), 0, 0, 0, 0, keep);
      let _ = BringWindowToTop(hwnd);
      let _ = SetForegroundWindow(hwnd);
      if is_attached {
        let _ = AttachThreadInput(mine, front, false);
      }
      std::thread::sleep(Duration::from_millis(90));
    }
    GetForegroundWindow() == hwnd
  }
}

fn open_with_shell(folder: &str, item: Option<&Pidl>) -> Result<(), String> {
  let target = Pidl::parse(folder).map_err(|e| format!("Explorer can't find {folder}: {e}"))?;
  let children = item.map(|i| [i.child()]);
  unsafe { SHOpenFolderAndSelectItems(target.0, children.as_ref().map(|c| c.as_slice()), 0) }
    .map_err(|e| format!("Failed to open Explorer: {e}"))
}

/// Opens a window without waiting for it.
fn open_window(folder: &str, file: Option<&str>, item: Option<&Pidl>) -> Result<(), String> {
  use std::os::windows::process::CommandExt;
  if file.unwrap_or(folder).encode_utf16().count() > MAX_COMMAND_PATH {
    return open_with_shell(folder, item);
  }
  let exe = std::env::var_os("WINDIR")
    .map(|w| PathBuf::from(w).join("explorer.exe"))
    .filter(|p| p.is_file())
    .unwrap_or_else(|| PathBuf::from("explorer.exe"));
  // raw_arg, because Explorer ignores `"/select,C:\My Videos\a.mp4"`, which is what arg() would send
  let arg = match file {
    Some(file) => format!("/select,\"{file}\""),
    None if folder.ends_with('\\') => folder.to_string(),
    None => format!("\"{folder}\""),
  };
  std::process::Command::new(exe)
    .raw_arg(arg)
    .spawn()
    .map(|_| ())
    .map_err(|e| format!("Failed to open Explorer: {e}"))
}

fn exists(path: &str) -> bool {
  Path::new(path).exists() || (path.len() > MAX_COMMAND_PATH && Path::new(&format!(r"\\?\{path}")).exists())
}

fn is_dir(path: &str) -> bool {
  Path::new(path).is_dir() || (path.len() > MAX_COMMAND_PATH && Path::new(&format!(r"\\?\{path}")).is_dir())
}

fn parent_of(path: &str) -> Option<String> {
  Path::new(path).parent().map(|p| p.to_string_lossy().to_string()).filter(|p| !p.is_empty())
}

fn reveal_on_this_thread(path: &str, select: bool) -> Result<RevealOutcome, String> {
  let missing = !exists(path);
  let mut folder = path.to_string();
  let mut file = None;
  if missing {
    while !is_dir(&folder) {
      folder = parent_of(&folder).ok_or_else(|| format!("Path does not exist: {path}"))?;
    }
  } else if !is_dir(path) {
    folder = parent_of(path).ok_or_else(|| format!("Path has no folder: {path}"))?;
    file = select.then_some(path);
  }

  let item = file.map(Pidl::parse).transpose().map_err(|e| format!("Explorer can't find {path}: {e}"))?;
  let windows: IShellWindows = unsafe { CoCreateInstance(&ShellWindows, None, CLSCTX_ALL) }
    .map_err(|e| format!("Explorer is not running: {e}"))?;
  let key = path_key(&folder);

  let mut found = find_view(&windows, &key);
  if found.is_none() {
    open_window(&folder, file, item.as_ref())?;
    let start = Instant::now();
    while found.is_none() && start.elapsed() < WINDOW_WAIT {
      std::thread::sleep(Duration::from_millis(80));
      found = find_view(&windows, &key);
    }
  }
  let Some(target) = found else {
    return Err(format!("Windows Explorer did not open {folder}"));
  };

  // In front first, so that it is seen at once while a big folder is still loading
  bring_to_front(target.hwnd);
  let selected = item.as_ref().is_some_and(|i| select_item(&target.view, i.child()));
  let in_front = bring_to_front(target.hwnd);
  Ok(RevealOutcome { folder, missing, selected, in_front })
}

/// `path` is cleaned up already. Blocks until the window is there.
pub fn reveal(path: String, select: bool) -> Result<RevealOutcome, String> {
  // A thread of its own, because the shell needs a single-threaded COM apartment
  std::thread::spawn(move || {
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok().map_err(|e| e.to_string())?;
    let outcome = reveal_on_this_thread(&path, select);
    unsafe { CoUninitialize() };
    outcome
  })
  .join()
  .map_err(|_| "Opening Windows Explorer failed".to_string())?
}
