//! Study photos (ADR-023, docs/11 §13, T17-01): the user's photos of a main character for the study
//! together, by tier (1–4) and numbered without a limit; the training's photos (5) and its clear
//! images (6) share the ledger (T24-01, docs/11 §14). The file is kept whole under
//! `<user data>/art/study/<SHA-256>.<ext>`; the ledger is art.db's `study_photos` (shared by every
//! save, the seen flag too). Served as `etoile-art://<hash>/study`.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::art::Library;
use crate::collab;

/// The training's photos (T24-01): tier 5 of the ledger.
pub const TRAINING_TIER: u32 = 5;
/// The training's clear images (T24-01): tier 6.
pub const CLEAR_TIER: u32 = 6;
/// The highest tier (6: the clear image; 1–4 are the study together's).
pub const MAX_TIER: u32 = CLEAR_TIER;

/// A study photo, as the TypeScript `StudyPhoto`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyPhoto {
    pub content_key: String,
    pub tier: u32,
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

fn check_tier(tier: u32) -> Result<(), String> {
    if (1..=MAX_TIER).contains(&tier) {
        Ok(())
    } else {
        Err(format!("not a tier: {tier}"))
    }
}

const COLUMNS: &str = "content_key, tier, number, asset_hash, ext, seen, added_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<StudyPhoto> {
    Ok(StudyPhoto {
        content_key: r.get(0)?,
        tier: r.get::<_, i64>(1)? as u32,
        number: r.get::<_, i64>(2)? as u32,
        hash: r.get(3)?,
        ext: r.get(4)?,
        seen: r.get::<_, i64>(5)? == 1,
        added_at: r.get(6)?,
    })
}

/// Every study photo, by character, tier and number.
pub fn list(lib: &Library) -> Result<Vec<StudyPhoto>, String> {
    let mut st = lib
        .conn
        .prepare(&format!("SELECT {COLUMNS} FROM study_photos ORDER BY content_key, tier, number"))
        .map_err(|e| e.to_string())?;
    let rows = st.query_map([], row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Writes a ledger row: the number asked for when it is free, else the next free one; the same
/// picture is not put twice under one character and tier (the stored row is returned).
pub fn add_row(lib: &Library, key: &str, tier: u32, number: Option<u32>, hash: &str, ext: &str, seen: bool, now: &str) -> Result<StudyPhoto, String> {
    check_key(key)?;
    check_tier(tier)?;
    crate::art::check_hash(hash)?;
    let known = lib
        .conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM study_photos WHERE content_key = ?1 AND tier = ?2 AND asset_hash = ?3"),
            params![key, tier, hash],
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
                "SELECT 1 FROM study_photos WHERE content_key = ?1 AND tier = ?2 AND number = ?3",
                params![key, tier, n],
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
                    "SELECT COALESCE(MAX(number), 0) FROM study_photos WHERE content_key = ?1 AND tier = ?2",
                    params![key, tier],
                    |r| r.get(0),
                )
                .map_err(|e| e.to_string())?;
            max as u32 + 1
        }
    };
    lib.conn
        .execute(
            "INSERT INTO study_photos (content_key, tier, number, asset_hash, ext, seen, added_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![key, tier, number, hash, ext, i64::from(seen), now],
        )
        .map_err(|e| e.to_string())?;
    Ok(StudyPhoto { content_key: key.into(), tier, number, hash: hash.into(), ext: ext.into(), seen, added_at: now.into() })
}

/// Checks and stores a photo (docs/11 §13): the file under `art/study/`, the row in the ledger.
pub fn import(lib: &Library, bytes: &[u8], key: &str, tier: u32, number: Option<u32>, now: &str) -> Result<StudyPhoto, String> {
    check_key(key)?;
    check_tier(tier)?;
    let stored = collab::store_in(&lib.dir, "study", bytes)?;
    add_row(lib, key, tier, number, &stored.hash, &stored.format, false, now)
}

