//! Imported assets (AS-13, ADR-009 addendum, docs/12 §10): backgrounds, music, jingles and effect
//! videos the user adds inside the app without naming files. User data under
//! `<user data>/art/assets/` (never in the repository, rule 10); the ledger is art.db's
//! `user_assets` (shared by every save, carried by the library's zip).
//!
//! - A background is converted as the asset pipeline does (docs/12 §1): a WebP of quality 85 at a
//!   long side of 2560 px (never enlarged) and a 480 px thumbnail; its shape gives the orientation.
//! - Music and jingles are kept as they are (MP3, M4A, WAV; 25 MB at most), no loudness change.
//! - An effect video is kept as it is (MP4, MOV; 30 MB at most); its first frame, taken by the
//!   WebView, is stored as a WebP still.
//! - A study voice (ADR-023, docs/12 §10.4, T17-06) is kept as it is (MP3, M4A, OGG, WAV; 25 MB at
//!   most), under the key `<character>_<scene>`; the scenes are TypeScript's.
//!
//! Served as `etoile-art://<hash>/asset`, `/asset-thumb` and `/asset-poster`. No game logic: which
//! key a file goes to is decided in TypeScript (`packages/assets`).

use std::fs;
use std::path::{Path, PathBuf};

use image::{imageops::FilterType, DynamicImage, GenericImageView};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::art::{check_hash, check_pixels, Library, MAX_SIDE};

/// docs/12 §1: a background's long side and quality, and its thumbnail's long side.
pub const BG_LONG_SIDE: u32 = 2560;
pub const BG_QUALITY: f32 = 85.0;
pub const THUMB_LONG_SIDE: u32 = 480;
pub const POSTER_LONG_SIDE: u32 = 1280;
/// The largest files taken (AS-13).
pub const MAX_IMAGE_BYTES: usize = 30 * 1024 * 1024;
pub const MAX_AUDIO_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_VIDEO_BYTES: usize = 30 * 1024 * 1024;

pub const KINDS: [&str; 5] = ["bg", "bgm", "jingle", "fx", "voice"];
const SUB: &str = "assets";

/// An imported asset, as the TypeScript `UserAsset`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAsset {
    pub kind: String,
    /// The name's key (docs/12 §2, without the number and `_wide`): `stadium_night_rain`, `home_calm`.
    pub key: String,
    pub number: u32,
    /// SHA-256 of the file as given (the same file under one key is stored once).
    pub hash: String,
    /// The stored file's extension: `webp` for a background, else the file's own.
    pub ext: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// A background's shape: `portrait` or `landscape`.
    pub orientation: Option<String>,
    pub bytes: u64,
    pub seconds: Option<f64>,
    pub poster: bool,
    pub added_at: String,
}

fn check_kind(kind: &str) -> Result<(), String> {
    if KINDS.contains(&kind) {
        Ok(())
    } else {
        Err(format!("not an asset kind: {kind}"))
    }
}

/// A key: lower-case letters, digits and `_` (the words are checked in TypeScript).
fn check_key(key: &str) -> Result<(), String> {
    if !key.is_empty()
        && key.len() <= 64
        && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
    {
        Ok(())
    } else {
        Err(format!("not an asset key: {key}"))
    }
}

/// The sound or video format of a file, by its first bytes.
pub fn sniff_media(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 12 {
        return None;
    }
    if &bytes[0..4] == b"OggS" {
        return Some("ogg");
    }
    if &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        return Some("wav");
    }
    if &bytes[0..3] == b"ID3" || (bytes[0] == 0xFF && bytes[1] & 0xE0 == 0xE0) {
        return Some("mp3");
    }
    if &bytes[4..8] == b"ftyp" {
        return Some(match &bytes[8..12] {
            b"M4A " | b"M4B " => "m4a",
            b"qt  " => "mov",
            _ => "mp4",
        });
    }
    None
}

fn mime_of(ext: &str) -> &'static str {
    match ext {
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        _ => "image/webp",
    }
}

/// Lossy WebP at a quality (the image crate writes only lossless).
pub fn encode_webp(img: &DynamicImage, quality: f32) -> Result<Vec<u8>, String> {
    let rgba = img.to_rgba8();
    let enc = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height());
    Ok(enc.encode(quality).to_vec())
}

