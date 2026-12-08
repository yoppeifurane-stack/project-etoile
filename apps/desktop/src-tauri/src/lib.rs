//! PROJECT ÉTOILE desktop shell (Tauri 2, docs/07 §3.3): the SQL executor (T3-01), save slots
//! (T3-03), the art library with its `etoile-art://` protocol (T3-12, docs/11 §7) and the learning
//! database `learning.db` (T5-04, docs/08 §11). All of them live in the user data folder
//! (`paths::user_data_dir`: app data on the desktop, Documents on iOS; T8-01, ADR-012).

mod art;
mod collab;
mod scenes;
mod study;
mod user_assets;
mod db;
mod paths;
mod saves;
mod transfer;

use std::sync::Mutex;
use tauri::State;

/// The open database (one save at a time).
#[derive(Default)]
struct Db(Mutex<Option<rusqlite::Connection>>);

/// learning.db (T5-04, docs/08 §11): the French learning, shared by every save; opened on first use.
#[derive(Default)]
struct Learning(Mutex<Option<rusqlite::Connection>>);

/// The learning database under the user data folder.
fn learning_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(paths::user_data_dir(app)?.join("learning.db"))
}

fn with_learning<T>(
    app: &tauri::AppHandle,
    state: &State<'_, Learning>,
    f: impl FnOnce(&mut rusqlite::Connection) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(db::open(&learning_path(app)?)?);
    }
    f(guard.as_mut().ok_or("no learning database")?)
}

#[tauri::command]
fn learning_query(
    app: tauri::AppHandle,
    state: State<'_, Learning>,
    sql: String,
    params: Vec<serde_json::Value>,
) -> Result<Vec<serde_json::Value>, String> {
    with_learning(&app, &state, |c| db::query(c, &sql, &params))
}

#[tauri::command]
fn learning_exec_batch(
    app: tauri::AppHandle,
    state: State<'_, Learning>,
    statements: Vec<db::Statement>,
) -> Result<(), String> {
    with_learning(&app, &state, |c| db::exec_batch(c, &statements))
}

/// The art library (opened on first use; shared by every save).
#[derive(Default)]
struct Art(Mutex<Option<art::Library>>);

/// The art folder under the user data folder (docs/11 §7.1: `<user data>/art/`).
fn art_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(paths::user_data_dir(app)?.join("art"))
}

fn with_art<T>(
    app: &tauri::AppHandle,
    state: &State<'_, Art>,
    f: impl FnOnce(&art::Library) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(art::Library::open(&art_dir(app)?)?);
    }
    f(guard.as_ref().ok_or("no art library")?)
}

/// `%XX` escapes back to text (the file name comes as `encodeURIComponent` in a header).
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Imports a picture (docs/11 §4.1): the file's bytes as the raw body; the headers
/// `x-art-name` (encoded), `x-art-now` (ISO time) and `x-art-shrink` ("0" keeps the size).
#[tauri::command]
fn art_import(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    request: tauri::ipc::Request<'_>,
) -> Result<art::Asset, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture must be sent as raw bytes".into());
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok());
    let name = header("x-art-name").map(percent_decode);
    let now = header("x-art-now").unwrap_or("").to_string();
    let shrink = header("x-art-shrink") != Some("0");
    with_art(&app, &state, |lib| {
        lib.import(bytes, name.as_deref(), shrink, &now)
    })
}

#[tauri::command]
fn art_get(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    hash: String,
) -> Result<Option<art::Asset>, String> {
    with_art(&app, &state, |lib| lib.get(&hash))
}

#[tauri::command]
fn art_list(app: tauri::AppHandle, state: State<'_, Art>) -> Result<Vec<art::Asset>, String> {
    with_art(&app, &state, |lib| lib.list())
}

#[tauri::command]
fn art_templates(
    app: tauri::AppHandle,
    state: State<'_, Art>,
) -> Result<Vec<art::Template>, String> {
    with_art(&app, &state, |lib| lib.templates())
}

