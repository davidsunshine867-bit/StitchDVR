#[path = "../../../src-tauri/src/explorer.rs"]
mod explorer;
use std::{fs, process::Command, thread::sleep, time::{Duration, Instant}};
fn shot(name: &str) {
  let ps = format!("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save('shots\\{name}.png')");
  let _ = Command::new("powershell").args(["-NoProfile", "-Command", &ps]).status();
}
fn cover() {
  let _ = Command::new("powershell").args(["-NoProfile", "-Command", "Start-Process notepad -WindowStyle Maximized"]).status();
  sleep(Duration::from_millis(1500));
}
fn main() {
  fs::create_dir_all("shots").unwrap();
  let root = r"C:\stitch check\My Videos, 2022 (é)";
  fs::create_dir_all(root).unwrap();
  for i in 0..4000 { fs::write(format!(r"{root}\VID_{i:04}, a & b.mp4"), b"x").unwrap(); }
  let deep = format!(r"{root}\{}\{}", "d".repeat(110), "e".repeat(90));
  fs::create_dir_all(format!(r"\\?\{deep}")).unwrap();
  let long = format!(r"{deep}\{}.mp4", "f".repeat(70));
  fs::write(format!(r"\\?\{long}"), b"x").unwrap();
  let f = |n: u32| format!(r"{root}\VID_{n:04}, a & b.mp4");
  let cases = [
    ("1-new-window", f(3100), true), ("2-already-open", f(120), true), ("3-again-far-down", f(3999), true),
    ("4-folder", root.to_string(), false), ("5-other-folder", r"C:\Windows".into(), false),
    ("6-drive", r"C:\".into(), false), ("7-missing-file", format!(r"{root}\gone.mp4"), true), ("8-long-path", long, true),
    ("9-first-folder-again", f(2000), true),
  ];
  for (name, path, select) in cases {
    cover();
    let t = Instant::now();
    let r = explorer::reveal(path, select);
    println!("{name}: {} ms {r:?}", t.elapsed().as_millis());
    sleep(Duration::from_millis(500));
    shot(name);
  }
  println!("no such drive: {:?}", explorer::reveal(r"Q:\nothing\a.mp4".into(), true));
}
