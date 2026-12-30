//! Changes the dates of MP4 and MOV files by overwriting only the date bytes.
//!
//! ExifTool rewrites the whole video to change a date. The dates have a fixed size, so for most
//! files a few bytes in the header are enough. Anything unusual is left to ExifTool.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::ops::Range;
use std::path::Path;

/// Seconds between 1904-01-01, where MP4 dates start, and 1970-01-01.
const MP4_EPOCH_OFFSET: i64 = 2_082_844_800;
const MAX_MOOV_BYTES: u64 = 256 * 1024 * 1024;
const CREATION_DATE_KEY: &[u8] = b"com.apple.quicktime.creationdate";

pub enum PatchError {
  /// The file was not touched, and its layout needs ExifTool.
  Unsupported(&'static str),
  /// Reading or writing failed. Any bytes already changed were put back if possible.
  Io(std::io::Error),
}

impl From<std::io::Error> for PatchError {
  fn from(err: std::io::Error) -> Self {
    PatchError::Io(err)
  }
}

#[derive(Debug, PartialEq)]
struct Edit {
  at: usize,
  bytes: Vec<u8>,
}

struct Atom {
  kind: [u8; 4],
  body: Range<usize>,
}

fn be_u32(data: &[u8], at: usize) -> Option<u32> {
  Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

/// The atoms in `range`, or None if their sizes do not add up.
fn atoms(data: &[u8], range: Range<usize>) -> Option<Vec<Atom>> {
  let mut out = Vec::new();
  let mut pos = range.start;
  while pos + 8 <= range.end {
    let size32 = be_u32(data, pos)? as u64;
    let kind: [u8; 4] = data.get(pos + 4..pos + 8)?.try_into().ok()?;
    // A list may end with four or more zero bytes.
    if size32 == 0 {
      break;
    }
    let (header, size) = if size32 == 1 {
      let large = u64::from_be_bytes(data.get(pos + 8..pos + 16)?.try_into().ok()?);
      (16usize, large)
    } else {
      (8usize, size32)
    };
    let end = pos.checked_add(usize::try_from(size).ok()?)?;
    if end < pos + header || end > range.end {
      return None;
    }
    out.push(Atom { kind, body: pos + header..end });
    pos = end;
  }
  Some(out)
}

/// Creation and modification date at the start of an mvhd, tkhd or mdhd atom.
fn push_header_dates(
  data: &[u8],
  body: &Range<usize>,
  mp4_secs: u64,
  edits: &mut Vec<Edit>,
) -> Result<(), &'static str> {
  let (at, bytes) = match data.get(body.start) {
    Some(0) => {
      let secs = u32::try_from(mp4_secs).map_err(|_| "date does not fit in this file")?;
      (body.start + 4, [secs.to_be_bytes(), secs.to_be_bytes()].concat())
    }
    Some(1) => (
      body.start + 4,
      [mp4_secs.to_be_bytes(), mp4_secs.to_be_bytes()].concat(),
    ),
    _ => return Err("unknown header version"),
  };
  if at + bytes.len() > body.end {
    return Err("header too short");
  }
  edits.push(Edit { at, bytes });
  Ok(())
}

/// `local` ("YYYY:MM:DD HH:MM:SS") and `offset` ("+HH:MM") written the way `old` is written.
fn text_date_like(old: &[u8], local: &str, offset: Option<&str>) -> Option<Vec<u8>> {
  let is_pattern = |pattern: &str| {
    old.len() == pattern.len()
      && old.iter().zip(pattern.bytes()).all(|(o, p)| match p {
        b'0' => o.is_ascii_digit(),
        b'+' => matches!(o, b'+' | b'-'),
        _ => *o == p,
      })
  };
  let iso = format!("{}T{}", local.get(..10)?.replace(':', "-"), local.get(11..)?);
  let new = if is_pattern("0000-00-00T00:00:00+0000") {
    format!("{iso}{}", offset?.replace(':', ""))
  } else if is_pattern("0000-00-00T00:00:00+00:00") {
    format!("{iso}{}", offset?)
  } else {
    return None;
  };
  (new.len() == old.len()).then(|| new.into_bytes())
}

/// The iPhone style date, which some programs prefer over the header dates.
fn push_keys_date(
  data: &[u8],
  meta: &Range<usize>,
  local: &str,
  offset: Option<&str>,
  edits: &mut Vec<Edit>,
) -> Result<(), &'static str> {
  let contains_key = data[meta.clone()]
    .windows(CREATION_DATE_KEY.len())
    .any(|w| w == CREATION_DATE_KEY);
  if !contains_key {
    return Ok(());
  }
  const ODD: &str = "unusual date tag";
  // In MP4 files a version number comes before the content, in MOV files it does not.
  let is_plain = data.get(meta.start + 4..meta.start + 8) == Some(b"hdlr");
  let start = if is_plain { meta.start } else { meta.start + 4 };
  let children = atoms(data, start..meta.end).ok_or(ODD)?;
  let keys = children.iter().find(|a| &a.kind == b"keys").ok_or(ODD)?;
  let ilst = children.iter().find(|a| &a.kind == b"ilst").ok_or(ODD)?;