/// A picture shrunk to a long side (never enlarged).
fn fit(img: &DynamicImage, long: u32) -> DynamicImage {
    let (w, h) = img.dimensions();
    if w.max(h) > long {
        img.resize(long, long, FilterType::Lanczos3)
    } else {
        img.clone()
    }
}

fn decode_picture(bytes: &[u8]) -> Result<DynamicImage, String> {
    let format = image::guess_format(bytes).map_err(|_| "not a PNG, JPEG or WebP file")?;
    crate::art::ext_of(format).ok_or("not a PNG, JPEG or WebP file")?;
    let (w, h) = image::ImageReader::with_format(std::io::Cursor::new(bytes), format)
        .into_dimensions()
        .map_err(|e| e.to_string())?;
    if w.max(h) > MAX_SIDE {
        return Err(format!("the picture is larger than {MAX_SIDE} px"));
    }
    check_pixels(w, h)?;
    image::load_from_memory_with_format(bytes, format).map_err(|e| e.to_string())
}

fn dir(art_dir: &Path) -> Result<PathBuf, String> {
    let d = art_dir.join(SUB);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// A stored file (before its ledger row).
#[derive(Debug, Clone, PartialEq)]
pub struct Stored {
    pub hash: String,
    pub ext: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub orientation: Option<String>,
    pub bytes: u64,
}

/// Checks, converts (a background) and stores a file under `art/assets/`.
pub fn store(art_dir: &Path, kind: &str, bytes: &[u8]) -> Result<Stored, String> {
    check_kind(kind)?;
    let hash = format!("{:x}", Sha256::digest(bytes));
    let d = dir(art_dir)?;
    if kind == "bg" {
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(format!("the file is larger than {} MB", MAX_IMAGE_BYTES / 1024 / 1024));
        }
        let img = decode_picture(bytes)?;
        let big = fit(&img, BG_LONG_SIDE);
        let (w, h) = big.dimensions();
        let path = d.join(format!("{hash}.webp"));
        let out = encode_webp(&big, BG_QUALITY)?;
        write_atomic(&path, &out)?;
        write_atomic(&d.join(format!("{hash}_thumb.webp")), &encode_webp(&fit(&img, THUMB_LONG_SIDE), 80.0)?)?;
        return Ok(Stored {
            hash,
            ext: "webp".into(),
            width: Some(w),
            height: Some(h),
            orientation: Some(if h > w { "portrait" } else { "landscape" }.into()),
            bytes: out.len() as u64,
        });
    }
    let ext = sniff_media(bytes).ok_or("not an MP3, M4A, OGG, WAV, MP4 or MOV file")?;
    let (ok, max) = match kind {
        "fx" => (["mp4", "mov"].contains(&ext), MAX_VIDEO_BYTES),
        "voice" => (["mp3", "m4a", "ogg", "wav"].contains(&ext), MAX_AUDIO_BYTES),
        _ => (["mp3", "m4a", "wav"].contains(&ext), MAX_AUDIO_BYTES),
    };
    if !ok {
        return Err(match kind {
            "fx" => "not an MP4 or MOV file",
            "voice" => "not an MP3, M4A, OGG or WAV file",
            _ => "not an MP3, M4A or WAV file",
        }
        .into());
    }
    if bytes.len() > max {
        return Err(format!("the file is larger than {} MB", max / 1024 / 1024));
    }
    let path = d.join(format!("{hash}.{ext}"));
    if !path.exists() {
        write_atomic(&path, bytes)?;
    }
    Ok(Stored { hash, ext: ext.into(), width: None, height: None, orientation: None, bytes: bytes.len() as u64 })
}

const COLUMNS: &str = "kind, key, number, asset_hash, ext, width, height, orientation, bytes, seconds, poster, added_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<UserAsset> {
    Ok(UserAsset {
        kind: r.get(0)?,
        key: r.get(1)?,
        number: r.get::<_, i64>(2)? as u32,
        hash: r.get(3)?,
        ext: r.get(4)?,
        width: r.get::<_, Option<i64>>(5)?.map(|x| x as u32),
        height: r.get::<_, Option<i64>>(6)?.map(|x| x as u32),
        orientation: r.get(7)?,
        bytes: r.get::<_, i64>(8)? as u64,
        seconds: r.get(9)?,
        poster: r.get::<_, i64>(10)? == 1,
        added_at: r.get(11)?,
    })
}

