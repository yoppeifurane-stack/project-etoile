//! The art library (docs/11 §7; T3-12): imported pictures, shared by every save, outside the
//! repository under `<user data>/art/`.
//!
//! - `originals/<SHA-256>.<ext>`: the picture as imported (shrunk to a long side of 2048 px by
//!   default). The same file imported twice is stored once.
//! - `derived/<SHA-256>/<crop hash>_<width>.webp`: crops at a display width, made when first
//!   asked for and kept.
//! - `art.db`: the ledger (`art_assets`), the unique characters' presets and the prompt templates.
//!
//! The screens never see a path: they ask for `etoile-art://<hash>/<variant>` (`orig`, or a crop
//! `c<x>_<y>_<w>_<h>_w<width>` in 1/10000 of the picture, as `cropVariant` in core writes it).
//! No game logic here (CLAUDE.md: Rust is a thin layer).

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// docs/11 §4.1 ②.
pub const MAX_BYTES: usize = 30 * 1024 * 1024;
pub const MAX_SIDE: u32 = 8192;
pub const MIN_SHORT_SIDE: u32 = 256;
/// docs/11 §7.1: originals are shrunk to this long side when imported (default on).
pub const STORE_LONG_SIDE: u32 = 2048;
/// The widest crop the protocol makes (CARD, docs/11 §3).
pub const MAX_DERIVED_WIDTH: u32 = 2048;
/// The most pixels a phone decodes (T8-03, ADR-012): 36 MP is about 144 MB once decoded, which an
/// iPhone's memory limit allows next to the WebView; 8192 × 8192 (268 MB) may not. The desktop
/// takes anything up to `MAX_SIDE` on both sides.
pub const MOBILE_MAX_PIXELS: u64 = 36_000_000;

/// The most pixels a picture may have on a system (`std::env::consts::OS`).
pub fn max_pixels_for(os: &str) -> u64 {
    if os == "ios" || os == "android" {
        MOBILE_MAX_PIXELS
    } else {
        u64::from(MAX_SIDE) * u64::from(MAX_SIDE)
    }
}

/// Refuses a picture this device should not decode.
pub fn check_pixels(w: u32, h: u32) -> Result<(), String> {
    let max = max_pixels_for(std::env::consts::OS);
    if u64::from(w) * u64::from(h) > max {
        Err(format!(
            "the picture has more than {} million pixels, too many for this device",
            max / 1_000_000
        ))
    } else {
        Ok(())
    }
}
const UNIT: u64 = 10_000;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS art_assets (
  asset_hash    TEXT PRIMARY KEY,
  original_name TEXT,
  format        TEXT NOT NULL,
  width         INTEGER NOT NULL,
  height        INTEGER NOT NULL,
  has_alpha     INTEGER NOT NULL,
  bytes         INTEGER NOT NULL,
  imported_at   TEXT NOT NULL,
  note          TEXT
);
CREATE TABLE IF NOT EXISTS character_art_presets (
  content_key TEXT NOT NULL,
  slot        TEXT NOT NULL,
  variant     TEXT NOT NULL DEFAULT '',
  asset_hash  TEXT NOT NULL REFERENCES art_assets(asset_hash),
  crop_json   TEXT,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (content_key, slot, variant)
);
CREATE TABLE IF NOT EXISTS prompt_templates (
  template_id INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  slot        TEXT,
  lang        TEXT NOT NULL,
  body        TEXT NOT NULL,
  is_default  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS scene_photos (
  content_key TEXT NOT NULL,
  venue       TEXT NOT NULL,
  number      INTEGER NOT NULL,
  asset_hash  TEXT NOT NULL,
  ext         TEXT NOT NULL,
  seen        INTEGER NOT NULL DEFAULT 0,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (content_key, venue, number),
  UNIQUE (content_key, venue, asset_hash)
);
CREATE TABLE IF NOT EXISTS study_photos (
  content_key TEXT NOT NULL,
  tier        INTEGER NOT NULL,
  number      INTEGER NOT NULL,
  asset_hash  TEXT NOT NULL,
  ext         TEXT NOT NULL,
  seen        INTEGER NOT NULL DEFAULT 0,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (content_key, tier, number),
  UNIQUE (content_key, tier, asset_hash)
);
CREATE TABLE IF NOT EXISTS user_assets (
  kind        TEXT NOT NULL,
  key         TEXT NOT NULL,
  number      INTEGER NOT NULL,
  asset_hash  TEXT NOT NULL,
  ext         TEXT NOT NULL,
  width       INTEGER,
  height      INTEGER,
  orientation TEXT,
  bytes       INTEGER NOT NULL,
  seconds     REAL,
  poster      INTEGER NOT NULL DEFAULT 0,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (kind, key, number),
  UNIQUE (kind, key, asset_hash)
);
PRAGMA user_version = 4;
";

/// A picture in the library, as the TypeScript `ArtAsset`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub hash: String,
    pub original_name: Option<String>,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub has_alpha: bool,
    pub bytes: u64,
    pub imported_at: String,
}

