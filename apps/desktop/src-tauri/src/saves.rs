//! Save slots (docs/02 §13, T3-03): the game runs on a working file (`current.db`); a manual
//! save copies it into `manual-N.etoile` (the previous version kept as `.bak`), an autosave into
//! the oldest of `auto-1..3`, a load copies a slot back over the working file. Copies use
//! `VACUUM INTO` (a clean, consistent file even while the game is open). No game logic here.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

pub const CURRENT: &str = "current.db";
pub const MANUAL_SLOTS: u32 = 10;
pub const AUTO_SLOTS: u32 = 3;

/// A slot name: `manual-1`..`manual-10` or `auto-1`..`auto-3`.
pub fn check_slot(slot: &str) -> Result<(), String> {
    let ok = |prefix: &str, max: u32| {
        slot.strip_prefix(prefix)
            .and_then(|n| n.parse::<u32>().ok())
            .is_some_and(|n| (1..=max).contains(&n) && slot == format!("{prefix}{n}"))
    };
    if ok("manual-", MANUAL_SLOTS) || ok("auto-", AUTO_SLOTS) {
        Ok(())
    } else {
        Err(format!("not a save slot: {slot}"))
    }
}

pub fn slot_path(dir: &Path, slot: &str) -> PathBuf {
    dir.join(format!("{slot}.etoile"))
}