  let mut wanted: Vec<u32> = Vec::new();
  let entries = keys.body.start + 8..keys.body.end;
  for (i, key) in atoms(data, entries).ok_or(ODD)?.iter().enumerate() {
    if &data[key.body.clone()] == CREATION_DATE_KEY {
      wanted.push(i as u32 + 1);
    }
  }
  for item in atoms(data, ilst.body.clone()).ok_or(ODD)? {
    if !wanted.contains(&u32::from_be_bytes(item.kind)) {
      continue;
    }
    for value in atoms(data, item.body).ok_or(ODD)? {
      if &value.kind != b"data" {
        continue;
      }
      let text = value.body.start + 8..value.body.end;
      let old = data.get(text.clone()).ok_or(ODD)?;
      let bytes = text_date_like(old, local, offset).ok_or(ODD)?;
      edits.push(Edit { at: text.start, bytes });
    }
  }
  Ok(())
}

/// Every byte range of `moov` (the atom's content) that has to change.
fn plan_edits(
  moov: &[u8],
  mp4_secs: u64,
  local: &str,
  offset: Option<&str>,
) -> Result<Vec<Edit>, &'static str> {
  const BROKEN: &str = "unusual file structure";
  let mut edits = Vec::new();
  let mut has_movie_header = false;
  for atom in atoms(moov, 0..moov.len()).ok_or(BROKEN)? {
    match &atom.kind {
      b"mvhd" => {
        push_header_dates(moov, &atom.body, mp4_secs, &mut edits)?;
        has_movie_header = true;
      }
      b"trak" => {
        for part in atoms(moov, atom.body).ok_or(BROKEN)? {
          match &part.kind {
            b"tkhd" => push_header_dates(moov, &part.body, mp4_secs, &mut edits)?,
            b"mdia" => {
              for media in atoms(moov, part.body).ok_or(BROKEN)? {
                if &media.kind == b"mdhd" {
                  push_header_dates(moov, &media.body, mp4_secs, &mut edits)?;
                }
              }
            }
            _ => {}
          }
        }
      }
      b"udta" => {
        for tag in atoms(moov, atom.body).ok_or(BROKEN)? {
          if &tag.kind == b"date" {
            let bytes = text_date_like(&moov[tag.body.clone()], local, offset)
              .ok_or("unusual date tag")?;
            edits.push(Edit { at: tag.body.start, bytes });
          }
        }
      }
      b"meta" => push_keys_date(moov, &atom.body, local, offset, &mut edits)?,
      b"cmov" => return Err("compressed header"),
      _ => {}
    }
  }
  if !has_movie_header {
    return Err(BROKEN);
  }
  Ok(edits)
}

/// Position and size of the content of the only moov atom.
fn find_moov(file: &mut File) -> Result<(u64, u64), PatchError> {
  let file_len = file.metadata()?.len();
  let mut found = None;
  let mut pos = 0u64;
  while pos + 8 <= file_len {
    file.seek(SeekFrom::Start(pos))?;
    let mut head = [0u8; 8];
    file.read_exact(&mut head)?;
    let mut header = 8u64;
    let mut size = u32::from_be_bytes(head[..4].try_into().unwrap()) as u64;
    if size == 1 {
      let mut large = [0u8; 8];
      file.read_exact(&mut large)?;
      size = u64::from_be_bytes(large);
      header = 16;
    } else if size == 0 {
      size = file_len - pos;
    }
    let end = pos.checked_add(size);
    if size < header || end.is_none_or(|e| e > file_len) {
      return Err(PatchError::Unsupported("unusual file structure"));
    }
    if &head[4..] == b"moov" {
      if found.is_some() {
        return Err(PatchError::Unsupported("more than one header"));
      }
      found = Some((pos + header, size - header));
    }
    pos += size;
  }
  match found {
    Some((_, size)) if size > MAX_MOOV_BYTES => Err(PatchError::Unsupported("header too large")),
    Some(moov) => Ok(moov),
    None => Err(PatchError::Unsupported("no header found")),
  }
}

fn read_moov(file: &mut File, at: u64, len: u64) -> std::io::Result<Vec<u8>> {
  let mut data = vec![0u8; len as usize];
  file.seek(SeekFrom::Start(at))?;
  file.read_exact(&mut data)?;
  Ok(data)
}

fn write_ranges(file: &mut File, moov_at: u64, data: &[u8], edits: &[Edit]) -> std::io::Result<()> {
  for edit in edits {
    file.seek(SeekFrom::Start(moov_at + edit.at as u64))?;
    file.write_all(&data[edit.at..edit.at + edit.bytes.len()])?;
  }
  file.sync_data()
}

