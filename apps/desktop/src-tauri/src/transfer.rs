//! Moving data between the Mac, Windows and the iPhone (T8-02, ADR-012): the character pictures as
//! one zip, a save slot, and learning.db, written to and read from the transfer folder
//! (`<user data>/transfer/`, seen in the Files app on the iPhone). Files the user picks in the
//! app are copied there first, so every import reads a file on disk (a big zip never sits in the
//! WebView's memory). No game logic here (CLAUDE.md: Rust is a thin layer).
//!
//! The pictures' zip: `manifest.json` (`format: "etoile-art"`, the ledger rows, the unique
//! characters' presets and the prompt templates) and `originals/<hash>.<ext>`, which is every
//! picture in the library, whether a slot uses it or not (face sheets and other reference
//! pictures included). The save's slot rows name pictures by hash, so a save moved with its
//! pictures finds them. A zip without a manifest (a folder of pictures zipped in Finder or
//! Explorer) is read too: each picture is imported as if picked one by one.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::art::{self, Asset, Library, Template};
use crate::saves;

/// The folder under the user data folder.
pub const DIR: &str = "transfer";
/// The pictures' zip format and its version.
pub const ART_FORMAT: &str = "etoile-art";
pub const ART_VERSION: u32 = 1;
/// The most a file read back for the share sheet may be (the WebView holds it in memory).
pub const MAX_SHARE_BYTES: u64 = 100 * 1024 * 1024;
/// The most a manifest may be.
const MAX_MANIFEST: u64 = 16 * 1024 * 1024;

/// What a file in the transfer folder holds, from its name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The pictures' zip (`.zip`).
    Art,
    /// A save (`.etoile`).
    Save,
    /// learning.db (`.db` or `.sqlite`).
    Learning,
    Other,
}

pub fn kind_of(name: &str) -> Kind {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".zip") {
        Kind::Art
    } else if lower.ends_with(".etoile") || lower.ends_with(".etoile.bak") {
        Kind::Save
    } else if lower.ends_with(".db") || lower.ends_with(".sqlite") {
        Kind::Learning
    } else {
        Kind::Other
    }
}

/// A file in the transfer folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub name: String,
    pub kind: Kind,
    pub bytes: u64,
    /// Milliseconds since 1970 (for the list's order and the date shown).
    pub modified_ms: Option<u64>,
}

/// A plain file name in the folder: no folders, no `..`, not hidden.
pub fn check_name(name: &str) -> Result<(), String> {
    let bad = name.is_empty()
        || name.len() > 200
        || name.starts_with('.')
        || name.contains(['/', '\\', ':', '\0']);
    if bad {
        Err(format!("not a file name in the transfer folder: {name}"))
    } else {
        Ok(())
    }
}

/// A time stamp for file names (`20261205-153000`): digits and `-` only.
pub fn check_stamp(stamp: &str) -> Result<(), String> {
    if !stamp.is_empty()
        && stamp.len() <= 32
        && stamp.bytes().all(|b| b.is_ascii_digit() || b == b'-')
    {
        Ok(())
    } else {
        Err(format!("not a time stamp: {stamp}"))
    }
}

fn info(path: &Path) -> Result<FileInfo, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(FileInfo {
        kind: kind_of(&name),
        name,
        bytes: meta.len(),
        modified_ms: meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64),
    })
}

/// The files in the folder, newest first (hidden and unfinished files left out).
pub fn list(dir: &Path) -> Vec<FileInfo> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<FileInfo> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            check_name(&n).is_ok() && !n.ends_with(".tmp")
        })
        .filter_map(|e| info(&e.path()).ok())
        .collect();
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then(a.name.cmp(&b.name)));
    out
}

/// Moves the files dropped straight into the user data folder (Finder's Files tab and the
/// Files app put them there, not in `transfer/`) into the transfer folder: zips, saves and
/// SQLite files, but never the app's own `learning.db` and its backup. Returns how many moved.
pub fn collect_dropped(root: &Path, dir: &Path) -> u32 {
    let Ok(entries) = fs::read_dir(root) else {
        return 0;
    };
    let mut moved = 0;
    for e in entries.filter_map(|e| e.ok()) {
        let name = e.file_name().to_string_lossy().into_owned();
        let own = matches!(name.as_str(), "learning.db" | "learning.db.bak");
        if own
            || check_name(&name).is_err()
            || name.ends_with(".tmp")
            || kind_of(&name) == Kind::Other
            || !e.file_type().is_ok_and(|t| t.is_file())
        {
            continue;
        }
        if fs::create_dir_all(dir).is_err() {
            return moved;
        }
        let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, "bin"));
        if fs::rename(e.path(), free_path(dir, stem, ext)).is_ok() {
            moved += 1;
        }
    }
    moved
}

/// A free name in the folder: `<stem>.<ext>`, else `<stem>-2.<ext>`, `-3`…
fn free_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let first = dir.join(format!("{stem}.{ext}"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{stem}-{n}.{ext}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

fn tmp_of(path: &Path) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".tmp");
    PathBuf::from(s)
}

/// Writes `bytes` (a file the user picked in the app) into the folder under a free name; the
/// import then reads it like any other file there.
pub fn receive(dir: &Path, name: &str, bytes: &[u8]) -> Result<FileInfo, String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // The last part of a path (a picked file's name has none, but never trust it).
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '\0') {
                '_'
            } else {
                c
            }
        })
        .collect::<String>()
        .trim_start_matches('.')
        .chars()
        .take(120)
        .collect();
    let clean = if clean.is_empty() {
        "received".to_string()
    } else {
        clean
    };
    let (stem, ext) = match clean.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), e.to_string()),
        _ => (clean.clone(), "bin".to_string()),
    };
    let path = free_path(dir, &stem, &ext);
    let tmp = tmp_of(&path);
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    info(&path)
}