/// Every imported asset, by kind, key and number.
pub fn list(lib: &Library) -> Result<Vec<UserAsset>, String> {
    let mut st = lib
        .conn
        .prepare(&format!("SELECT {COLUMNS} FROM user_assets ORDER BY kind, key, number"))
        .map_err(|e| e.to_string())?;
    let rows = st.query_map([], row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Writes a ledger row: the number asked for when free, else the next one after the last; the same
/// file is not put twice under one key (the stored row is returned).
pub fn add_row(lib: &Library, a: &UserAsset) -> Result<UserAsset, String> {
    check_kind(&a.kind)?;
    check_key(&a.key)?;
    check_hash(&a.hash)?;
    let known = lib
        .conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM user_assets WHERE kind = ?1 AND key = ?2 AND asset_hash = ?3"),
            params![a.kind, a.key, a.hash],
            row,
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(k) = known {
        return Ok(k);
    }
    let taken: bool = lib
        .conn
        .query_row(
            "SELECT 1 FROM user_assets WHERE kind = ?1 AND key = ?2 AND number = ?3",
            params![a.kind, a.key, a.number],
            |_| Ok(()),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .is_some();
    let number = if a.number > 0 && !taken {
        a.number
    } else {
        let max: i64 = lib
            .conn
            .query_row(
                "SELECT COALESCE(MAX(number), 0) FROM user_assets WHERE kind = ?1 AND key = ?2",
                params![a.kind, a.key],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        max as u32 + 1
    };
    let out = UserAsset { number, ..a.clone() };
    lib.conn
        .execute(
            &format!("INSERT INTO user_assets ({COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)"),
            params![
                out.kind,
                out.key,
                out.number,
                out.hash,
                out.ext,
                out.width,
                out.height,
                out.orientation,
                out.bytes as i64,
                out.seconds,
                i64::from(out.poster),
                out.added_at
            ],
        )
        .map_err(|e| e.to_string())?;
    Ok(out)
}

/// Imports a file under a key (AS-13): stored and converted, numbered after the key's last one
/// unless `number` is free.
pub fn import(
    lib: &Library,
    bytes: &[u8],
    kind: &str,
    key: &str,
    number: Option<u32>,
    seconds: Option<f64>,
    now: &str,
) -> Result<UserAsset, String> {
    check_kind(kind)?;
    check_key(key)?;
    let s = store(&lib.dir, kind, bytes)?;
    add_row(
        lib,
        &UserAsset {
            kind: kind.into(),
            key: key.into(),
            number: number.unwrap_or(0),
            hash: s.hash,
            ext: s.ext,
            width: s.width,
            height: s.height,
            orientation: s.orientation,
            bytes: s.bytes,
            seconds: seconds.filter(|x| x.is_finite() && *x >= 0.0),
            poster: false,
            added_at: now.into(),
        },
    )
}

/// Stores an effect video's first frame (a picture the WebView took) as its still.
pub fn set_poster(lib: &Library, hash: &str, bytes: &[u8]) -> Result<(), String> {
    check_hash(hash)?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("the still is too large".into());
    }
    let img = decode_picture(bytes)?;
    let d = dir(&lib.dir)?;
    write_atomic(&d.join(format!("{hash}_poster.webp")), &encode_webp(&fit(&img, POSTER_LONG_SIDE), 80.0)?)?;
    lib.conn
        .execute("UPDATE user_assets SET poster = 1 WHERE kind = 'fx' AND asset_hash = ?1", [hash])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The files of a hash under `art/assets/` (the file, its thumbnail, its still).
pub fn files_of(art_dir: &Path, hash: &str) -> Vec<PathBuf> {
    list_files(art_dir)
        .into_iter()
        .filter(|(name, _)| name.starts_with(hash))
        .map(|(_, p)| p)
        .collect()
}

fn drop_unused(lib: &Library, hash: &str) -> Result<(), String> {
    let used: i64 = lib
        .conn
        .query_row("SELECT COUNT(*) FROM user_assets WHERE asset_hash = ?1", [hash], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if used == 0 {
        for p in files_of(&lib.dir, hash) {
            let _ = fs::remove_file(p);
        }
    }
    Ok(())
}

/// Takes one imported asset off (its files go when no other key uses them).
pub fn remove(lib: &Library, kind: &str, key: &str, number: u32) -> Result<(), String> {
    check_kind(kind)?;
    check_key(key)?;
    let hash: Option<String> = lib
        .conn
        .query_row(
            "SELECT asset_hash FROM user_assets WHERE kind = ?1 AND key = ?2 AND number = ?3",
            params![kind, key, number],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(hash) = hash else { return Ok(()) };
    lib.conn
        .execute("DELETE FROM user_assets WHERE kind = ?1 AND key = ?2 AND number = ?3", params![kind, key, number])
        .map_err(|e| e.to_string())?;
    drop_unused(lib, &hash)
}

/// Back to the app's standard for a key: every imported asset under it taken off.
pub fn clear(lib: &Library, kind: &str, key: &str) -> Result<(), String> {
    let numbers: Vec<u32> = list(lib)?
        .into_iter()
        .filter(|a| a.kind == kind && a.key == key)
        .map(|a| a.number)
        .collect();
    for n in numbers {
        remove(lib, kind, key, n)?;
    }
    Ok(())
}

/// Every file under `art/assets/` (`<hash>[_thumb|_poster].<ext>`), by name.
pub fn list_files(art_dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(rd) = fs::read_dir(art_dir.join(SUB)) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            check_file_name(&name).ok()?;
            Some((name, e.path()))
        })
        .collect();
    out.sort();
    out
}

/// A file name under `art/assets/`: `<hash>.<ext>`, `<hash>_thumb.webp` or `<hash>_poster.webp`.
pub fn check_file_name(name: &str) -> Result<(), String> {
    let bad = || format!("not an asset file: {name}");
    let (stem, ext) = name.split_once('.').ok_or_else(bad)?;
    let (hash, tail) = stem.split_at(stem.len().min(64));
    check_hash(hash).map_err(|_| bad())?;
    let ok = match tail {
        "" => ["webp", "mp3", "m4a", "ogg", "wav", "mp4", "mov"].contains(&ext),
        "_thumb" | "_poster" => ext == "webp",
        _ => false,
    };
    if ok {
        Ok(())
    } else {
        Err(bad())
    }
}

/// Writes a file from the library's zip back under `art/assets/` (already converted; kept when present).
pub fn restore_file(art_dir: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    check_file_name(name)?;
    let path = dir(art_dir)?.join(name);
    if !path.exists() {
        write_atomic(&path, bytes)?;
    }
    Ok(())
}

/// The bytes and media type of `etoile-art://<hash>/asset|asset-thumb|asset-poster`.
pub fn serve(art_dir: &Path, hash: &str, variant: &str) -> Result<(Vec<u8>, &'static str), String> {
    check_hash(hash)?;
    let tail = match variant {
        "asset" => "",
        "asset-thumb" => "_thumb",
        "asset-poster" => "_poster",
        _ => return Err(format!("not an asset variant: {variant}")),
    };
    let found = list_files(art_dir).into_iter().find(|(name, _)| {
        name.split_once('.').map(|(stem, _)| stem == format!("{hash}{tail}")).unwrap_or(false)
    });
    let (name, path) = found.ok_or("asset not found")?;
    let ext = name.rsplit('.').next().unwrap_or("");
    Ok((fs::read(&path).map_err(|e| e.to_string())?, mime_of(ext)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, ImageFormat, Rgb};
    use std::io::Cursor;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("etoile-assets-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn png(w: u32, h: u32, shade: u8) -> Vec<u8> {
        let img = ImageBuffer::from_fn(w, h, |x, y| Rgb([shade, (x % 256) as u8, (y % 256) as u8]));
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }

    fn mp3(tag: u8) -> Vec<u8> {
        let mut v = b"ID3\x03\x00\x00\x00\x00\x00\x00".to_vec();
        v.extend(std::iter::repeat(tag).take(200));
        v
    }

    fn mp4(brand: &[u8; 4]) -> Vec<u8> {
        let mut v = vec![0, 0, 0, 24];
        v.extend_from_slice(b"ftyp");
        v.extend_from_slice(brand);
        v.extend(std::iter::repeat(7).take(100));
        v
    }

    const NOW: &str = "2027-01-01T00:00:00Z";

    #[test]
    fn a_background_is_shrunk_to_2560_with_a_480_thumbnail_and_its_shape() {
        let dir = temp_dir("bg");
        let lib = Library::open(&dir).unwrap();
        // ChatGPT's tall picture, larger than 2560 on the long side here.
        let a = import(&lib, &png(1800, 2700, 1), "bg", "stadium_night", None, None, NOW).unwrap();
        assert_eq!((a.width, a.height, a.orientation.as_deref(), a.ext.as_str()), (Some(1707), Some(2560), Some("portrait"), "webp"));
        let (bytes, mime) = serve(&dir, &a.hash, "asset").unwrap();
        assert_eq!(mime, "image/webp");
        let img = image::load_from_memory_with_format(&bytes, ImageFormat::WebP).unwrap();
        assert_eq!(img.dimensions(), (1707, 2560));
        let (thumb, _) = serve(&dir, &a.hash, "asset-thumb").unwrap();
        assert_eq!(image::load_from_memory(&thumb).unwrap().dimensions(), (320, 480));
        // Not enlarged; wider than tall is landscape.
        let b = import(&lib, &png(1024, 600, 2), "bg", "stadium_night", None, None, NOW).unwrap();
        assert_eq!((b.width, b.height, b.orientation.as_deref(), b.number), (Some(1024), Some(600), Some("landscape"), 2));
        // A square is landscape (height is not over width).
        assert_eq!(import(&lib, &png(700, 700, 3), "bg", "cafe_day", None, None, NOW).unwrap().orientation.as_deref(), Some("landscape"));
        assert!(import(&lib, &mp3(1), "bg", "cafe_day", None, None, NOW).is_err());
    }

    #[test]
    fn numbers_are_given_in_turn_and_the_same_file_is_stored_once() {
        let dir = temp_dir("numbers");
        let lib = Library::open(&dir).unwrap();
        let a = import(&lib, &mp3(1), "bgm", "home_calm", None, Some(120.5), NOW).unwrap();
        assert_eq!((a.number, a.ext.as_str(), a.seconds), (1, "mp3", Some(120.5)));
        let b = import(&lib, &mp3(2), "bgm", "home_calm", Some(1), None, NOW).unwrap();
        assert_eq!(b.number, 2);
        assert_eq!(import(&lib, &mp3(1), "bgm", "home_calm", None, None, NOW).unwrap(), a);
        // Another key starts at 1, the same file shared.
        assert_eq!(import(&lib, &mp3(1), "jingle", "touchdown", None, None, NOW).unwrap().number, 1);
        assert_eq!(list(&lib).unwrap().len(), 3);
        // Kinds take their own formats.
        assert!(import(&lib, &mp4(b"isom"), "bgm", "home_calm", None, None, NOW).is_err());
        assert!(import(&lib, &mp3(3), "fx", "win", None, None, NOW).is_err());
        assert!(import(&lib, &mp3(3), "bgm", "Home", None, None, NOW).is_err());
        assert!(import(&lib, &mp3(3), "story", "home", None, None, NOW).is_err());
        assert_eq!(serve(&dir, &a.hash, "asset").unwrap().1, "audio/mpeg");
    }

    #[test]
    fn sounds_and_videos_are_told_by_their_first_bytes() {
        assert_eq!(sniff_media(&mp3(0)), Some("mp3"));
        assert_eq!(sniff_media(&[0xFF, 0xFB, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Some("mp3"));
        let mut wav = b"RIFF\0\0\0\0WAVEfmt ".to_vec();
        wav.extend([0; 8]);
        assert_eq!(sniff_media(&wav), Some("wav"));
        assert_eq!(sniff_media(&mp4(b"M4A ")), Some("m4a"));
        assert_eq!(sniff_media(&mp4(b"qt  ")), Some("mov"));
        assert_eq!(sniff_media(&mp4(b"isom")), Some("mp4"));
        assert_eq!(sniff_media(b"hello world!"), None);
        assert_eq!(sniff_media(&ogg(0)), Some("ogg"));
    }

    fn ogg(tag: u8) -> Vec<u8> {
        let mut v = b"OggS\x00\x02\x00\x00\x00\x00\x00\x00".to_vec();
        v.extend(std::iter::repeat(tag).take(200));
        v
    }

    #[test]
    fn a_study_voice_takes_mp3_m4a_ogg_and_wav_numbered_by_her_scene() {
        let dir = temp_dir("voice");
        let lib = Library::open(&dir).unwrap();
        let a = import(&lib, &ogg(1), "voice", "eva_right", None, Some(1.5), NOW).unwrap();
        assert_eq!((a.kind.as_str(), a.number, a.ext.as_str()), ("voice", 1, "ogg"));
        assert_eq!(serve(&dir, &a.hash, "asset").unwrap().1, "audio/ogg");
        assert_eq!(import(&lib, &mp3(1), "voice", "eva_right", None, None, NOW).unwrap().number, 2);
        assert_eq!(import(&lib, &mp4(b"M4A "), "voice", "eva_right", None, None, NOW).unwrap().number, 3);
        assert_eq!(import(&lib, &mp3(2), "voice", "mio_start", None, None, NOW).unwrap().number, 1);
        // Not a video; an OGG is a voice's only (music and jingles keep their formats).
        assert!(import(&lib, &mp4(b"isom"), "voice", "eva_right", None, None, NOW).is_err());
        assert!(import(&lib, &ogg(2), "jingle", "toast", None, None, NOW).is_err());
        // The zip's files: an OGG's name is taken back.
        assert!(check_file_name(&format!("{}.ogg", a.hash)).is_ok());
        remove(&lib, "voice", "eva_right", 1).unwrap();
        assert!(files_of(&dir, &a.hash).is_empty());
        assert_eq!(list(&lib).unwrap().iter().filter(|r| r.key == "eva_right").count(), 2);
    }

    #[test]
    fn a_video_keeps_its_still_and_removing_frees_the_files() {
        let dir = temp_dir("fx");
        let lib = Library::open(&dir).unwrap();
        let v = import(&lib, &mp4(b"isom"), "fx", "win", None, Some(4.0), NOW).unwrap();
        assert!(!v.poster);
        set_poster(&lib, &v.hash, &png(1920, 1080, 9)).unwrap();
        assert!(list(&lib).unwrap()[0].poster);
        let (still, mime) = serve(&dir, &v.hash, "asset-poster").unwrap();
        assert_eq!((image::load_from_memory(&still).unwrap().dimensions(), mime), ((1280, 720), "image/webp"));
        assert_eq!(serve(&dir, &v.hash, "asset").unwrap().1, "video/mp4");
        remove(&lib, "fx", "win", 1).unwrap();
        assert!(list(&lib).unwrap().is_empty());
        assert!(files_of(&dir, &v.hash).is_empty());
        // Back to the standard: every one under the key goes, others stay.
        let a = import(&lib, &png(600, 900, 1), "bg", "cafe_day", None, None, NOW).unwrap();
        import(&lib, &png(600, 900, 2), "bg", "cafe_day", None, None, NOW).unwrap();
        import(&lib, &png(600, 900, 1), "bg", "cafe_evening", None, None, NOW).unwrap();
        clear(&lib, "bg", "cafe_day").unwrap();
        let left = list(&lib).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].key, "cafe_evening");
        // The shared file stays while cafe_evening uses it.
        assert_eq!(files_of(&dir, &a.hash).len(), 2);
    }

    #[test]
    fn file_names_are_checked_strictly() {
        let h = "a".repeat(64);
        assert!(check_file_name(&format!("{h}.webp")).is_ok());
        assert!(check_file_name(&format!("{h}_thumb.webp")).is_ok());
        assert!(check_file_name(&format!("{h}.m4a")).is_ok());
        assert!(check_file_name(&format!("{h}_thumb.mp3")).is_err());
        assert!(check_file_name(&format!("{h}.exe")).is_err());
        assert!(check_file_name("../x.webp").is_err());
    }
}
