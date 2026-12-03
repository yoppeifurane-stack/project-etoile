//! PROJECT ÉTOILE desktop shell (Tauri 2, docs/07 §3.3): the SQL executor (T3-01) and save
//! slots (T3-03). Image processing and the `etoile-art://` protocol come with T3-12.

mod db;
mod saves;

use std::sync::Mutex;
use tauri::{Manager, State};

/// The open database (one save at a time).
#[derive(Default)]
struct Db(Mutex<Option<rusqlite::Connection>>);

/// The saves folder under the app's data folder.
fn saves_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("saves");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Opens the working file (`current.db`); `fresh` starts it empty (a new game).
#[tauri::command]
fn game_open(app: tauri::AppHandle, db: State<'_, Db>, fresh: bool) -> Result<(), String> {
    let dir = saves_dir(&app)?;
    let mut guard = db.0.lock().map_err(|e| e.to_string())?;
    *guard = None;
    if fresh {
        saves::clear_current(&dir)?;
    }
    *guard = Some(db::open(&dir.join(saves::CURRENT))?);
    Ok(())
}

/// Saves the open game into a slot (`auto` picks the autosave slot); returns the slot.
#[tauri::command]
fn save_write(app: tauri::AppHandle, db: State<'_, Db>, slot: String) -> Result<String, String> {
    let dir = saves_dir(&app)?;
    let slot = if slot == "auto" { saves::next_auto_slot(&dir) } else { slot };
    let guard = db.0.lock().map_err(|e| e.to_string())?;
    saves::write_slot(guard.as_ref().ok_or("no game open")?, &dir, &slot)?;
    Ok(slot)
}

/// Loads a slot as the working file and opens it.
#[tauri::command]
fn save_load(app: tauri::AppHandle, db: State<'_, Db>, slot: String) -> Result<(), String> {
    let dir = saves_dir(&app)?;
    let mut guard = db.0.lock().map_err(|e| e.to_string())?;
    *guard = None;
    saves::load_slot(&dir, &slot)?;
    *guard = Some(db::open(&dir.join(saves::CURRENT))?);
    Ok(())
}

#[tauri::command]
fn save_list(app: tauri::AppHandle) -> Result<Vec<saves::SlotInfo>, String> {
    Ok(saves::list_slots(&saves_dir(&app)?))
}

#[tauri::command]
fn save_delete(app: tauri::AppHandle, slot: String) -> Result<(), String> {
    saves::delete_slot(&saves_dir(&app)?, &slot)
}

#[tauri::command]
fn db_query(
    db: State<'_, Db>,
    sql: String,
    params: Vec<serde_json::Value>,
) -> Result<Vec<serde_json::Value>, String> {
    let guard = db.0.lock().map_err(|e| e.to_string())?;
    let conn = guard.as_ref().ok_or("no database open")?;
    db::query(conn, &sql, &params)
}

#[tauri::command]
fn db_exec_batch(db: State<'_, Db>, statements: Vec<db::Statement>) -> Result<(), String> {
    let mut guard = db.0.lock().map_err(|e| e.to_string())?;
    let conn = guard.as_mut().ok_or("no database open")?;
    db::exec_batch(conn, &statements)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Db::default())
        .invoke_handler(tauri::generate_handler![
            game_open,
            db_query,
            db_exec_batch,
            save_write,
            save_load,
            save_list,
            save_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running the PROJECT ÉTOILE app");
}