/// A file's bytes for the share sheet (refused past `MAX_SHARE_BYTES`).
pub fn read(dir: &Path, name: &str) -> Result<Vec<u8>, String> {
    check_name(name)?;
    let path = dir.join(name);
    let len = fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if len > MAX_SHARE_BYTES {
        return Err(format!(
            "the file is larger than {} MB",
            MAX_SHARE_BYTES / 1024 / 1024
        ));
    }
    fs::read(&path).map_err(|e| e.to_string())
}

// ── Saves and learning.db ───────────────────────────────────────────────────────────────────

const SQLITE_HEADER: &[u8; 16] = b"SQLite format 3\0";

/// Opens an SQLite file read-only after checking its header and integrity.
fn open_checked(path: &Path) -> Result<Connection, String> {
    let mut head = [0u8; 16];
    File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .map_err(|_| "not an SQLite file".to_string())?;
    if &head != SQLITE_HEADER {
        return Err("not an SQLite file".into());
    }
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let ok: String = conn
        .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if ok != "ok" {
        return Err(format!("the file is damaged: {ok}"));
    }
    Ok(conn)
}

fn has_tables(conn: &Connection, tables: &[&str]) -> Result<bool, String> {
    for t in tables {
        let n: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [t],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Ok(false);
        }
    }
    Ok(true)
}

/// A save file: SQLite with the game's tables (`save_meta`, `teams`, `seasons`).
pub fn check_save(path: &Path) -> Result<(), String> {
    let conn = open_checked(path)?;
    if has_tables(&conn, &["save_meta", "teams", "seasons"])? {
        Ok(())
    } else {
        Err("not a PROJECT ÉTOILE save".into())
    }
}

/// learning.db: SQLite with the learning tables (docs/08 §11).
pub fn check_learning(path: &Path) -> Result<(), String> {
    let conn = open_checked(path)?;
    if has_tables(&conn, &["vocab_cards", "review_logs", "learning_profile"])? {
        Ok(())
    } else {
        Err("not a PROJECT ÉTOILE learning.db".into())
    }
}

/// Copies a save slot to `etoile-save-<slot>-<stamp>.etoile` (slots are whole files made by
/// `VACUUM INTO`, so a plain copy is consistent).
pub fn export_save(
    saves_dir: &Path,
    slot: &str,
    out: &Path,
    stamp: &str,
) -> Result<FileInfo, String> {
    saves::check_slot(slot)?;
    check_stamp(stamp)?;
    let src = saves::slot_path(saves_dir, slot);
    if !src.exists() {
        return Err(format!("the slot {slot} is empty"));
    }
    fs::create_dir_all(out).map_err(|e| e.to_string())?;
    let path = free_path(out, &format!("etoile-save-{slot}-{stamp}"), "etoile");
    let tmp = tmp_of(&path);
    fs::copy(&src, &tmp).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    info(&path)
}

/// Puts a save file into a manual slot (the slot's previous file kept as `.bak`, as a save does).
pub fn import_save(src: &Path, saves_dir: &Path, slot: &str) -> Result<(), String> {
    saves::check_slot(slot)?;
    if !slot.starts_with("manual-") {
        return Err("a save is put into a manual slot".into());
    }
    check_save(src)?;
    fs::create_dir_all(saves_dir).map_err(|e| e.to_string())?;
    let target = saves::slot_path(saves_dir, slot);
    let tmp = tmp_of(&target);
    fs::copy(src, &tmp).map_err(|e| e.to_string())?;
    if target.exists() {
        fs::rename(&target, saves_dir.join(format!("{slot}.etoile.bak")))
            .map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, &target).map_err(|e| e.to_string())
}

/// Writes learning.db as one clean file (`VACUUM INTO`, consistent while the app has it open).
pub fn export_learning(learning: &Path, out: &Path, stamp: &str) -> Result<FileInfo, String> {
    check_stamp(stamp)?;
    if !learning.exists() {
        return Err("there is no learning record yet".into());
    }
    fs::create_dir_all(out).map_err(|e| e.to_string())?;
    let path = free_path(out, &format!("etoile-learning-{stamp}"), "db");
    let tmp = tmp_of(&path);
    if tmp.exists() {
        fs::remove_file(&tmp).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(learning).map_err(|e| e.to_string())?;
    conn.execute("VACUUM INTO ?1", [tmp.to_string_lossy().as_ref()])
        .map_err(|e| e.to_string())?;
    drop(conn);
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    info(&path)
}

/// Replaces learning.db with `src` (the caller has closed its connection). The previous file is
/// kept as `learning.db.bak`.
pub fn import_learning(src: &Path, learning: &Path) -> Result<(), String> {
    check_learning(src)?;
    let dir = learning.parent().ok_or("no folder for learning.db")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = tmp_of(learning);
    fs::copy(src, &tmp).map_err(|e| e.to_string())?;
    if learning.exists() {
        let bak = dir.join("learning.db.bak");
        if bak.exists() {
            fs::remove_file(&bak).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(learning).map_err(|e| e.to_string())?;
        conn.execute("VACUUM INTO ?1", [bak.to_string_lossy().as_ref()])
            .map_err(|e| e.to_string())?;
        drop(conn);
    }
    for suffix in ["-wal", "-shm"] {
        let mut p = learning.as_os_str().to_owned();
        p.push(suffix);
        let p = PathBuf::from(p);
        if p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
    }
    fs::rename(&tmp, learning).map_err(|e| e.to_string())
}

// ── The pictures' zip ───────────────────────────────────────────────────────────────────────

/// A unique character's preset (art.db `character_art_presets`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub content_key: String,
    pub slot: String,
    pub variant: String,
    pub asset_hash: String,
    pub crop_json: Option<String>,
    pub updated_at: String,
}

/// A picture in the manifest (the ledger row).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestAsset {
    pub hash: String,
    pub original_name: Option<String>,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub has_alpha: bool,
    pub imported_at: String,
}