/// A user prompt template (docs/11 §5.2; art.db `prompt_templates`), as the TypeScript
/// `PromptTemplate`. The built-in templates live in core and are not stored.
#[derive(Debug, Clone, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    /// 0 (or less) = a new template.
    pub id: i64,
    pub name: String,
    pub slot: Option<String>,
    pub lang: String,
    pub body: String,
    #[serde(default)]
    pub is_default: bool,
}

/// The library folder and its ledger.
pub struct Library {
    pub dir: PathBuf,
    pub(crate) conn: Connection,
}

pub(crate) fn ext_of(format: ImageFormat) -> Option<&'static str> {
    match format {
        ImageFormat::Png => Some("png"),
        ImageFormat::Jpeg => Some("jpeg"),
        ImageFormat::WebP => Some("webp"),
        _ => None,
    }
}

/// A 64-digit lowercase SHA-256 (the only names the library accepts from outside).
pub fn check_hash(hash: &str) -> Result<(), String> {
    if hash.len() == 64
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        Ok(())
    } else {
        Err(format!("not a picture hash: {hash}"))
    }
}

/// Whether any pixel is not fully opaque (an alpha channel alone does not make it transparent).
fn transparent(img: &DynamicImage) -> bool {
    img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p.0[3] < 255)
}

fn encode(img: &DynamicImage, format: ImageFormat) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    match format {
        ImageFormat::Jpeg => {
            let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 92);
            img.to_rgb8()
                .write_with_encoder(enc)
                .map_err(|e| e.to_string())?;
        }
        ImageFormat::WebP => {
            // The image crate writes lossless WebP.
            img.to_rgba8()
                .write_to(&mut out, ImageFormat::WebP)
                .map_err(|e| e.to_string())?;
        }
        f => img.write_to(&mut out, f).map_err(|e| e.to_string())?,
    }
    Ok(out.into_inner())
}

