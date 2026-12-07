//! Scene photos (ADR-018, docs/11 §12, T13-03): the user's photos of a main character at an
//! intimate spot, numbered per character and place without a limit. The file is kept whole under
//! `<user data>/art/scenes/<SHA-256>.<ext>`; the ledger is art.db's `scene_photos` (shared by every
//! save, the seen flag too). Served as `etoile-art://<hash>/scenes`.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::art::Library;
use crate::collab;

/// The place words of the file names (`content/scenes/venues.json` ids).
pub const VENUES: [&str; 6] = ["sauna", "pool", "jacuzzi", "massage", "nightpool", "spa"];

/// A scene photo, as the TypeScript `ScenePhoto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenePhoto {
    pub content_key: String,
    pub venue: String,
    pub number: u32,
    pub hash: String,
    pub ext: String,
    pub seen: bool,
    pub added_at: String,
}

/// A character's content key: lower-case letters, digits and `_` (as `content/characters/*.json`).
fn check_key(key: &str) -> Result<(), String> {
    if !key.is_empty() && key.len() <= 40 && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
        Ok(())
    } else {
        Err(format!("not a character key: {key}"))
    }
}

fn check_venue(venue: &str) -> Result<(), String> {
    if VENUES.contains(&venue) {
        Ok(())
    } else {
        Err(format!("not a place: {venue}"))
    }
}

const COLUMNS: &str = "content_key, venue, number, asset_hash, ext, seen, added_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ScenePhoto> {
    Ok(ScenePhoto {
        content_key: r.get(0)?,
        venue: r.get(1)?,
        number: r.get::<_, i64>(2)? as u32,
        hash: r.get(3)?,
        ext: r.get(4)?,
        seen: r.get::<_, i64>(5)? == 1,
        added_at: r.get(6)?,
    })
}