/// Marks a photo seen; with `reset`, the character's other photos of the tier are unseen first
/// (every photo had been seen, docs/11 §13).
pub fn mark_seen(lib: &Library, key: &str, tier: u32, hash: &str, reset: bool) -> Result<(), String> {
    check_key(key)?;
    check_tier(tier)?;
    crate::art::check_hash(hash)?;
    if reset {
        lib.conn
            .execute("UPDATE study_photos SET seen = 0 WHERE content_key = ?1 AND tier = ?2", params![key, tier])
            .map_err(|e| e.to_string())?;
    }
    lib.conn
        .execute(
            "UPDATE study_photos SET seen = 1 WHERE content_key = ?1 AND tier = ?2 AND asset_hash = ?3",
            params![key, tier, hash],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Takes a photo off the ledger (the file stays while another row uses it).
pub fn remove(lib: &Library, key: &str, tier: u32, number: u32) -> Result<(), String> {
    check_key(key)?;
    check_tier(tier)?;
    let hash: Option<String> = lib
        .conn
        .query_row(
            "SELECT asset_hash FROM study_photos WHERE content_key = ?1 AND tier = ?2 AND number = ?3",
            params![key, tier, number],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(hash) = hash else { return Ok(()) };
    lib.conn
        .execute("DELETE FROM study_photos WHERE content_key = ?1 AND tier = ?2 AND number = ?3", params![key, tier, number])
        .map_err(|e| e.to_string())?;
    let used: i64 = lib
        .conn
        .query_row("SELECT COUNT(*) FROM study_photos WHERE asset_hash = ?1", [&hash], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if used == 0 {
        if let Some((path, _)) = collab::find_in(&lib.dir, "study", &hash) {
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
        let d = std::env::temp_dir().join(format!("etoile-study-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn picture(w: u32, h: u32, shade: u8, format: ImageFormat) -> Vec<u8> {
        let img = ImageBuffer::from_pixel(w, h, Rgb([shade, 120, 160]));
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, format).unwrap();
        out.into_inner()
    }

    #[test]
    fn photos_are_numbered_per_character_and_tier_and_stored_once() {
        let dir = temp_dir("import");
        let lib = Library::open(&dir).unwrap();
        let now = "2027-01-01T00:00:00Z";
        let a = import(&lib, &picture(600, 800, 10, ImageFormat::Png), "eva", 1, Some(1), now).unwrap();
        assert_eq!((a.tier, a.number, a.ext.as_str(), a.seen), (1, 1, "png", false));
        assert!(dir.join("study").join(format!("{}.png", a.hash)).exists());
        // Number 1 is taken: the next free one, not an overwrite.
        assert_eq!(import(&lib, &picture(600, 800, 20, ImageFormat::Png), "eva", 1, Some(1), now).unwrap().number, 2);
        // No number: after the last; the format from the bytes (a JPEG).
        let c = import(&lib, &picture(600, 800, 30, ImageFormat::Jpeg), "eva", 1, None, now).unwrap();
        assert_eq!((c.number, c.ext.as_str()), (3, "jpeg"));
        // The same file again under the same pair: the stored row.
        assert_eq!(import(&lib, &picture(600, 800, 10, ImageFormat::Png), "eva", 1, None, now).unwrap(), a);
        // Another tier starts at 1; the same picture may be in another tier.
        assert_eq!(import(&lib, &picture(600, 800, 10, ImageFormat::Png), "eva", 4, None, now).unwrap().number, 1);
        assert_eq!(list(&lib).unwrap().len(), 4);
        assert!(import(&lib, &picture(600, 800, 40, ImageFormat::Png), "Eva", 1, None, now).is_err());
        assert!(import(&lib, &picture(600, 800, 40, ImageFormat::Png), "eva", 0, None, now).is_err());
        assert!(import(&lib, &picture(600, 800, 40, ImageFormat::Png), "eva", 7, None, now).is_err());
        assert!(import(&lib, b"not a picture", "eva", 1, None, now).is_err());
        let (bytes, mime) = collab::serve_in(&dir, "study", &a.hash).unwrap();
        assert_eq!((bytes, mime), (picture(600, 800, 10, ImageFormat::Png), "image/png"));
    }

    #[test]
    fn seen_is_marked_and_reset_per_tier_and_a_removed_photo_leaves() {
        let dir = temp_dir("seen");
        let lib = Library::open(&dir).unwrap();
        let now = "2027-01-01T00:00:00Z";
        let a = import(&lib, &picture(600, 800, 1, ImageFormat::Png), "mio", 2, None, now).unwrap();
        let b = import(&lib, &picture(600, 800, 2, ImageFormat::Png), "mio", 2, None, now).unwrap();
        let other = import(&lib, &picture(600, 800, 3, ImageFormat::Png), "mio", 3, None, now).unwrap();
        mark_seen(&lib, "mio", 2, &a.hash, false).unwrap();
        mark_seen(&lib, "mio", 2, &b.hash, false).unwrap();
        mark_seen(&lib, "mio", 3, &other.hash, false).unwrap();
        assert!(list(&lib).unwrap().iter().all(|p| p.seen));
        // A reset unsees the tier's others only.
        mark_seen(&lib, "mio", 2, &a.hash, true).unwrap();
        let seen: Vec<(u32, bool)> = list(&lib).unwrap().iter().map(|p| (p.tier, p.seen)).collect();
        assert_eq!(seen, vec![(2, true), (2, false), (3, true)]);
        remove(&lib, "mio", 2, 2).unwrap();
        assert_eq!(list(&lib).unwrap().len(), 2);
        assert!(collab::find_in(&dir, "study", &b.hash).is_none());
        // A file used by another row stays.
        let again = import(&lib, &picture(600, 800, 1, ImageFormat::Png), "mio", 4, None, now).unwrap();
        remove(&lib, "mio", 4, again.number).unwrap();
        assert!(collab::find_in(&dir, "study", &a.hash).is_some());
    }

    #[test]
    fn training_and_clear_photos_are_tiers_of_their_own() {
        let dir = temp_dir("training");
        let lib = Library::open(&dir).unwrap();
        let now = "2027-01-01T00:00:00Z";
        let a = import(&lib, &picture(600, 800, 50, ImageFormat::Png), "nico", TRAINING_TIER, None, now).unwrap();
        let b = import(&lib, &picture(600, 800, 51, ImageFormat::Png), "nico", TRAINING_TIER, None, now).unwrap();
        assert_eq!((a.tier, a.number, b.number, a.seen), (5, 1, 2, false));
        // The same picture again: the stored row; as a clear image it starts at 1.
        assert_eq!(import(&lib, &picture(600, 800, 50, ImageFormat::Png), "nico", TRAINING_TIER, None, now).unwrap(), a);
        let c = import(&lib, &picture(600, 800, 50, ImageFormat::Png), "nico", CLEAR_TIER, Some(3), now).unwrap();
        assert_eq!((c.tier, c.number), (6, 3));
        // Seen and its reset stay within the tier.
        mark_seen(&lib, "nico", CLEAR_TIER, &c.hash, false).unwrap();
        mark_seen(&lib, "nico", TRAINING_TIER, &a.hash, true).unwrap();
        let seen: Vec<(u32, u32, bool)> = list(&lib).unwrap().iter().map(|p| (p.tier, p.number, p.seen)).collect();
        assert_eq!(seen, vec![(5, 1, true), (5, 2, false), (6, 3, true)]);
        // Taking off the training photo keeps the file the clear image uses.
        remove(&lib, "nico", TRAINING_TIER, 1).unwrap();
        assert!(collab::find_in(&dir, "study", &a.hash).is_some());
        assert_eq!(list(&lib).unwrap().len(), 2);
    }
}
