//! Collab art (ADR-016, docs/11 §11, T12-09): the pictures the user made outside the game from a
//! request, kept as user data under `<user data>/art/collab/<SHA-256>.<ext>` (not in art.db's
//! ledger: they are no player's slot), and the two reference pictures written out to
//! `<user data>/collab_refs/<request id>/` (on iPhone the Files app shows it under ÉTOILE).

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use image::ImageFormat;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::art::{check_hash, check_pixels, ext_of, find_original, MAX_BYTES, MAX_SIDE, MIN_SHORT_SIDE};

/// A stored collab picture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabArt {
    pub hash: String,
    pub format: String,
    pub width: u32,
    pub height: u32,
}

/// Checks and stores a collab picture as given (the same file twice is stored once).
pub fn import(art_dir: &Path, bytes: &[u8]) -> Result<CollabArt, String> {
    store_in(art_dir, "collab", bytes)
}

/// Checks and stores a picture whole under `art/<sub>/<SHA-256>.<ext>` (collab pictures, and the
/// scene photos of ADR-018 under `scenes`).
pub fn store_in(art_dir: &Path, sub: &str, bytes: &[u8]) -> Result<CollabArt, String> {
    if bytes.len() > MAX_BYTES {
        return Err(format!("the file is larger than {} MB", MAX_BYTES / 1024 / 1024));
    }
    let format = image::guess_format(bytes).map_err(|_| "not a PNG, JPEG or WebP file")?;
    let ext = ext_of(format).ok_or("not a PNG, JPEG or WebP file")?;
    let (w, h) = image::ImageReader::with_format(Cursor::new(bytes), format)
        .into_dimensions()
        .map_err(|e| e.to_string())?;
    if w.max(h) > MAX_SIDE {
        return Err(format!("the picture is larger than {MAX_SIDE} px"));
    }
    if w.min(h) < MIN_SHORT_SIDE {
        return Err(format!("the picture's short side is under {MIN_SHORT_SIDE} px"));
    }
    check_pixels(w, h)?;
    let hash = format!("{:x}", Sha256::digest(bytes));
    let dir = art_dir.join(sub);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{hash}.{ext}"));
    if !path.exists() {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    }
    Ok(CollabArt { hash, format: ext.to_string(), width: w, height: h })
}

/// Every stored collab picture: its file name (`<hash>.<ext>`) and path, by name (T12-10, the
/// pictures' zip carries them).
pub fn list(art_dir: &Path) -> Vec<(String, PathBuf)> {
    list_in(art_dir, "collab")
}

/// Every picture stored under `art/<sub>/`, by name.
pub fn list_in(art_dir: &Path, sub: &str) -> Vec<(String, PathBuf)> {
    let Ok(rd) = fs::read_dir(art_dir.join(sub)) else { return Vec::new() };
    let mut out: Vec<(String, PathBuf)> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let (hash, ext) = name.split_once('.')?;
            (check_hash(hash).is_ok() && ["png", "jpeg", "webp"].contains(&ext)).then(|| (name, e.path()))
        })
        .collect();
    out.sort();
    out
}

/// The stored collab picture of a hash and its format.
pub fn find(art_dir: &Path, hash: &str) -> Option<(PathBuf, ImageFormat)> {
    find_in(art_dir, "collab", hash)
}

/// The picture of a hash stored under `art/<sub>/` and its format.
pub fn find_in(art_dir: &Path, sub: &str, hash: &str) -> Option<(PathBuf, ImageFormat)> {
    [("png", ImageFormat::Png), ("jpeg", ImageFormat::Jpeg), ("webp", ImageFormat::WebP)]
        .into_iter()
        .map(|(ext, f)| (art_dir.join(sub).join(format!("{hash}.{ext}")), f))
        .find(|(p, _)| p.exists())
}

/// The bytes and media type of a collab picture (`etoile-art://<hash>/collab`).
pub fn serve(art_dir: &Path, hash: &str) -> Result<(Vec<u8>, &'static str), String> {
    serve_in(art_dir, "collab", hash)
}