/// Removes the working file and its WAL companions (a new game starts empty).
pub fn clear_current(dir: &Path) -> Result<(), String> {
    for suffix in ["", "-wal", "-shm"] {
        let p = dir.join(format!("{CURRENT}{suffix}"));
        if p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Writes the open game into `slot`; a manual slot keeps its previous file as `.bak`.
pub fn write_slot(conn: &Connection, dir: &Path, slot: &str) -> Result<(), String> {
    check_slot(slot)?;
    let target = slot_path(dir, slot);
    let tmp = dir.join(format!("{slot}.etoile.tmp"));
    if tmp.exists() {
        fs::remove_file(&tmp).map_err(|e| e.to_string())?;
    }
    conn.execute("VACUUM INTO ?1", [tmp.to_string_lossy().as_ref()])
        .map_err(|e| e.to_string())?;
    if target.exists() && slot.starts_with("manual-") {
        fs::rename(&target, dir.join(format!("{slot}.etoile.bak"))).map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, &target).map_err(|e| e.to_string())
}

/// The autosave slot to use: an empty one, else the oldest.
pub fn next_auto_slot(dir: &Path) -> String {
    let mut best: Option<(std::time::SystemTime, String)> = None;
    for n in 1..=AUTO_SLOTS {
        let slot = format!("auto-{n}");
        match fs::metadata(slot_path(dir, &slot)).and_then(|m| m.modified()) {
            Err(_) => return slot,
            Ok(t) => {
                if best.as_ref().is_none_or(|(b, _)| t < *b) {
                    best = Some((t, slot));
                }
            }
        }
    }
    best.map(|(_, s)| s).unwrap_or_else(|| "auto-1".into())
}

/// Copies `slot` over the working file (the caller reopens it).
pub fn load_slot(dir: &Path, slot: &str) -> Result<(), String> {
    check_slot(slot)?;
    let src = slot_path(dir, slot);
    if !src.exists() {
        return Err(format!("the slot {slot} is empty"));
    }
    clear_current(dir)?;
    fs::copy(&src, dir.join(CURRENT)).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_slot(dir: &Path, slot: &str) -> Result<(), String> {
    check_slot(slot)?;
    for p in [slot_path(dir, slot), dir.join(format!("{slot}.etoile.bak"))] {
        if p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// A slot in the list (docs/06 §4.17): what its save_meta says, or why it cannot be read.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SlotInfo {
    pub slot: String,
    pub team: Option<String>,
    pub year: Option<i64>,
    pub turn_code: Option<String>,
    pub updated_at: Option<String>,
    pub error: Option<String>,
}

fn read_summary(path: &Path) -> Result<(String, i64, String, String), String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT t.city || ' ' || t.nickname, s.year, m.turn_code, m.updated_at
           FROM save_meta m JOIN teams t ON t.team_id = m.user_team_id
           JOIN seasons s ON s.season_id = m.current_season_id",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )
    .map_err(|e| e.to_string())
}

/// Every slot that holds a file, manual first.
pub fn list_slots(dir: &Path) -> Vec<SlotInfo> {
    let names = (1..=MANUAL_SLOTS)
        .map(|n| format!("manual-{n}"))
        .chain((1..=AUTO_SLOTS).map(|n| format!("auto-{n}")));
    names
        .filter(|s| slot_path(dir, s).exists())
        .map(|slot| match read_summary(&slot_path(dir, &slot)) {
            Ok((team, year, turn, at)) => SlotInfo {
                slot,
                team: Some(team),
                year: Some(year),
                turn_code: Some(turn),
                updated_at: Some(at),
                error: None,
            },
            Err(e) => SlotInfo {
                slot,
                team: None,
                year: None,
                turn_code: None,
                updated_at: None,
                error: Some(e),
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("etoile-saves-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    /// A tiny save with the tables the summary reads.
    fn game(dir: &Path, team: &str, turn: &str) -> Connection {
        let c = Connection::open(dir.join(CURRENT)).unwrap();
        c.execute_batch(
            "CREATE TABLE IF NOT EXISTS teams (team_id INTEGER PRIMARY KEY, city TEXT, nickname TEXT);
             CREATE TABLE IF NOT EXISTS seasons (season_id INTEGER PRIMARY KEY, year INTEGER);
             CREATE TABLE IF NOT EXISTS save_meta (id INTEGER PRIMARY KEY, user_team_id INTEGER,
               current_season_id INTEGER, turn_code TEXT, updated_at TEXT);
             DELETE FROM teams; DELETE FROM seasons; DELETE FROM save_meta;
             INSERT INTO seasons VALUES (1, 2027);",
        )
        .unwrap();
        c.execute("INSERT INTO teams VALUES (1, 'Las Vegas', ?1)", [team])
            .unwrap();
        c.execute("INSERT INTO save_meta VALUES (1, 1, 1, ?1, 'now')", [turn])
            .unwrap();
        c
    }

    #[test]
    fn slot_names_are_checked() {
        for ok in ["manual-1", "manual-10", "auto-1", "auto-3"] {
            assert!(check_slot(ok).is_ok(), "{ok}");
        }
        for bad in [
            "manual-0",
            "manual-11",
            "auto-4",
            "../x",
            "manual-01",
            "current",
            "",
        ] {
            assert!(check_slot(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn save_list_load_and_backup() {
        let dir = temp_dir("cycle");
        let c = game(&dir, "Étoiles", "O7");
        write_slot(&c, &dir, "manual-1").unwrap();
        c.execute("UPDATE save_meta SET turn_code = 'W1'", [])
            .unwrap();
        write_slot(&c, &dir, "manual-1").unwrap();
        assert!(dir.join("manual-1.etoile.bak").exists());
        let list = list_slots(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].team.as_deref(), Some("Las Vegas Étoiles"));
        assert_eq!(list[0].turn_code.as_deref(), Some("W1"));
        drop(c);
        // A load puts the slot back as the working file.
        let c = game(&dir, "Other", "O1");
        drop(c);
        load_slot(&dir, "manual-1").unwrap();
        let back = Connection::open(dir.join(CURRENT)).unwrap();
        let t: String = back
            .query_row("SELECT nickname FROM teams", [], |r| r.get(0))
            .unwrap();
        assert_eq!(t, "Étoiles");
        drop(back);
        delete_slot(&dir, "manual-1").unwrap();
        assert!(list_slots(&dir).is_empty());
        assert!(load_slot(&dir, "manual-1").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn autosave_uses_an_empty_slot_then_the_oldest() {
        let dir = temp_dir("auto");
        let c = game(&dir, "Étoiles", "O7");
        let mut used = vec![];
        for _ in 0..4 {
            let s = next_auto_slot(&dir);
            write_slot(&c, &dir, &s).unwrap();
            used.push(s);
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert_eq!(used, ["auto-1", "auto-2", "auto-3", "auto-1"]);
        assert!(!dir.join("auto-1.etoile.bak").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_unreadable_slot_is_listed_with_its_error() {
        let dir = temp_dir("bad");
        fs::write(slot_path(&dir, "manual-2"), b"not a database").unwrap();
        let list = list_slots(&dir);
        assert_eq!(list.len(), 1);
        assert!(list[0].error.is_some());
        fs::remove_dir_all(&dir).unwrap();
    }
}