impl From<&Asset> for ManifestAsset {
    fn from(a: &Asset) -> Self {
        Self {
            hash: a.hash.clone(),
            original_name: a.original_name.clone(),
            format: a.format.clone(),
            width: a.width,
            height: a.height,
            has_alpha: a.has_alpha,
            imported_at: a.imported_at.clone(),
        }
    }
}

/// `manifest.json` of the pictures' zip.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: String,
    pub version: u32,
    pub exported_at: String,
    pub assets: Vec<ManifestAsset>,
    #[serde(default)]
    pub presets: Vec<Preset>,
    #[serde(default)]
    pub templates: Vec<Template>,
}

fn presets(lib: &Library) -> Result<Vec<Preset>, String> {
    let mut st = lib
        .conn
        .prepare(
            "SELECT content_key, slot, variant, asset_hash, crop_json, updated_at
               FROM character_art_presets ORDER BY content_key, slot, variant",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| {
            Ok(Preset {
                content_key: r.get(0)?,
                slot: r.get(1)?,
                variant: r.get(2)?,
                asset_hash: r.get(3)?,
                crop_json: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Writes every picture of the library, its ledger, presets and templates to
/// `etoile-art-<stamp>.zip`. The pictures are stored as they are (already compressed).
/// Pictures whose file is missing are left out (and counted).
pub fn export_art(
    lib: &Library,
    out: &Path,
    stamp: &str,
    now: &str,
) -> Result<(FileInfo, u32), String> {
    check_stamp(stamp)?;
    fs::create_dir_all(out).map_err(|e| e.to_string())?;
    let path = free_path(out, &format!("etoile-art-{stamp}"), "zip");
    let tmp = tmp_of(&path);
    let mut assets = lib.list()?;
    assets.sort_by(|a, b| a.hash.cmp(&b.hash));
    let mut kept = Vec::new();
    let mut missing = 0u32;
    let result = (|| -> Result<(), String> {
        let mut zip = ZipWriter::new(File::create(&tmp).map_err(|e| e.to_string())?);
        let stored = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .large_file(true);
        for a in &assets {
            let Some((file, _)) = art::find_original(&lib.dir, &a.hash) else {
                missing += 1;
                continue;
            };
            zip.start_file(format!("originals/{}.{}", a.hash, a.format), stored)
                .map_err(|e| e.to_string())?;
            let mut f = File::open(&file).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
            kept.push(ManifestAsset::from(a));
        }
        // The collab pictures (T12-10, `art/collab/`): stored as they are, under `collab/`.
        for (name, file) in crate::collab::list(&lib.dir) {
            zip.start_file(format!("collab/{name}"), stored)
                .map_err(|e| e.to_string())?;
            let mut f = File::open(&file).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
        }
        // The scene photos (T13-03, `art/scenes/`): stored as they are, and their ledger.
        for (name, file) in crate::collab::list_in(&lib.dir, "scenes") {
            zip.start_file(format!("scenes/{name}"), stored)
                .map_err(|e| e.to_string())?;
            let mut f = File::open(&file).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
        }
        let ledger = crate::scenes::list(lib)?;
        if !ledger.is_empty() {
            zip.start_file("scenes.json", SimpleFileOptions::default().compression_method(CompressionMethod::Deflated))
                .map_err(|e| e.to_string())?;
            zip.write_all(serde_json::to_string_pretty(&ledger).map_err(|e| e.to_string())?.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        // The study photos (T17-01, `art/study/`): stored as they are, and their ledger.
        for (name, file) in crate::collab::list_in(&lib.dir, "study") {
            zip.start_file(format!("study/{name}"), stored)
                .map_err(|e| e.to_string())?;
            let mut f = File::open(&file).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
        }
        let study_ledger = crate::study::list(lib)?;
        if !study_ledger.is_empty() {
            zip.start_file("study.json", SimpleFileOptions::default().compression_method(CompressionMethod::Deflated))
                .map_err(|e| e.to_string())?;
            zip.write_all(serde_json::to_string_pretty(&study_ledger).map_err(|e| e.to_string())?.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        // The imported assets (AS-13, `art/assets/`): the converted files as they are, and their ledger.
        for (name, file) in crate::user_assets::list_files(&lib.dir) {
            zip.start_file(format!("assets/{name}"), stored)
                .map_err(|e| e.to_string())?;
            let mut f = File::open(&file).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
        }
        let assets = crate::user_assets::list(lib)?;
        if !assets.is_empty() {
            zip.start_file("assets.json", SimpleFileOptions::default().compression_method(CompressionMethod::Deflated))
                .map_err(|e| e.to_string())?;
            zip.write_all(serde_json::to_string_pretty(&assets).map_err(|e| e.to_string())?.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        let manifest = Manifest {
            format: ART_FORMAT.into(),
            version: ART_VERSION,
            exported_at: now.into(),
            assets: kept,
            presets: presets(lib)?,
            templates: lib.templates()?,
        };
        let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file("manifest.json", deflated)
            .map_err(|e| e.to_string())?;
        zip.write_all(
            serde_json::to_string_pretty(&manifest)
                .map_err(|e| e.to_string())?
                .as_bytes(),
        )
        .map_err(|e| e.to_string())?;
        zip.finish().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok((info(&path)?, missing))
}

/// What reading a pictures' zip did.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtImportReport {
    /// Pictures new to this library.
    pub added: u32,
    /// Pictures it already had.
    pub known: u32,
    /// Presets written (new, or newer than the one here).
    pub presets: u32,
    /// Templates added (the same name, language and text are not added twice).
    pub templates: u32,
    /// Collab pictures new to this library (T12-10).
    pub collab: u32,
    /// Scene photos new to this library's ledger (T13-03).
    pub scenes: u32,
    /// Study photos (tiers 1–4) new to this library's ledger (T17-01).
    pub study: u32,
    /// Training photos (tier 5) new to this library's ledger (T24-01).
    pub training: u32,
    /// Clear images (tier 6) new to this library's ledger (T24-01).
    pub clear: u32,
    /// Imported assets new to this library's ledger (AS-13).
    pub assets: u32,
    /// Files left out, with the reason.
    pub skipped: Vec<String>,
}

fn image_ext(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".png", ".jpg", ".jpeg", ".webp"]
        .iter()
        .any(|e| lower.ends_with(e))
}

fn read_entry<R: Read + std::io::Seek>(
    zip: &mut ZipArchive<R>,
    index: usize,
    max: u64,
) -> Result<Vec<u8>, String> {
    let entry = zip.by_index(index).map_err(|e| e.to_string())?;
    if entry.size() > max {
        return Err(format!("larger than {} MB", max / 1024 / 1024));
    }
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > max {
        return Err(format!("larger than {} MB", max / 1024 / 1024));
    }
    Ok(bytes)
}

/// Stores a picture from the manifest under its hash (the hash names the file as first
/// imported, before any shrinking, so it is not checked against these bytes).
fn store_manifest_asset(lib: &Library, a: &ManifestAsset, bytes: &[u8]) -> Result<(), String> {
    let format = image::guess_format(bytes).map_err(|_| "not a PNG, JPEG or WebP file")?;
    let ext = art::ext_of(format).ok_or("not a PNG, JPEG or WebP file")?;
    if ext != a.format {
        return Err(format!("the file is {ext}, the manifest says {}", a.format));
    }
    let (w, h) = image::ImageReader::with_format(std::io::Cursor::new(bytes), format)
        .into_dimensions()
        .map_err(|e| e.to_string())?;
    if w.max(h) > art::MAX_SIDE {
        return Err(format!("larger than {} px", art::MAX_SIDE));
    }
    art::check_pixels(w, h)?;
    let path = lib.original_path(&a.hash, ext);
    let tmp = tmp_of(&path);
    fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    insert_row(lib, a, w, h, bytes.len() as u64)
}

fn insert_row(lib: &Library, a: &ManifestAsset, w: u32, h: u32, bytes: u64) -> Result<(), String> {
    lib.conn
        .execute(
            "INSERT OR IGNORE INTO art_assets
               (asset_hash, original_name, format, width, height, has_alpha, bytes, imported_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                a.hash,
                a.original_name,
                a.format,
                w,
                h,
                i64::from(a.has_alpha),
                bytes as i64,
                a.imported_at
            ],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Reads a pictures' zip into the library: with a manifest, its pictures (by hash), presets and
/// templates; every other picture in the zip is imported as a new one (shrunk as usual).
/// Nothing in this library is removed or replaced, except a preset by a newer one.
pub fn import_art(lib: &Library, src: &Path, now: &str) -> Result<ArtImportReport, String> {
    let file = File::open(src).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|_| "not a zip file".to_string())?;
    let mut report = ArtImportReport::default();

    let manifest: Option<Manifest> = match zip.index_for_name("manifest.json") {
        None => None,
        Some(i) => {
            let bytes = read_entry(&mut zip, i, MAX_MANIFEST)?;
            let m: Manifest =
                serde_json::from_slice(&bytes).map_err(|e| format!("manifest.json: {e}"))?;
            if m.format != ART_FORMAT {
                return Err(format!("manifest.json: not {ART_FORMAT}"));
            }
            if m.version > ART_VERSION {
                return Err("the zip was made by a newer version of the app".into());
            }
            Some(m)
        }
    };

    let mut claimed = std::collections::BTreeSet::new();
    if let Some(m) = &manifest {
        for a in &m.assets {
            if art::check_hash(&a.hash).is_err()
                || !["png", "jpeg", "webp"].contains(&a.format.as_str())
            {
                report
                    .skipped
                    .push(format!("{}: not a picture of the library", a.hash));
                continue;
            }
            let name = format!("originals/{}.{}", a.hash, a.format);
            claimed.insert(name.clone());
            if let Some((file, _)) = art::find_original(&lib.dir, &a.hash) {
                let (w, h) = image::image_dimensions(&file).unwrap_or((a.width, a.height));
                let bytes = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
                insert_row(lib, a, w, h, bytes)?;
                report.known += 1;
                continue;
            }
            let Some(i) = zip.index_for_name(&name) else {
                report.skipped.push(format!("{name}: missing from the zip"));
                continue;
            };
            match read_entry(&mut zip, i, art::MAX_BYTES as u64)
                .and_then(|bytes| store_manifest_asset(lib, a, &bytes))
            {
                Ok(()) => report.added += 1,
                Err(e) => report.skipped.push(format!("{name}: {e}")),
            }
        }
    }

    // The collab pictures (T12-10): back into `art/collab/`, checked as when imported.
    for i in 0..zip.len() {
        let name = match zip.by_index(i) {
            Ok(e) if e.is_file() && e.name().starts_with("collab/") => e.name().to_string(),
            _ => continue,
        };
        claimed.insert(name.clone());
        let base = name.trim_start_matches("collab/");
        let had = base
            .split_once('.')
            .is_some_and(|(h, _)| crate::collab::find(&lib.dir, h).is_some());
        if had {
            continue;
        }
        match read_entry(&mut zip, i, art::MAX_BYTES as u64).and_then(|bytes| crate::collab::import(&lib.dir, &bytes)) {
            Ok(_) => report.collab += 1,
            Err(e) => report.skipped.push(format!("{name}: {e}")),
        }
    }

    // The scene photos (T13-03): the files back into `art/scenes/`, then the ledger's rows whose
    // file is here (a number already taken goes to the next free one).
    let mut scene_files = std::collections::BTreeSet::new();
    for i in 0..zip.len() {
        let name = match zip.by_index(i) {
            Ok(e) if e.is_file() && e.name().starts_with("scenes/") => e.name().to_string(),
            _ => continue,
        };
        claimed.insert(name.clone());
        let base = name.trim_start_matches("scenes/");
        if let Some((h, _)) = base.split_once('.') {
            if crate::collab::find_in(&lib.dir, "scenes", h).is_some() {
                scene_files.insert(h.to_string());
                continue;
            }
        }
        match read_entry(&mut zip, i, art::MAX_BYTES as u64).and_then(|bytes| crate::collab::store_in(&lib.dir, "scenes", &bytes)) {
            Ok(a) => {
                scene_files.insert(a.hash);
            }
            Err(e) => report.skipped.push(format!("{name}: {e}")),
        }
    }
    if let Some(i) = zip.index_for_name("scenes.json") {
        let rows: Vec<crate::scenes::ScenePhoto> = read_entry(&mut zip, i, 16 * 1024 * 1024)
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))
            .unwrap_or_else(|e| {
                report.skipped.push(format!("scenes.json: {e}"));
                Vec::new()
            });
        let before = crate::scenes::list(lib)?.len();
        for r in rows {
            if !scene_files.contains(&r.hash) {
                report.skipped.push(format!("scenes/{}.{}: missing from the zip", r.hash, r.ext));
                continue;
            }
            if let Err(e) = crate::scenes::add_row(lib, &r.content_key, &r.venue, Some(r.number), &r.hash, &r.ext, r.seen, &r.added_at) {
                report.skipped.push(format!("scenes.json {}: {e}", r.hash));
            }
        }
        report.scenes = (crate::scenes::list(lib)?.len() - before) as u32;
    }

    // The study photos (T17-01): as the scene photos, under `study/` and `study.json`.
    let mut study_files = std::collections::BTreeSet::new();
    for i in 0..zip.len() {
        let name = match zip.by_index(i) {
            Ok(e) if e.is_file() && e.name().starts_with("study/") => e.name().to_string(),
            _ => continue,
        };
        claimed.insert(name.clone());
        let base = name.trim_start_matches("study/");
        if let Some((h, _)) = base.split_once('.') {
            if crate::collab::find_in(&lib.dir, "study", h).is_some() {
                study_files.insert(h.to_string());
                continue;
            }
        }
        match read_entry(&mut zip, i, art::MAX_BYTES as u64).and_then(|bytes| crate::collab::store_in(&lib.dir, "study", &bytes)) {
            Ok(a) => {
                study_files.insert(a.hash);
            }
            Err(e) => report.skipped.push(format!("{name}: {e}")),
        }
    }
    if let Some(i) = zip.index_for_name("study.json") {
        let rows: Vec<crate::study::StudyPhoto> = read_entry(&mut zip, i, 16 * 1024 * 1024)
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))
            .unwrap_or_else(|e| {
                report.skipped.push(format!("study.json: {e}"));
                Vec::new()
            });
        // The new rows by kind: the study's tiers, the training's photos, the clear images.
        let count = |lib: &Library| -> Result<[u32; 3], String> {
            let mut n = [0u32; 3];
            for p in crate::study::list(lib)? {
                n[match p.tier {
                    crate::study::TRAINING_TIER => 1,
                    crate::study::CLEAR_TIER => 2,
                    _ => 0,
                }] += 1;
            }
            Ok(n)
        };
        let before = count(lib)?;
        for r in rows {
            if !study_files.contains(&r.hash) {
                report.skipped.push(format!("study/{}.{}: missing from the zip", r.hash, r.ext));
                continue;
            }
            if let Err(e) = crate::study::add_row(lib, &r.content_key, r.tier, Some(r.number), &r.hash, &r.ext, r.seen, &r.added_at) {
                report.skipped.push(format!("study.json {}: {e}", r.hash));
            }
        }
        let after = count(lib)?;
        report.study = after[0] - before[0];
        report.training = after[1] - before[1];
        report.clear = after[2] - before[2];
    }

    // The imported assets (AS-13): the files back into `art/assets/` as they are (already
    // converted), then the ledger's rows whose file is here (a number taken goes after the last).
    let mut asset_files = std::collections::BTreeSet::new();
    for i in 0..zip.len() {
        let name = match zip.by_index(i) {
            Ok(e) if e.is_file() && e.name().starts_with("assets/") => e.name().to_string(),
            _ => continue,
        };
        claimed.insert(name.clone());
        let base = name.trim_start_matches("assets/").to_string();
        match read_entry(&mut zip, i, crate::user_assets::MAX_VIDEO_BYTES as u64)
            .and_then(|bytes| crate::user_assets::restore_file(&lib.dir, &base, &bytes))
        {
            Ok(()) => {
                asset_files.insert(base);
            }
            Err(e) => report.skipped.push(format!("{name}: {e}")),
        }
    }
    if let Some(i) = zip.index_for_name("assets.json") {
        let rows: Vec<crate::user_assets::UserAsset> = read_entry(&mut zip, i, 16 * 1024 * 1024)
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))
            .unwrap_or_else(|e| {
                report.skipped.push(format!("assets.json: {e}"));
                Vec::new()
            });
        let before = crate::user_assets::list(lib)?.len();
        for r in rows {
            let file = format!("{}.{}", r.hash, r.ext);
            if !asset_files.contains(&file) && crate::user_assets::files_of(&lib.dir, &r.hash).is_empty() {
                report.skipped.push(format!("assets/{file}: missing from the zip"));
                continue;
            }
            if let Err(e) = crate::user_assets::add_row(lib, &r) {
                report.skipped.push(format!("assets.json {}: {e}", r.hash));
            }
        }
        report.assets = (crate::user_assets::list(lib)?.len() - before) as u32;
    }

    // Every other picture (a zipped folder of pictures, or pictures added by hand).
    for i in 0..zip.len() {
        let name = match zip.by_index(i) {
            Ok(e) if e.is_file() => e.name().to_string(),
            _ => continue,
        };
        let base = name.rsplit('/').next().unwrap_or(&name).to_string();
        if claimed.contains(&name)
            || name.starts_with("__MACOSX/")
            || base.starts_with('.')
            || !image_ext(&base)
        {
            continue;
        }
        let result = read_entry(&mut zip, i, art::MAX_BYTES as u64).and_then(|bytes| {
            let hash = format!("{:x}", Sha256::digest(&bytes));
            let had = lib.get(&hash)?.is_some() && art::find_original(&lib.dir, &hash).is_some();
            lib.import(&bytes, Some(&base), true, now)?;
            Ok(had)
        });
        match result {
            Ok(true) => report.known += 1,
            Ok(false) => report.added += 1,
            Err(e) => report.skipped.push(format!("{name}: {e}")),
        }
    }

    if let Some(m) = &manifest {
        for p in &m.presets {
            if art::check_hash(&p.asset_hash).is_err() || lib.get(&p.asset_hash)?.is_none() {
                continue;
            }
            let changed = lib
                .conn
                .execute(
                    "INSERT INTO character_art_presets
                       (content_key, slot, variant, asset_hash, crop_json, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT (content_key, slot, variant) DO UPDATE SET
                       asset_hash = excluded.asset_hash, crop_json = excluded.crop_json,
                       updated_at = excluded.updated_at
                     WHERE excluded.updated_at > character_art_presets.updated_at",
                    params![
                        p.content_key,
                        p.slot,
                        p.variant,
                        p.asset_hash,
                        p.crop_json,
                        p.updated_at
                    ],
                )
                .map_err(|e| e.to_string())?;
            report.presets += changed as u32;
        }
        for t in &m.templates {
            let same: Option<i64> = lib
                .conn
                .query_row(
                    "SELECT template_id FROM prompt_templates
                      WHERE name = ?1 AND slot IS ?2 AND lang = ?3 AND body = ?4",
                    params![t.name, t.slot, t.lang, t.body],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if same.is_none() {
                lib.save_template(&Template { id: 0, ..t.clone() })?;
                report.templates += 1;
            }
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, ImageFormat, RgbaImage};

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("etoile-transfer-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A made-up picture (CLAUDE.md rule 10: test pictures are our own dummies).
    fn picture(w: u32, h: u32, shade: u8) -> Vec<u8> {
        let img = RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([shade, (x % 256) as u8, (y % 256) as u8, 255])
        });
        let mut out = std::io::Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(img)
            .write_to(&mut out, ImageFormat::Png)
            .unwrap();
        out.into_inner()
    }

    #[test]
    fn names_kinds_and_stamps_are_checked() {
        assert_eq!(kind_of("etoile-art-1.ZIP"), Kind::Art);
        assert_eq!(kind_of("manual-1.etoile"), Kind::Save);
        assert_eq!(kind_of("learning.db"), Kind::Learning);
        assert_eq!(kind_of("notes.txt"), Kind::Other);
        for bad in ["", "../x.zip", "a/b.zip", ".hidden", "c:\\x", "a\\b"] {
            assert!(check_name(bad).is_err(), "{bad}");
        }
        assert!(check_name("etoile-save-manual-1-20261205-120000.etoile").is_ok());
        assert!(check_stamp("20261205-120000").is_ok());
        assert!(check_stamp("2026/12/05").is_err());
        assert!(check_stamp("").is_err());
    }

    #[test]
    fn files_dropped_in_the_data_folder_move_to_the_transfer_folder() {
        let root = temp_dir("dropped");
        let dir = root.join(DIR);
        for name in [
            "etoile-art-1.zip",
            "mine.etoile",
            "theirs.db",
            "learning.db",
            "learning.db.bak",
            "learning.db-wal",
            "notes.txt",
            ".DS_Store",
        ] {
            fs::write(root.join(name), b"x").unwrap();
        }
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("mine.etoile"), b"older").unwrap();
        assert_eq!(collect_dropped(&root, &dir), 3);
        let mut names: Vec<String> = list(&dir).into_iter().map(|f| f.name).collect();
        names.sort();
        assert_eq!(
            names,
            [
                "etoile-art-1.zip",
                "mine-2.etoile",
                "mine.etoile",
                "theirs.db"
            ]
        );
        for stays in [
            "learning.db",
            "learning.db.bak",
            "learning.db-wal",
            "notes.txt",
            ".DS_Store",
        ] {
            assert!(root.join(stays).exists(), "{stays}");
        }
    }

    #[test]
    fn received_files_get_a_free_safe_name_and_are_listed_newest_first() {
        let dir = temp_dir("receive");
        let a = receive(&dir, "../../evil.zip", b"one").unwrap();
        assert_eq!(a.name, "evil.zip");
        let b = receive(&dir, "evil.zip", b"two").unwrap();
        assert_eq!(b.name, "evil-2.zip");
        fs::write(dir.join(".hidden"), b"x").unwrap();
        fs::write(dir.join("half.zip.tmp"), b"x").unwrap();
        let names: Vec<String> = list(&dir).into_iter().map(|f| f.name).collect();
        assert_eq!(names.len(), 2);
        assert!(
            names.contains(&"evil.zip".to_string()) && names.contains(&"evil-2.zip".to_string())
        );
        assert_eq!(read(&dir, "evil-2.zip").unwrap(), b"two");
        assert!(read(&dir, "../evil.zip").is_err());
    }

    fn make_save(path: &Path, team: &str) {
        let c = Connection::open(path).unwrap();
        c.execute_batch(&format!(
            "CREATE TABLE teams (team_id INTEGER PRIMARY KEY, city TEXT, nickname TEXT);
             CREATE TABLE seasons (season_id INTEGER PRIMARY KEY, year INTEGER);
             CREATE TABLE save_meta (user_team_id INTEGER, current_season_id INTEGER, turn_code TEXT, updated_at TEXT);
             INSERT INTO teams VALUES (1, 'Boston', '{team}');
             INSERT INTO seasons VALUES (1, 2027);
             INSERT INTO save_meta VALUES (1, 1, 'W01', '2026-12-05');"
        ))
        .unwrap();
    }

    #[test]
    fn a_save_goes_out_of_one_slot_and_into_another_keeping_the_old_file() {
        let root = temp_dir("save");
        let (saves_dir, out) = (root.join("saves"), root.join("transfer"));
        fs::create_dir_all(&saves_dir).unwrap();
        make_save(&saves::slot_path(&saves_dir, "manual-1"), "Stars");
        make_save(&saves::slot_path(&saves_dir, "manual-2"), "Old");
        let f = export_save(&saves_dir, "manual-1", &out, "20261205-120000").unwrap();
        assert_eq!(f.name, "etoile-save-manual-1-20261205-120000.etoile");
        assert_eq!(f.kind, Kind::Save);
        assert!(export_save(&saves_dir, "manual-3", &out, "1").is_err());

        import_save(&out.join(&f.name), &saves_dir, "manual-2").unwrap();
        let slots = saves::list_slots(&saves_dir);
        assert_eq!(slots[1].team.as_deref(), Some("Boston Stars"));
        assert!(saves_dir.join("manual-2.etoile.bak").exists());
        assert!(import_save(&out.join(&f.name), &saves_dir, "auto-1").is_err());

        fs::write(out.join("junk.etoile"), b"not a database at all, sorry").unwrap();
        assert!(import_save(&out.join("junk.etoile"), &saves_dir, "manual-3").is_err());
        let other = out.join("other.etoile");
        Connection::open(&other)
            .unwrap()
            .execute_batch("CREATE TABLE x (a);")
            .unwrap();
        assert!(import_save(&other, &saves_dir, "manual-3")
            .unwrap_err()
            .contains("not a PROJECT"));
        assert!(!saves::slot_path(&saves_dir, "manual-3").exists());
    }

    fn make_learning(path: &Path, cards: i64) {
        let c = Connection::open(path).unwrap();
        c.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE vocab_cards (id INTEGER PRIMARY KEY);
             CREATE TABLE review_logs (id INTEGER PRIMARY KEY);
             CREATE TABLE learning_profile (id INTEGER PRIMARY KEY);",
        )
        .unwrap();
        for i in 0..cards {
            c.execute("INSERT INTO vocab_cards VALUES (?1)", [i])
                .unwrap();
        }
    }

    fn cards(path: &Path) -> i64 {
        Connection::open(path)
            .unwrap()
            .query_row("SELECT count(*) FROM vocab_cards", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn learning_db_is_written_out_whole_and_replaced_with_a_backup() {
        let root = temp_dir("learning");
        let (here, out) = (root.join("learning.db"), root.join("transfer"));
        assert!(export_learning(&here, &out, "1").is_err());
        make_learning(&here, 3);
        let f = export_learning(&here, &out, "20261205-120000").unwrap();
        assert_eq!(f.name, "etoile-learning-20261205-120000.db");
        assert_eq!(cards(&out.join(&f.name)), 3);

        let theirs = root.join("theirs.db");
        make_learning(&theirs, 7);
        import_learning(&theirs, &here).unwrap();
        assert_eq!(cards(&here), 7);
        assert_eq!(cards(&root.join("learning.db.bak")), 3);

        let save = root.join("save.etoile");
        make_save(&save, "Stars");
        assert!(import_learning(&save, &here).is_err());
        assert_eq!(cards(&here), 7);
    }

    #[test]
    fn the_pictures_zip_carries_every_picture_presets_and_templates() {
        let root = temp_dir("art");
        let mine = Library::open(&root.join("mine")).unwrap();
        let used = mine
            .import(
                &picture(300, 400, 10),
                Some("12_main.png"),
                true,
                "2026-01-01",
            )
            .unwrap();
        // A face sheet: in the library, used by no slot.
        let sheet = mine
            .import(
                &picture(600, 300, 200),
                Some("eva_face_sheet.png"),
                true,
                "2026-01-02",
            )
            .unwrap();
        mine.conn
            .execute(
                "INSERT INTO character_art_presets VALUES ('char_eva', 'MAIN', '', ?1, NULL, '2026-02-01')",
                [&used.hash],
            )
            .unwrap();
        mine.save_template(&Template {
            id: 0,
            name: "mine".into(),
            slot: None,
            lang: "ja".into(),
            body: "顔".into(),
            is_default: false,
        })
        .unwrap();
        // A collab picture (T12-10): in art/collab, not in the ledger.
        let collab = crate::collab::import(&mine.dir, &picture(400, 500, 90)).unwrap();
        // A scene photo (T13-03): in art/scenes and its ledger, seen.
        let scene = crate::scenes::import(&mine, &picture(600, 800, 70), "eva", "sauna", Some(3), "2026-12-01").unwrap();
        crate::scenes::mark_seen(&mine, "eva", "sauna", &scene.hash, false).unwrap();
        // A study photo (T17-01): in art/study and its ledger, seen.
        let studied = crate::study::import(&mine, &picture(600, 800, 71), "eva", 3, Some(2), "2026-12-01").unwrap();
        crate::study::mark_seen(&mine, "eva", 3, &studied.hash, false).unwrap();
        // A training photo and a clear image (T24-01): the same ledger, counted apart.
        let trained = crate::study::import(&mine, &picture(600, 800, 72), "nico", crate::study::TRAINING_TIER, None, "2026-12-01").unwrap();
        let cleared = crate::study::import(&mine, &picture(600, 800, 73), "nico", crate::study::CLEAR_TIER, None, "2026-12-01").unwrap();
        // Imported assets (AS-13): a background (converted, with its thumbnail) and a sound.
        let bg = crate::user_assets::import(&mine, &picture(600, 900, 40), "bg", "cafe_day", Some(2), None, "2026-12-07").unwrap();
        let mut sound = b"ID3\x03\0\0\0\0\0\0".to_vec();
        sound.extend([5u8; 64]);
        let bgm = crate::user_assets::import(&mine, &sound, "bgm", "home_calm", None, Some(90.0), "2026-12-07").unwrap();
        // A study voice (T17-06): an OGG under her scene.
        let mut said = b"OggS\0\x02\0\0\0\0\0\0".to_vec();
        said.extend([9u8; 64]);
        let voice = crate::user_assets::import(&mine, &said, "voice", "eva_right", None, Some(1.2), "2026-12-07").unwrap();
        let out = root.join("transfer");
        let (f, missing) =
            export_art(&mine, &out, "20261205-120000", "2026-12-05T12:00:00Z").unwrap();
        assert_eq!(
            (f.name.as_str(), f.kind, missing),
            ("etoile-art-20261205-120000.zip", Kind::Art, 0)
        );

        let theirs = Library::open(&root.join("theirs")).unwrap();
        let r = import_art(&theirs, &out.join(&f.name), "2026-12-06").unwrap();
        assert_eq!(
            (r.added, r.known, r.presets, r.templates),
            (2, 0, 1, 1),
            "{:?}",
            r.skipped
        );
        assert!(r.skipped.is_empty());
        assert_eq!(r.collab, 1);
        assert!(crate::collab::serve(&theirs.dir, &collab.hash).is_ok());
        assert!(theirs.get(&collab.hash).unwrap().is_none());
        assert_eq!(r.scenes, 1);
        assert_eq!(crate::scenes::list(&theirs).unwrap(), vec![crate::scenes::ScenePhoto { seen: true, ..scene.clone() }]);
        assert!(crate::collab::serve_in(&theirs.dir, "scenes", &scene.hash).is_ok());
        assert_eq!((r.study, r.training, r.clear), (1, 1, 1));
        assert_eq!(crate::study::list(&theirs).unwrap(), vec![crate::study::StudyPhoto { seen: true, ..studied.clone() }, trained.clone(), cleared.clone()]);
        assert!(crate::collab::serve_in(&theirs.dir, "study", &trained.hash).is_ok());
        assert!(crate::collab::serve_in(&theirs.dir, "study", &studied.hash).is_ok());
        assert_eq!(r.assets, 3);
        assert_eq!(crate::user_assets::list(&theirs).unwrap(), vec![bg.clone(), bgm.clone(), voice.clone()]);
        assert_eq!(crate::user_assets::serve(&theirs.dir, &voice.hash, "asset").unwrap(), (said.clone(), "audio/ogg"));
        assert!(crate::user_assets::serve(&theirs.dir, &bg.hash, "asset-thumb").is_ok());
        assert_eq!(crate::user_assets::serve(&theirs.dir, &bgm.hash, "asset").unwrap().0, sound);
        let got = theirs.get(&sheet.hash).unwrap().unwrap();
        assert_eq!(
            (got.original_name.as_deref(), got.width, got.height),
            (Some("eva_face_sheet.png"), 600, 300)
        );
        assert!(art::serve(&theirs.dir, &used.hash, "orig").is_ok());

        // Again: nothing new, the template is not doubled, the preset is not older.
        let r = import_art(&theirs, &out.join(&f.name), "2026-12-07").unwrap();
        assert_eq!((r.added, r.known, r.presets, r.templates, r.collab), (0, 2, 0, 0, 0));
        assert_eq!(theirs.templates().unwrap().len(), 1);
    }

    #[test]
    fn a_zipped_folder_of_pictures_is_imported_and_bad_files_are_reported() {
        let root = temp_dir("folder");
        let lib = Library::open(&root.join("art")).unwrap();
        let zip_path = root.join("faces.zip");
        let mut zip = ZipWriter::new(File::create(&zip_path).unwrap());
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for (name, bytes) in [
            ("faces/eva_sheet.png", picture(512, 512, 1)),
            ("faces/sophie.PNG", picture(400, 600, 2)),
            ("faces/tiny.png", picture(32, 32, 3)),
            ("__MACOSX/faces/._eva_sheet.png", b"junk".to_vec()),
            ("faces/readme.txt", b"hello".to_vec()),
        ] {
            zip.start_file(name, opts).unwrap();
            zip.write_all(&bytes).unwrap();
        }
        zip.finish().unwrap();
        let r = import_art(&lib, &zip_path, "2026-12-05").unwrap();
        assert_eq!((r.added, r.known), (2, 0));
        assert_eq!(r.skipped.len(), 1, "{:?}", r.skipped);
        assert!(r.skipped[0].starts_with("faces/tiny.png"));
        assert_eq!(lib.list().unwrap().len(), 2);

        fs::write(root.join("not.zip"), b"plain text").unwrap();
        assert!(import_art(&lib, &root.join("not.zip"), "x").is_err());
    }
}