#[tauri::command]
fn art_template_save(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    template: art::Template,
) -> Result<i64, String> {
    with_art(&app, &state, |lib| lib.save_template(&template))
}

#[tauri::command]
fn art_template_delete(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    id: i64,
) -> Result<(), String> {
    with_art(&app, &state, |lib| lib.delete_template(id))
}

/// A unique character's pictures (T9-08, docs/11 §4.6).
#[tauri::command]
fn art_presets(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    key: String,
) -> Result<Vec<art::CharacterPreset>, String> {
    with_art(&app, &state, |lib| lib.presets(&key))
}

#[tauri::command]
fn art_preset_set(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    key: String,
    preset: art::CharacterPreset,
) -> Result<(), String> {
    with_art(&app, &state, |lib| lib.set_preset(&key, &preset))
}

#[tauri::command]
fn art_preset_delete(
    app: tauri::AppHandle,
    state: State<'_, Art>,
    key: String,
    slot: String,
    variant: String,
) -> Result<(), String> {
    with_art(&app, &state, |lib| lib.delete_preset(&key, &slot, &variant))
}

/// Makes the shrunk crops now (docs/11 §7.2: the final files are made in Rust when saved).
#[tauri::command]
async fn art_prepare(
    app: tauri::AppHandle,
    hash: String,
    variants: Vec<String>,
) -> Result<(), String> {
    let dir = art_dir(&app)?;
    for v in variants {
        art::serve(&dir, &hash, &v)?;
    }
    Ok(())
}

/// Stores a collab picture (docs/11 §11, T12-09): the file's bytes as the raw body.
#[tauri::command]
fn collab_import(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<collab::CollabArt, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture must be sent as raw bytes".into());
    };
    collab::import(&art_dir(&app)?, bytes)
}

/// Stores a scene photo (ADR-018, docs/11 §12, T13-03): the file's bytes as the raw body; the
/// headers `x-scene-key`, `x-scene-venue`, `x-scene-number` (optional) and `x-scene-now`.
#[tauri::command]
fn scene_import(app: tauri::AppHandle, state: State<'_, Art>, request: tauri::ipc::Request<'_>) -> Result<scenes::ScenePhoto, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture must be sent as raw bytes".into());
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let key = header("x-scene-key").unwrap_or_default();
    let venue = header("x-scene-venue").unwrap_or_default();
    let number = header("x-scene-number").and_then(|n| n.parse::<u32>().ok());
    let now = header("x-scene-now").unwrap_or_default();
    with_art(&app, &state, |lib| scenes::import(lib, bytes, &key, &venue, number, &now))
}

/// Stores a study photo (ADR-023, docs/11 §13, T17-01): the file's bytes as the raw body; the
/// headers `x-study-key`, `x-study-tier`, `x-study-number` (optional) and `x-study-now`.
#[tauri::command]
fn study_import(app: tauri::AppHandle, state: State<'_, Art>, request: tauri::ipc::Request<'_>) -> Result<study::StudyPhoto, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture must be sent as raw bytes".into());
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let key = header("x-study-key").unwrap_or_default();
    let tier = header("x-study-tier").and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
    let number = header("x-study-number").and_then(|n| n.parse::<u32>().ok());
    let now = header("x-study-now").unwrap_or_default();
    with_art(&app, &state, |lib| study::import(lib, bytes, &key, tier, number, &now))
}

/// Every study photo (T17-01).
#[tauri::command]
fn study_list(app: tauri::AppHandle, state: State<'_, Art>) -> Result<Vec<study::StudyPhoto>, String> {
    with_art(&app, &state, study::list)
}

/// Marks a study photo seen (with `reset`, the tier's others are unseen first).
#[tauri::command]
fn study_seen(app: tauri::AppHandle, state: State<'_, Art>, key: String, tier: u32, hash: String, reset: bool) -> Result<(), String> {
    with_art(&app, &state, |lib| study::mark_seen(lib, &key, tier, &hash, reset))
}