/// The bytes and media type of a picture stored under `art/<sub>/`.
pub fn serve_in(art_dir: &Path, sub: &str, hash: &str) -> Result<(Vec<u8>, &'static str), String> {
    check_hash(hash)?;
    let (path, f) = find_in(art_dir, sub, hash).ok_or("picture not found")?;
    let mime = match f {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        _ => "image/webp",
    };
    Ok((fs::read(&path).map_err(|e| e.to_string())?, mime))
}

/// A reference picture's file name (without the extension): letters, digits, `_` and `-`.
fn check_name(name: &str) -> Result<(), String> {
    if !name.is_empty() && name.len() <= 60 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        Ok(())
    } else {
        Err(format!("not a reference name: {name}"))
    }
}

/// Writes the reference pictures (library originals by hash) to `collab_refs/<request>/<name>.<ext>`;
/// the folder is emptied first. Returns the folder.
pub fn export_refs(art_dir: &Path, user_dir: &Path, request: u32, files: &[(String, String)]) -> Result<PathBuf, String> {
    export_refs_to(art_dir, &user_dir.join("collab_refs").join(request.to_string()), files)
}

/// Writes reference pictures (a library original, or a scene photo, by hash) to `<dir>/<name>.<ext>`;
/// the folder is emptied first (T12-09; T13-04 `scene_refs/<character>/`).
pub fn export_refs_to(art_dir: &Path, dir: &Path, files: &[(String, String)]) -> Result<PathBuf, String> {
    let _ = fs::remove_dir_all(dir);
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    for (name, hash) in files {
        check_name(name)?;
        check_hash(hash)?;
        let (src, f) = find_original(art_dir, hash).or_else(|| find_in(art_dir, "scenes", hash)).ok_or("picture not found")?;
        let ext = ext_of(f).unwrap_or("png");
        fs::copy(&src, dir.join(format!("{name}.{ext}"))).map_err(|e| e.to_string())?;
    }
    Ok(dir.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("etoile-collab-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn png(w: u32, h: u32) -> Vec<u8> {
        let img = ImageBuffer::from_pixel(w, h, Rgb([200u8, 40, 90]));
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn a_collab_picture_is_stored_once_under_art_collab_and_served() {
        let dir = temp_dir("import");
        let bytes = png(512, 768);
        let a = import(&dir, &bytes).unwrap();
        assert_eq!((a.format.as_str(), a.width, a.height), ("png", 512, 768));
        assert!(dir.join("collab").join(format!("{}.png", a.hash)).exists());
        assert_eq!(import(&dir, &bytes).unwrap(), a);
        let (served, mime) = serve(&dir, &a.hash).unwrap();
        assert_eq!((served, mime), (bytes, "image/png"));
        assert!(import(&dir, b"not a picture").is_err());
        assert!(import(&dir, &png(100, 100)).is_err());
        assert!(serve(&dir, "../x").is_err());
    }

    #[test]
    fn references_are_written_to_the_request_folder() {
        let dir = temp_dir("refs");
        let art = dir.join("art");
        let lib = crate::art::Library::open(&art).unwrap();
        let a = lib.import(&png(400, 600), Some("a.png"), true, "2027-01-01T00:00:00Z").unwrap();
        let b = lib.import(&png(600, 400), Some("b.png"), true, "2027-01-01T00:00:00Z").unwrap();
        let out = export_refs(&art, &dir, 7, &[("1_A_sophie".into(), a.hash.clone()), ("2_B_eva".into(), b.hash.clone())]).unwrap();
        assert_eq!(out, dir.join("collab_refs").join("7"));
        assert!(out.join("1_A_sophie.png").exists());
        assert!(out.join("2_B_eva.png").exists());
        assert!(export_refs(&art, &dir, 7, &[("../x".into(), a.hash)]).is_err());
    }
}