/// Sets every date in the video, then reads it back. The size and the pictures stay as they were.
///
/// `before_write` runs once it is clear that the file can be changed this way, to make a backup.
pub fn patch_dates(
  path: &Path,
  unix_secs: i64,
  local: &str,
  offset: Option<&str>,
  before_write: impl FnOnce() -> std::io::Result<()>,
) -> Result<(), PatchError> {
  let mp4_secs = u64::try_from(unix_secs + MP4_EPOCH_OFFSET)
    .map_err(|_| PatchError::Unsupported("date does not fit in this file"))?;
  let mut file = File::open(path)?;
  let (moov_at, moov_len) = find_moov(&mut file)?;
  let before = read_moov(&mut file, moov_at, moov_len)?;
  let edits = plan_edits(&before, mp4_secs, local, offset).map_err(PatchError::Unsupported)?;
  let mut after = before.clone();
  for edit in &edits {
    after[edit.at..edit.at + edit.bytes.len()].copy_from_slice(&edit.bytes);
  }
  drop(file);

  let mut file = OpenOptions::new().read(true).write(true).open(path)?;
  before_write()?;
  let result = write_ranges(&mut file, moov_at, &after, &edits).and_then(|_| {
    if read_moov(&mut file, moov_at, moov_len)? == after {
      Ok(())
    } else {
      Err(std::io::Error::other("The file did not read back as written"))
    }
  });
  if let Err(err) = result {
    let _ = write_ranges(&mut file, moov_at, &before, &edits);
    return Err(PatchError::Io(err));
  }
  Ok(())
}

/// Seconds since 1970 for a checked "YYYY:MM:DD HH:MM:SS" in UTC.
pub fn unix_secs_from_exif(ts: &str) -> Option<i64> {
  let n = |r: Range<usize>| ts.get(r)?.parse::<i64>().ok();
  let (y, m, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
  if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
    return None;
  }
  // Days from civil, with years starting in March so that leap days come last.
  let y = if m <= 2 { y - 1 } else { y };
  let era = y.div_euclid(400);
  let yoe = y.rem_euclid(400);
  let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
  let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  let days = era * 146_097 + doe - 719_468;
  Some(days * 86_400 + n(11..13)? * 3600 + n(14..16)? * 60 + n(17..19)?)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn atom(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    [&(body.len() as u32 + 8).to_be_bytes()[..], kind, body].concat()
  }

  fn header(version: u8) -> Vec<u8> {
    [&[version, 0, 0, 0][..], &[7u8; 40][..]].concat()
  }

  #[test]
  fn converts_dates() {
    assert_eq!(unix_secs_from_exif("1970:01:01 00:00:00"), Some(0));
    assert_eq!(unix_secs_from_exif("2000:02:29 12:00:01"), Some(951_825_601));
    assert_eq!(unix_secs_from_exif("2022:10:18 15:45:13"), Some(1_666_107_913));
    assert_eq!(unix_secs_from_exif("1965:03:01 00:00:00"), Some(-152_668_800));
  }

  #[test]
  fn plans_only_date_bytes() {
    let mdia = atom(b"mdia", &atom(b"mdhd", &header(1)));
    let trak = atom(b"trak", &[atom(b"tkhd", &header(0)), mdia].concat());
    let udta = atom(b"udta", &atom(b"date", b"2022-10-18T08:45:13-0700"));
    let moov = [atom(b"mvhd", &header(0)), trak, udta].concat();
    let edits = plan_edits(&moov, 5, "2023:10:18 08:45:13", Some("-07:00")).unwrap();
    let sizes: Vec<usize> = edits.iter().map(|e| e.bytes.len()).collect();
    assert_eq!(sizes, [8, 8, 16, 24]);
    assert_eq!(edits[0].at, 12);
    assert_eq!(edits[3].bytes, b"2023-10-18T08:45:13-0700");
  }

  #[test]
  fn leaves_odd_files_alone() {
    assert!(plan_edits(&atom(b"trak", &[]), 5, "2023:10:18 08:45:13", None).is_err());
    let odd = [atom(b"mvhd", &header(0)), atom(b"udta", &atom(b"date", b"2022"))].concat();
    assert!(plan_edits(&odd, 5, "2023:10:18 08:45:13", Some("-07:00")).is_err());
    let too_late = atom(b"mvhd", &header(0));
    assert!(plan_edits(&too_late, 1 << 33, "2180:10:18 08:45:13", None).is_err());
    let mut cut_off = atom(b"mvhd", &header(0));
    cut_off.truncate(20);
    assert!(plan_edits(&cut_off, 5, "2023:10:18 08:45:13", None).is_err());
  }
}
