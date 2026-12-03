//! PROJECT ÉTOILE desktop shell (Tauri 2, docs/07 §3.3): only the SQL executor for now (T3-01).
//! Files, image processing and the `etoile-art://` protocol come with T3-03 and T3-12.

mod db;

use std::sync::Mutex;
use tauri::{Manager, State};

/// The open database (one save at a time).
#[derive(Default)]
struct Db(Mutex<Option<rusqlite::Connection>>);

/// Opens a save database under the app's data folder (`name` is a file name, no path).
#[tauri::command]
fn db_open(app: tauri::AppHandle, db: State<'_, Db>, name: String) -> Result<String, String> {
    if name.is_empty() || name.contains(['/', '\\']) || name.contains("..") {
        return Err("a save name is a plain file name".into());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("saves");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&name);
    *db.0.lock().map_err(|e| e.to_string())? = Some(db::open(&path)?);
    Ok(path.to_string_lossy().into_owned())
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
        .invoke_handler(tauri::generate_handler![db_open, db_query, db_exec_batch])
        .run(tauri::generate_context!())
        .expect("error while running the PROJECT ÉTOILE app");
}