/// Takes a study photo off the ledger.
#[tauri::command]
fn study_remove(app: tauri::AppHandle, state: State<'_, Art>, key: String, tier: u32, number: u32) -> Result<(), String> {
    with_art(&app, &state, |lib| study::remove(lib, &key, tier, number))
}

/// Every scene photo (T13-03).
#[tauri::command]
fn scene_list(app: tauri::AppHandle, state: State<'_, Art>) -> Result<Vec<scenes::ScenePhoto>, String> {
    with_art(&app, &state, scenes::list)
}

/// Marks a scene photo seen (with `reset`, the pair's others are unseen first).
#[tauri::command]
fn scene_seen(app: tauri::AppHandle, state: State<'_, Art>, key: String, venue: String, hash: String, reset: bool) -> Result<(), String> {
    with_art(&app, &state, |lib| scenes::mark_seen(lib, &key, &venue, &hash, reset))
}

/// Writes a character's reference pictures for a scene photo to `scene_refs/<key>/` (T13-04); the folder's path.
#[tauri::command]
fn scene_export_refs(app: tauri::AppHandle, key: String, files: Vec<CollabRef>) -> Result<String, String> {
    if key.is_empty() || !key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
        return Err(format!("not a character key: {key}"));
    }
    let files: Vec<(String, String)> = files.into_iter().map(|f| (f.name, f.hash)).collect();
    let dir = paths::user_data_dir(&app)?.join("scene_refs").join(&key);
    let dir = collab::export_refs_to(&art_dir(&app)?, &dir, &files)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Takes a scene photo off the ledger.
#[tauri::command]
fn scene_remove(app: tauri::AppHandle, state: State<'_, Art>, key: String, venue: String, number: u32) -> Result<(), String> {
    with_art(&app, &state, |lib| scenes::remove(lib, &key, &venue, number))
}

/// Imports an asset (AS-13, docs/12 §10): the file's bytes as the raw body; the headers
/// `x-asset-kind`, `x-asset-key`, `x-asset-number` (optional), `x-asset-seconds` (optional) and
/// `x-asset-now`. A background is converted (WebP 2560 px and a 480 px thumbnail).
#[tauri::command]
async fn asset_import(app: tauri::AppHandle, state: State<'_, Art>, request: tauri::ipc::Request<'_>) -> Result<user_assets::UserAsset, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the file must be sent as raw bytes".into());
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let kind = header("x-asset-kind").unwrap_or_default();
    let key = header("x-asset-key").unwrap_or_default();
    let number = header("x-asset-number").and_then(|n| n.parse::<u32>().ok());
    let seconds = header("x-asset-seconds").and_then(|n| n.parse::<f64>().ok());
    let now = header("x-asset-now").unwrap_or_default();
    with_art(&app, &state, |lib| user_assets::import(lib, bytes, &kind, &key, number, seconds, &now))
}

/// Stores an effect video's first frame (raw body; header `x-asset-hash`).
#[tauri::command]
fn asset_poster(app: tauri::AppHandle, state: State<'_, Art>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the picture must be sent as raw bytes".into());
    };
    let hash = request.headers().get("x-asset-hash").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    with_art(&app, &state, |lib| user_assets::set_poster(lib, &hash, bytes))
}

/// Every imported asset (AS-13).
#[tauri::command]
fn asset_list(app: tauri::AppHandle, state: State<'_, Art>) -> Result<Vec<user_assets::UserAsset>, String> {
    with_art(&app, &state, user_assets::list)
}

/// Takes one imported asset off.
#[tauri::command]
fn asset_remove(app: tauri::AppHandle, state: State<'_, Art>, kind: String, key: String, number: u32) -> Result<(), String> {
    with_art(&app, &state, |lib| user_assets::remove(lib, &kind, &key, number))
}