impl Library {
    /// Opens (and creates) the library under `dir`.
    pub fn open(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir.join("originals")).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join("derived")).map_err(|e| e.to_string())?;
        let conn = Connection::open(dir.join("art.db")).map_err(|e| e.to_string())?;
        conn.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
        Ok(Self {
            dir: dir.to_path_buf(),
            conn,
        })
    }

    fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Asset> {
        Ok(Asset {
            hash: r.get(0)?,
            original_name: r.get(1)?,
            format: r.get(2)?,
            width: r.get(3)?,
            height: r.get(4)?,
            has_alpha: r.get::<_, i64>(5)? == 1,
            bytes: r.get::<_, i64>(6)? as u64,
            imported_at: r.get(7)?,
        })
    }

    const COLUMNS: &'static str =
        "asset_hash, original_name, format, width, height, has_alpha, bytes, imported_at";

    pub fn get(&self, hash: &str) -> Result<Option<Asset>, String> {
        check_hash(hash)?;
        self.conn
            .query_row(
                &format!(
                    "SELECT {} FROM art_assets WHERE asset_hash = ?1",
                    Self::COLUMNS
                ),
                [hash],
                Self::row,
            )
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn list(&self) -> Result<Vec<Asset>, String> {
        let mut st = self
            .conn
            .prepare(&format!(
                "SELECT {} FROM art_assets ORDER BY imported_at DESC, asset_hash",
                Self::COLUMNS
            ))
            .map_err(|e| e.to_string())?;
        let rows = st.query_map([], Self::row).map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
    }

    /// Checks and stores a picture (docs/11 §4.1 ②, §7.1). The hash is of the file as given, so
    /// importing it again finds the stored one.
    pub fn import(
        &self,
        bytes: &[u8],
        name: Option<&str>,
        shrink: bool,
        now: &str,
    ) -> Result<Asset, String> {
        if bytes.len() > MAX_BYTES {
            return Err(format!(
                "the file is larger than {} MB",
                MAX_BYTES / 1024 / 1024
            ));
        }
        let hash = format!("{:x}", Sha256::digest(bytes));
        if let Some(a) = self.get(&hash)? {
            if self.original_path(&a.hash, &a.format).exists() {
                return Ok(a);
            }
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
            return Err(format!(
                "the picture's short side is under {MIN_SHORT_SIDE} px"
            ));
        }
        check_pixels(w, h)?;
        let img = image::load_from_memory_with_format(bytes, format).map_err(|e| e.to_string())?;
        let has_alpha = transparent(&img);
        let (stored, img) = if shrink && w.max(h) > STORE_LONG_SIDE {
            let small = img.resize(STORE_LONG_SIDE, STORE_LONG_SIDE, FilterType::Lanczos3);
            (encode(&small, format)?, small)
        } else {
            (bytes.to_vec(), img)
        };
        let path = self.original_path(&hash, ext);
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, &stored).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        let asset = Asset {
            hash,
            original_name: name.map(str::to_string),
            format: ext.to_string(),
            width: img.width(),
            height: img.height(),
            has_alpha,
            bytes: stored.len() as u64,
            imported_at: now.to_string(),
        };
        self.conn
            .execute(
                "INSERT OR REPLACE INTO art_assets
                   (asset_hash, original_name, format, width, height, has_alpha, bytes, imported_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    asset.hash,
                    asset.original_name,
                    asset.format,
                    asset.width,
                    asset.height,
                    i64::from(asset.has_alpha),
                    asset.bytes as i64,
                    asset.imported_at
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(asset)
    }

    pub fn templates(&self) -> Result<Vec<Template>, String> {
        let mut st = self
            .conn
            .prepare(
                "SELECT template_id, name, slot, lang, body, is_default FROM prompt_templates
                  ORDER BY template_id",
            )
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map([], |r| {
                Ok(Template {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    slot: r.get(2)?,
                    lang: r.get(3)?,
                    body: r.get(4)?,
                    is_default: r.get::<_, i64>(5)? == 1,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
    }

    /// Adds (id ≤ 0) or replaces a template; returns its id.
    pub fn save_template(&self, t: &Template) -> Result<i64, String> {
        if !matches!(t.lang.as_str(), "ja" | "en") {
            return Err(format!("not a prompt language: {}", t.lang));
        }
        if let Some(slot) = &t.slot {
            if !matches!(slot.as_str(), "MAIN" | "ICON" | "CARD" | "STAND") {
                return Err(format!("not a picture slot: {slot}"));
            }
        }
        if t.name.trim().is_empty() || t.body.len() > 10_000 {
            return Err("a template needs a name and a body of at most 10000 bytes".into());
        }
        if t.id > 0 {
            let n = self
                .conn
                .execute(
                    "UPDATE prompt_templates SET name = ?2, slot = ?3, lang = ?4, body = ?5
                      WHERE template_id = ?1",
                    params![t.id, t.name, t.slot, t.lang, t.body],
                )
                .map_err(|e| e.to_string())?;
            if n == 0 {
                return Err(format!("no template {}", t.id));
            }
            return Ok(t.id);
        }
        self.conn
            .execute(
                "INSERT INTO prompt_templates (name, slot, lang, body, is_default)
                 VALUES (?1, ?2, ?3, ?4, 0)",
                params![t.name, t.slot, t.lang, t.body],
            )
            .map_err(|e| e.to_string())?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn delete_template(&self, id: i64) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM prompt_templates WHERE template_id = ?1", [id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// A unique character's pictures (`character_art_presets`, T9-08): shared by every save and
    /// carried in the pictures' zip.
    pub fn presets(&self, content_key: &str) -> Result<Vec<CharacterPreset>, String> {
        let mut st = self
            .conn
            .prepare(
                "SELECT slot, variant, asset_hash, crop_json, updated_at FROM character_art_presets
                  WHERE content_key = ?1 ORDER BY slot, variant",
            )
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map([content_key], |r| {
                Ok(CharacterPreset {
                    slot: r.get(0)?,
                    variant: r.get(1)?,
                    hash: r.get(2)?,
                    crop_json: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
    }

    /// Sets (or replaces) one picture of a unique character; the picture must be in the library.
    pub fn set_preset(&self, content_key: &str, p: &CharacterPreset) -> Result<(), String> {
        check_preset_key(content_key, &p.slot, &p.variant)?;
        check_hash(&p.hash)?;
        if self.get(&p.hash)?.is_none() {
            return Err(format!("no picture {}", p.hash));
        }
        if p.crop_json.as_ref().is_some_and(|c| c.len() > 1_000) {
            return Err("the crop is too long".into());
        }
        self.conn
            .execute(
                "INSERT INTO character_art_presets
                   (content_key, slot, variant, asset_hash, crop_json, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (content_key, slot, variant) DO UPDATE SET
                   asset_hash = excluded.asset_hash, crop_json = excluded.crop_json,
                   updated_at = excluded.updated_at",
                params![
                    content_key,
                    p.slot,
                    p.variant,
                    p.hash,
                    p.crop_json,
                    p.updated_at
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Takes one picture off a unique character (the file stays in the library).
    pub fn delete_preset(
        &self,
        content_key: &str,
        slot: &str,
        variant: &str,
    ) -> Result<(), String> {
        check_preset_key(content_key, slot, variant)?;
        self.conn
            .execute(
                "DELETE FROM character_art_presets
                  WHERE content_key = ?1 AND slot = ?2 AND variant = ?3",
                params![content_key, slot, variant],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(crate) fn original_path(&self, hash: &str, ext: &str) -> PathBuf {
        self.dir.join("originals").join(format!("{hash}.{ext}"))
    }
}

/// One picture of a unique character, as the TypeScript `CharacterPreset`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterPreset {
    pub slot: String,
    pub variant: String,
    pub hash: String,
    pub crop_json: Option<String>,
    pub updated_at: String,
}

/// A content key, a slot and a variant: short words of letters, digits, `_` and `-`.
fn check_preset_key(content_key: &str, slot: &str, variant: &str) -> Result<(), String> {
    let word = |s: &str, empty: bool| {
        (empty || !s.is_empty())
            && s.len() <= 40
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    };
    if !word(content_key, false) {
        return Err(format!("not a character key: {content_key}"));
    }
    if !matches!(slot, "MAIN" | "ICON" | "CARD" | "STAND") {
        return Err(format!("not a picture slot: {slot}"));
    }
    if !word(variant, true) {
        return Err(format!("not a variant: {variant}"));
    }
    Ok(())
}

/// A crop variant: the rectangle in 1/10000 of the picture and the width to make it at.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CropVariant {
    pub x: u64,
    pub y: u64,
    pub w: u64,
    pub h: u64,
    pub width: u32,
}

/// `c<x>_<y>_<w>_<h>_w<width>` (core `cropVariant`); anything else is refused.
pub fn parse_variant(v: &str) -> Option<CropVariant> {
    let rest = v.strip_prefix('c')?;
    let (rect, width) = rest.split_once("_w")?;
    let n: Vec<u64> = rect
        .split('_')
        .map(|s| s.parse().ok())
        .collect::<Option<_>>()?;
    let width: u32 = width.parse().ok()?;
    if n.len() != 4 || n[2] == 0 || n[3] == 0 || n[0] + n[2] > UNIT || n[1] + n[3] > UNIT {
        return None;
    }
    if width == 0 || width > MAX_DERIVED_WIDTH {
        return None;
    }
    Some(CropVariant {
        x: n[0],
        y: n[1],
        w: n[2],
        h: n[3],
        width,
    })
}

/// The stored original of a hash and its format.
pub(crate) fn find_original(dir: &Path, hash: &str) -> Option<(PathBuf, ImageFormat)> {
    [
        ("png", ImageFormat::Png),
        ("jpeg", ImageFormat::Jpeg),
        ("webp", ImageFormat::WebP),
    ]
    .into_iter()
    .map(|(ext, f)| (dir.join("originals").join(format!("{hash}.{ext}")), f))
    .find(|(p, _)| p.exists())
}

fn mime(f: ImageFormat) -> &'static str {
    match f {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        _ => "image/webp",
    }
}

/// The bytes and media type of `<hash>/<variant>` (docs/11 §7.2): the original, or the crop at
/// the width, made once and kept under `derived/`. Errors when the picture is missing (the
/// screen then shows the generated portrait, docs/11 §1).
pub fn serve(dir: &Path, hash: &str, variant: &str) -> Result<(Vec<u8>, &'static str), String> {
    check_hash(hash)?;
    let (orig, format) = find_original(dir, hash).ok_or("picture not found")?;
    if variant == "orig" {
        return Ok((fs::read(&orig).map_err(|e| e.to_string())?, mime(format)));
    }
    let v = parse_variant(variant).ok_or_else(|| format!("not a picture variant: {variant}"))?;
    let rect = format!("{}_{}_{}_{}", v.x, v.y, v.w, v.h);
    let crop_hash = format!("{:x}", Sha256::digest(rect.as_bytes()));
    let cached =
        dir.join("derived")
            .join(hash)
            .join(format!("{}_{}.webp", &crop_hash[..16], v.width));
    if let Ok(bytes) = fs::read(&cached) {
        return Ok((bytes, "image/webp"));
    }
    let (dw, dh) = image::image_dimensions(&orig).map_err(|e| e.to_string())?;
    check_pixels(dw, dh)?;
    let img = image::open(&orig).map_err(|e| e.to_string())?;
    let (iw, ih) = img.dimensions();
    let px = |f: u64, size: u32| ((f * u64::from(size) + UNIT / 2) / UNIT) as u32;
    let (x, y) = (px(v.x, iw).min(iw - 1), px(v.y, ih).min(ih - 1));
    let w = px(v.w, iw).clamp(1, iw - x);
    let h = px(v.h, ih).clamp(1, ih - y);
    let cut = img.crop_imm(x, y, w, h);
    // Never enlarge: a small picture is served at its own size.
    let out_w = v.width.min(w);
    let out_h = ((u64::from(h) * u64::from(out_w) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
    let small = if out_w == w {
        cut
    } else {
        cut.resize_exact(out_w, out_h, FilterType::Lanczos3)
    };
    let bytes = encode(&small, ImageFormat::WebP)?;
    if let Some(parent) = cached.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let tmp = cached.with_extension("tmp");
        fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &cached).map_err(|e| e.to_string())?;
    }
    Ok((bytes, "image/webp"))
}

/// `/<hash>/<variant>` from a protocol request path.
pub fn parse_path(path: &str) -> Option<(&str, &str)> {
    let mut parts = path.trim_start_matches('/').split('/');
    let hash = parts.next()?;
    let variant = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    Some((hash, variant))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb, Rgba};

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("etoile-art-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    /// A made-up picture (CLAUDE.md: test pictures are our own dummies).
    fn picture(w: u32, h: u32, format: ImageFormat, alpha: bool) -> Vec<u8> {
        let img = if alpha {
            DynamicImage::ImageRgba8(ImageBuffer::from_fn(w, h, |x, y| {
                Rgba([
                    (x % 256) as u8,
                    (y % 256) as u8,
                    90,
                    if x < 10 { 0 } else { 255 },
                ])
            }))
        } else {
            DynamicImage::ImageRgb8(ImageBuffer::from_fn(w, h, |x, y| {
                Rgb([(x % 256) as u8, (y % 256) as u8, 90])
            }))
        };
        encode(&img, format).unwrap()
    }

    #[test]
    fn import_checks_stores_once_and_lists() {
        let dir = temp_dir("import");
        let lib = Library::open(&dir).unwrap();
        let png = picture(600, 800, ImageFormat::Png, true);
        let a = lib
            .import(&png, Some("12_main.png"), true, "2026-12-03T00:00:00Z")
            .unwrap();
        assert_eq!(
            (a.format.as_str(), a.width, a.height, a.has_alpha),
            ("png", 600, 800, true)
        );
        assert_eq!(a.hash.len(), 64);
        assert!(dir
            .join("originals")
            .join(format!("{}.png", a.hash))
            .exists());
        let again = lib
            .import(&png, Some("copy.png"), true, "2026-12-04T00:00:00Z")
            .unwrap();
        assert_eq!(again, a);
        let jpg = picture(512, 512, ImageFormat::Jpeg, false);
        let b = lib
            .import(&jpg, None, true, "2026-12-05T00:00:00Z")
            .unwrap();
        assert_eq!((b.format.as_str(), b.has_alpha), ("jpeg", false));
        let webp = picture(400, 300, ImageFormat::WebP, false);
        assert_eq!(lib.import(&webp, None, true, "t").unwrap().format, "webp");
        assert_eq!(lib.list().unwrap().len(), 3);
        assert_eq!(lib.get(&a.hash).unwrap(), Some(a));
        // An opaque picture with an alpha channel is not transparent.
        let opaque = encode(
            &DynamicImage::ImageRgba8(ImageBuffer::from_pixel(300, 300, Rgba([1, 2, 3, 255]))),
            ImageFormat::Png,
        )
        .unwrap();
        assert!(!lib.import(&opaque, None, true, "t").unwrap().has_alpha);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn import_refuses_bad_files_and_shrinks_big_ones() {
        let dir = temp_dir("refuse");
        let lib = Library::open(&dir).unwrap();
        assert!(lib
            .import(b"GIF89a not a picture", None, true, "t")
            .is_err());
        assert!(lib
            .import(&picture(100, 400, ImageFormat::Png, false), None, true, "t")
            .is_err());
        let big = picture(3000, 1500, ImageFormat::Jpeg, false);
        let a = lib.import(&big, None, true, "t").unwrap();
        assert_eq!((a.width, a.height), (2048, 1024));
        let kept = lib.import(
            &picture(2100, 1000, ImageFormat::Png, false),
            None,
            false,
            "t",
        );
        assert_eq!(kept.unwrap().width, 2100);
        assert!(lib.get("../etc").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn templates_are_added_changed_and_deleted() {
        let dir = temp_dir("templates");
        let lib = Library::open(&dir).unwrap();
        let mut t = Template {
            id: 0,
            name: "Mine".into(),
            slot: Some("CARD".into()),
            lang: "en".into(),
            body: "{team_style}\nadult woman".into(),
            is_default: false,
        };
        let id = lib.save_template(&t).unwrap();
        assert!(id > 0);
        t.id = id;
        t.body = "changed".into();
        assert_eq!(lib.save_template(&t).unwrap(), id);
        assert_eq!(lib.templates().unwrap(), vec![t.clone()]);
        assert!(lib
            .save_template(&Template {
                lang: "fr".into(),
                ..t.clone()
            })
            .is_err());
        assert!(lib
            .save_template(&Template {
                slot: Some("X".into()),
                ..t.clone()
            })
            .is_err());
        assert!(lib
            .save_template(&Template {
                id: 999,
                ..t.clone()
            })
            .is_err());
        lib.delete_template(id).unwrap();
        assert!(lib.templates().unwrap().is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_characters_pictures_are_set_replaced_and_taken_off() {
        let dir = temp_dir("presets");
        let lib = Library::open(&dir).unwrap();
        let a = lib
            .import(&picture(600, 800, ImageFormat::Png, false), None, true, "t")
            .unwrap();
        let b = lib
            .import(&picture(500, 800, ImageFormat::Png, false), None, true, "t")
            .unwrap();
        let p = |variant: &str, hash: &str| CharacterPreset {
            slot: "MAIN".into(),
            variant: variant.into(),
            hash: hash.into(),
            crop_json: None,
            updated_at: "2026-12-05".into(),
        };
        lib.set_preset("assistant", &p("", &a.hash)).unwrap();
        lib.set_preset("assistant", &p("SMILE", &a.hash)).unwrap();
        lib.set_preset("assistant", &p("", &b.hash)).unwrap();
        let got = lib.presets("assistant").unwrap();
        assert_eq!(got, vec![p("", &b.hash), p("SMILE", &a.hash)]);
        assert!(lib.presets("other").unwrap().is_empty());
        // Unknown pictures, slots and keys are refused.
        assert!(lib
            .set_preset("assistant", &p("", &"0".repeat(64)))
            .is_err());
        assert!(lib
            .set_preset(
                "assistant",
                &CharacterPreset {
                    slot: "X".into(),
                    ..p("", &a.hash)
                }
            )
            .is_err());
        assert!(lib.set_preset("../x", &p("", &a.hash)).is_err());
        lib.delete_preset("assistant", "MAIN", "SMILE").unwrap();
        assert_eq!(lib.presets("assistant").unwrap(), vec![p("", &b.hash)]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_phone_decodes_at_most_36_million_pixels() {
        assert_eq!(max_pixels_for("ios"), 36_000_000);
        assert_eq!(max_pixels_for("android"), 36_000_000);
        assert_eq!(max_pixels_for("macos"), 8192 * 8192);
        assert_eq!(max_pixels_for("windows"), 8192 * 8192);
        assert!(check_pixels(2048, 2048).is_ok());
    }

    #[test]
    fn a_version_2_library_gains_the_assets_table_and_keeps_its_rows() {
        let dir = temp_dir("migrate");
        fs::create_dir_all(&dir).unwrap();
        {
            // A library as T13 left it (user_version 2, no user_assets).
            let conn = Connection::open(dir.join("art.db")).unwrap();
            conn.execute_batch(
                "CREATE TABLE art_assets (asset_hash TEXT PRIMARY KEY, original_name TEXT, format TEXT NOT NULL,
                   width INTEGER NOT NULL, height INTEGER NOT NULL, has_alpha INTEGER NOT NULL, bytes INTEGER NOT NULL,
                   imported_at TEXT NOT NULL, note TEXT);
                 INSERT INTO art_assets VALUES ('aa', 'x.png', 'png', 300, 400, 0, 10, '2026-01-01', NULL);
                 PRAGMA user_version = 2;",
            )
            .unwrap();
        }
        let lib = Library::open(&dir).unwrap();
        let v: i64 = lib.conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 4);
        let n: i64 = lib.conn.query_row("SELECT COUNT(*) FROM art_assets", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        assert!(crate::user_assets::list(&lib).unwrap().is_empty());
        // T17-01: the study photos' ledger is added too.
        assert!(crate::study::list(&lib).unwrap().is_empty());
    }

    #[test]
    fn variants_are_parsed_strictly() {
        assert_eq!(
            parse_variant("c1000_500_4000_3000_w512"),
            Some(CropVariant {
                x: 1000,
                y: 500,
                w: 4000,
                h: 3000,
                width: 512
            })
        );
        for bad in [
            "orig",
            "c9000_0_2000_100_w64",
            "c0_0_0_100_w64",
            "c0_0_100_100_w0",
            "c0_0_100_100_w9999",
            "c0_0_100_w64",
            "c-1_0_100_100_w64",
            "../../x",
        ] {
            assert_eq!(parse_variant(bad), None, "{bad}");
        }
        assert_eq!(parse_path("/abc/orig"), Some(("abc", "orig")));
        assert_eq!(parse_path("/abc/orig/x"), None);
        assert_eq!(parse_path("/abc"), None);
    }

    #[test]
    fn serve_gives_the_original_and_cached_crops() {
        let dir = temp_dir("serve");
        let lib = Library::open(&dir).unwrap();
        let a = lib
            .import(
                &picture(1000, 1200, ImageFormat::Png, false),
                None,
                true,
                "t",
            )
            .unwrap();
        let (orig, m) = serve(&dir, &a.hash, "orig").unwrap();
        assert_eq!(m, "image/png");
        assert_eq!(
            image::load_from_memory(&orig).unwrap().dimensions(),
            (1000, 1200)
        );
        // ICON: a square of 400 × 400 px at (300, 120), made 128 wide.
        let (icon, m) = serve(&dir, &a.hash, "c3000_1000_4000_3333_w128").unwrap();
        assert_eq!(m, "image/webp");
        let img = image::load_from_memory_with_format(&icon, ImageFormat::WebP).unwrap();
        assert_eq!(img.dimensions(), (128, 128));
        // The crop is cached and served again as is.
        let cached = fs::read_dir(dir.join("derived").join(&a.hash))
            .unwrap()
            .count();
        assert_eq!(cached, 1);
        assert_eq!(
            serve(&dir, &a.hash, "c3000_1000_4000_3333_w128").unwrap().0,
            icon
        );
        // Never enlarged.
        let (small, _) = serve(&dir, &a.hash, "c0_0_1000_1000_w1200").unwrap();
        assert_eq!(
            image::load_from_memory(&small).unwrap().dimensions(),
            (100, 120)
        );
        assert!(serve(&dir, &"0".repeat(64), "orig").is_err());
        assert!(serve(&dir, &a.hash, "c0_0_1_1_w99999").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }
}