/// Every scene photo, by character, place and number.
pub fn list(lib: &Library) -> Result<Vec<ScenePhoto>, String> {
    let mut st = lib
        .conn
        .prepare(&format!("SELECT {COLUMNS} FROM scene_photos ORDER BY content_key, venue, number"))
        .map_err(|e| e.to_string())?;
    let rows = st.query_map([], row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Writes a ledger row: the number asked for when it is free, else the next free one; the same
/// picture is not put twice under one character and place (the stored row is returned).
pub fn add_row(lib: &Library, key: &str, venue: &str, number: Option<u32>, hash: &str, ext: &str, seen: bool, now: &str) -> Result<ScenePhoto, String> {
    check_key(key)?;
    check_venue(venue)?;
    crate::art::check_hash(hash)?;
    let known = lib
        .conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM scene_photos WHERE content_key = ?1 AND venue = ?2 AND asset_hash = ?3"),
            params![key, venue, hash],
            row,
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(p) = known {
        return Ok(p);
    }
    let taken = |n: u32| -> Result<bool, String> {
        lib.conn
            .query_row(
                "SELECT 1 FROM scene_photos WHERE content_key = ?1 AND venue = ?2 AND number = ?3",
                params![key, venue, n],
                |_| Ok(()),
            )
            .optional()
            .map(|x| x.is_some())
            .map_err(|e| e.to_string())
    };
    let number = match number {
        Some(n) if n > 0 && !taken(n)? => n,
        _ => {
            let max: i64 = lib
                .conn
                .query_row(
                    "SELECT COALESCE(MAX(number), 0) FROM scene_photos WHERE content_key = ?1 AND venue = ?2",
                    params![key, venue],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            max as u32 + 1
        }
    };
    lib.conn
        .execute(
            "INSERT INTO scene_photos (content_key, venue, number, asset_hash, ext, seen, added_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![key, venue, number, hash, ext, i64::from(seen), now],
        )
        .map_err(|e| e.to_string())?;
    Ok(ScenePhoto { content_key: key.into(), venue: venue.into(), number, hash: hash.into(), ext: ext.into(), seen, added_at: now.into() })
}

/// Checks and stores a photo (docs/11 §12): the file under `art/scenes/`, the row in the ledger.
pub fn import(lib: &Library, bytes: &[u8], key: &str, venue: &str, number: Option<u32>, now: &str) -> Result<ScenePhoto, String> {
    check_key(key)?;
    check_venue(venue)?;
    let stored = collab::store_in(&lib.dir, "scenes", bytes)?;
    add_row(lib, key, venue, number, &stored.hash, &stored.format, false, now)
}

/// Marks a photo seen; with `reset`, the character's other photos at the place are unseen first
/// (every photo had been seen, docs/11 §12).
pub fn mark_seen(lib: &Library, key: &str, venue: &str, hash: &str, reset: bool) -> Result<(), String> {
    check_key(key)?;
    check_venue(venue)?;
    crate::art::check_hash(hash)?;
    if reset {
        lib.conn
            .execute("UPDATE scene_photos SET seen = 0 WHERE content_key = ?1 AND venue = ?2", params![key, venue])
            .map_err(|e| e.to_string())?;
    }
    lib.conn
        .execute(
            "UPDATE scene_photos SET seen = 1 WHERE content_key = ?1 AND venue = ?2 AND asset_hash = ?3",
            params![key, venue, hash],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Takes a photo off the ledger (the file stays while another row uses it).
pub fn remove(lib: &Library, key: &str, venue: &str, number: u32) -> Result<(), String> {
    check_key(key)?;
    check_venue(venue)?;
    let hash: Option<String> = lib
        .conn
        .query_row(
            "SELECT asset_hash FROM scene_photos WHERE content_key = ?1 AND venue = ?2 AND number = ?3",
            params![key, venue, number],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(hash) = hash else { return Ok(()) };
    lib.conn
        .execute("DELETE FROM scene_photos WHERE content_key = ?1 AND venue = ?2 AND number = ?3", params![key, venue, number])
        .map_err(|e| e.to_string())?;
    let used: i64 = lib
        .conn
        .query_row("SELECT COUNT(*) FROM scene_photos WHERE asset_hash = ?1", [&hash], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if used == 0 {
        if let Some((path, _)) = collab::find_in(&lib.dir, "scenes", &hash) {
            let _ = std::fs::remove_file(path);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, ImageFormat, Rgb};
    use std::io::Cursor;
    use std::path::PathBuf;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("etoile-scenes-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn png(w: u32, h: u32, shade: u8) -> Vec<u8> {
        let img = ImageBuffer::from_pixel(w, h, Rgb([shade, 120, 160]));
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn photos_are_numbered_per_character_and_place_and_stored_once() {
        let dir = temp_dir("import");
        let lib = Library::open(&dir).unwrap();
        let now = "2027-01-01T00:00:00Z";
        let a = import(&lib, &png(600, 800, 10), "eva", "sauna", Some(1), now).unwrap();
        assert_eq!((a.number, a.ext.as_str(), a.seen), (1, "png", false));
        assert!(dir.join("scenes").join(format!("{}.png", a.hash)).exists());
        // Number 1 is taken: the next free one, not an overwrite.
        let b = import(&lib, &png(600, 800, 20), "eva", "sauna", Some(1), now).unwrap();
        assert_eq!(b.number, 2);
        // No number: after the last.
        let c = import(&lib, &png(600, 800, 30), "eva", "sauna", None, now).unwrap();
        assert_eq!(c.number, 3);
        // The same file again under the same pair: the stored row.
        assert_eq!(import(&lib, &png(600, 800, 10), "eva", "sauna", None, now).unwrap(), a);
        // Another place starts at 1.
        assert_eq!(import(&lib, &png(600, 800, 10), "eva", "pool", None, now).unwrap().number, 1);
        assert_eq!(list(&lib).unwrap().len(), 4);
        assert!(import(&lib, &png(600, 800, 40), "Eva", "sauna", None, now).is_err());
        assert!(import(&lib, &png(600, 800, 40), "eva", "beach", None, now).is_err());
        let (bytes, mime) = collab::serve_in(&dir, "scenes", &a.hash).unwrap();
        assert_eq!((bytes, mime), (png(600, 800, 10), "image/png"));
    }

    #[test]
    fn seen_is_marked_and_reset_and_a_removed_photo_leaves() {
        let dir = temp_dir("seen");
        let lib = Library::open(&dir).unwrap();
        let now = "2027-01-01T00:00:00Z";
        let a = import(&lib, &png(600, 800, 1), "mio", "spa", None, now).unwrap();
        let b = import(&lib, &png(600, 800, 2), "mio", "spa", None, now).unwrap();
        mark_seen(&lib, "mio", "spa", &a.hash, false).unwrap();
        mark_seen(&lib, "mio", "spa", &b.hash, false).unwrap();
        assert!(list(&lib).unwrap().iter().all(|p| p.seen));
        mark_seen(&lib, "mio", "spa", &a.hash, true).unwrap();
        let seen: Vec<bool> = list(&lib).unwrap().iter().map(|p| p.seen).collect();
        assert_eq!(seen, vec![true, false]);
        remove(&lib, "mio", "spa", 2).unwrap();
        assert_eq!(list(&lib).unwrap().len(), 1);
        assert!(collab::find_in(&dir, "scenes", &b.hash).is_none());
        // A scene photo can be written out as a reference picture (T13-04).
        let out = collab::export_refs_to(&dir, &dir.join("scene_refs").join("mio"), &[("mio_spa_01".into(), a.hash.clone())]).unwrap();
        assert!(out.join("mio_spa_01.png").exists());
    }
}