/// Back to the app's standard for a key (every imported asset under it taken off).
#[tauri::command]
fn asset_clear(app: tauri::AppHandle, state: State<'_, Art>, kind: String, key: String) -> Result<(), String> {
    with_art(&app, &state, |lib| user_assets::clear(lib, &kind, &key))
}

/// One reference picture to write out: its file name (no extension) and the library hash.
#[derive(serde::Deserialize)]
struct CollabRef {
    name: String,
    hash: String,
}

/// Writes a request's reference pictures to `collab_refs/<request>/` (T12-09); the folder's path.
#[tauri::command]
fn collab_export_refs(app: tauri::AppHandle, request: u32, files: Vec<CollabRef>) -> Result<String, String> {
    let files: Vec<(String, String)> = files.into_iter().map(|f| (f.name, f.hash)).collect();
    let dir = collab::export_refs(&art_dir(&app)?, &paths::user_data_dir(&app)?, request, &files)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// `etoile-art://<hash>/<variant>` (docs/11 §7.2), answered off the main thread.
fn art_response(
    dir: Result<std::path::PathBuf, String>,
    path: &str,
) -> tauri::http::Response<Vec<u8>> {
    let result = dir.and_then(|dir| {
        let (hash, variant) = art::parse_path(path).ok_or("bad picture path")?;
        // Collab pictures (T12-09) live under art/collab/, served whole.
        if variant == "collab" {
            return collab::serve(&dir, hash);
        }
        // Scene photos (T13-03) live under art/scenes/, served whole.
        if variant == "scenes" {
            return collab::serve_in(&dir, "scenes", hash);
        }
        // Study photos (T17-01) live under art/study/, served whole.
        if variant == "study" {
            return collab::serve_in(&dir, "study", hash);
        }
        // Imported assets (AS-13) live under art/assets/.
        if variant.starts_with("asset") {
            return user_assets::serve(&dir, hash, variant);
        }
        art::serve(&dir, hash, variant)
    });
    let builder = tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
    match result {
        Ok((bytes, mime)) => builder
            .status(200)
            .header("Content-Type", mime)
            .header("Cache-Control", "max-age=31536000, immutable")
            .body(bytes),
        Err(e) => builder
            .status(404)
            .header("Content-Type", "text/plain")
            .body(e.into_bytes()),
    }
    .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

/// The saves folder under the user data folder.
fn saves_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = paths::user_data_dir(app)?.join("saves");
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
    let slot = if slot == "auto" {
        saves::next_auto_slot(&dir)
    } else {
        slot
    };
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

/// The transfer folder (T8-02): `<user data>/transfer/`.
fn transfer_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = paths::user_data_dir(app)?.join(transfer::DIR);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferInfo {
    /// The folder's full path (shown so the user can find it in Finder, Explorer or Files).
    dir: String,
    files: Vec<transfer::FileInfo>,
}

#[tauri::command]
fn transfer_info(app: tauri::AppHandle) -> Result<TransferInfo, String> {
    let dir = transfer_dir(&app)?;
    // Files put straight into the data folder (Finder's Files tab on the iPhone) join the list.
    transfer::collect_dropped(&paths::user_data_dir(&app)?, &dir);
    Ok(TransferInfo {
        files: transfer::list(&dir),
        dir: dir.to_string_lossy().into_owned(),
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Exported {
    file: transfer::FileInfo,
    /// Pictures in the ledger whose file was missing (left out of the zip).
    missing: u32,
}

/// Writes `art` (every picture, as a zip), `save` (a slot) or `learning` into the folder.
#[tauri::command]
async fn transfer_export(
    app: tauri::AppHandle,
    art: State<'_, Art>,
    kind: String,
    slot: Option<String>,
    stamp: String,
    now: String,
) -> Result<Exported, String> {
    let out = transfer_dir(&app)?;
    match kind.as_str() {
        "art" => with_art(&app, &art, |lib| {
            transfer::export_art(lib, &out, &stamp, &now)
        })
        .map(|(file, missing)| Exported { file, missing }),
        "save" => transfer::export_save(
            &saves_dir(&app)?,
            slot.as_deref().ok_or("no slot")?,
            &out,
            &stamp,
        )
        .map(|file| Exported { file, missing: 0 }),
        "learning" => transfer::export_learning(&learning_path(&app)?, &out, &stamp)
            .map(|file| Exported { file, missing: 0 }),
        _ => Err(format!("cannot export {kind}")),
    }
}

/// A file the user picked in the app (raw bytes, its name in `x-name`, encoded), copied into the
/// folder so the import reads it from disk.
#[tauri::command]
fn transfer_receive(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<transfer::FileInfo, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("the file must be sent as raw bytes".into());
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_default();
    transfer::receive(&transfer_dir(&app)?, &name, bytes)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Imported {
    /// The pictures' report (for `art`).
    art: Option<transfer::ArtImportReport>,
}

/// Reads a file of the folder: `art` into the library, `save` into a manual slot, `learning`
/// over learning.db (closed first; the old one kept as `learning.db.bak`).
#[tauri::command]
async fn transfer_import(
    app: tauri::AppHandle,
    art: State<'_, Art>,
    learning: State<'_, Learning>,
    kind: String,
    name: String,
    slot: Option<String>,
    now: String,
) -> Result<Imported, String> {
    transfer::check_name(&name)?;
    let src = transfer_dir(&app)?.join(&name);
    if !src.is_file() {
        return Err(format!("{name} is not in the transfer folder"));
    }
    match kind.as_str() {
        "art" => with_art(&app, &art, |lib| transfer::import_art(lib, &src, &now))
            .map(|r| Imported { art: Some(r) }),
        "save" => transfer::import_save(&src, &saves_dir(&app)?, slot.as_deref().ok_or("no slot")?)
            .map(|()| Imported { art: None }),
        "learning" => {
            let mut guard = learning.0.lock().map_err(|e| e.to_string())?;
            *guard = None;
            transfer::import_learning(&src, &learning_path(&app)?).map(|()| Imported { art: None })
        }
        _ => Err(format!("cannot import {kind}")),
    }
}

/// A file's bytes, for the share sheet (up to 100 MB).
#[tauri::command]
fn transfer_read(app: tauri::AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    transfer::read(&transfer_dir(&app)?, &name).map(tauri::ipc::Response::new)
}

/// Removes a file from the folder.
#[tauri::command]
fn transfer_delete(app: tauri::AppHandle, name: String) -> Result<(), String> {
    transfer::check_name(&name)?;
    let path = transfer_dir(&app)?.join(&name);
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // The phone's haptics (T17-05, docs/06 §4.15): iOS and Android only; no network.
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_haptics::init());
    builder
        .manage(Db::default())
        .manage(Art::default())
        .manage(Learning::default())
        .register_asynchronous_uri_scheme_protocol("etoile-art", |ctx, request, responder| {
            let dir = art_dir(ctx.app_handle());
            let path = percent_decode(request.uri().path());
            std::thread::spawn(move || responder.respond(art_response(dir, &path)));
        })
        .invoke_handler(tauri::generate_handler![
            art_import,
            art_get,
            art_list,
            art_prepare,
            art_templates,
            art_template_save,
            art_template_delete,
            art_presets,
            art_preset_set,
            art_preset_delete,
            game_open,
            db_query,
            db_exec_batch,
            learning_query,
            learning_exec_batch,
            save_write,
            save_load,
            save_list,
            save_delete,
            transfer_info,
            transfer_export,
            transfer_receive,
            transfer_import,
            transfer_read,
            transfer_delete,
            collab_import,
            collab_export_refs,
            scene_import,
            scene_list,
            scene_seen,
            scene_remove,
            scene_export_refs,
            study_import,
            study_list,
            study_seen,
            study_remove,
            asset_import,
            asset_poster,
            asset_list,
            asset_remove,
            asset_clear
        ])
        .run(tauri::generate_context!())
        .expect("error while running the PROJECT ÉTOILE app");
}
