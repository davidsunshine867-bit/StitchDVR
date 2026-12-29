//! Notices when the window thread stops responding, and keeps slow work off it.
//!
//! That thread also hands every video, photo and thumbnail to the page, so anything slow on it
//! turns the player black. Reports go to the page, which writes them to the diagnostics logs.

use serde::Serialize;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::Emitter;

const CHECK_EVERY: Duration = Duration::from_secs(1);
const STALL_AFTER: Duration = Duration::from_secs(2);
const SLOW_TASK: Duration = Duration::from_secs(1);
const STARTUP_GRACE: Duration = Duration::from_secs(10);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StallReport {
  /// "window" for a frozen window, otherwise the name of the slow background task.
  source: String,
  duration_ms: u64,
}

fn report(app: &tauri::AppHandle, source: &str, took: Duration) {
  let _ = app.emit(
    "stitch-native-stall",
    StallReport {
      source: source.to_string(),
      duration_ms: took.as_millis() as u64,
    },
  );
}

/// Runs blocking work on a background thread and reports it if it was slow.
pub async fn run_off_window_thread<T: Send + 'static>(
  app: tauri::AppHandle,
  name: &'static str,
  work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(move || {
    let started = Instant::now();
    let out = work();
    let took = started.elapsed();
    if took >= SLOW_TASK {
      report(&app, name, took);
    }
    out
  })
  .await
  .map_err(|e| format!("{name} failed: {e}"))
}

pub fn start(app: tauri::AppHandle) {
  let _ = std::thread::Builder::new()
    .name("stitch-window-watchdog".to_string())
    .spawn(move || {
      std::thread::sleep(STARTUP_GRACE);
      loop {
        std::thread::sleep(CHECK_EVERY);
        let (tx, rx) = mpsc::channel::<()>();
        let sent = Instant::now();
        if app
          .run_on_main_thread(move || {
            let _ = tx.send(());
          })
          .is_err()
        {
          return;
        }
        match rx.recv_timeout(STALL_AFTER) {
          Ok(()) => continue,
          Err(mpsc::RecvTimeoutError::Disconnected) => return,
          Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        // If this thread was itself held up, the PC was asleep rather than the window stuck.
        let was_asleep = sent.elapsed() > STALL_AFTER * 3;
        if rx.recv().is_err() {
          return;
        }
        if !was_asleep {
          report(&app, "window", sent.elapsed());
        }
      }
    });
}
