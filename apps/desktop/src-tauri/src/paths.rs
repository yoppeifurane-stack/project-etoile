//! Where the user data lives (T8-01, ADR-012): saves, learning.db and the art library sit in a
//! folder outside the app, so a reinstall or an update keeps them (docs/release.md §4).
//!
//! - Mac / Windows (and Linux): Tauri's app data folder, named by the identifier
//!   (`~/Library/Application Support/app.etoile.desktop/`, `%APPDATA%\app.etoile.desktop\`).
//! - iOS: the app's `Documents` folder. Info.ios.plist turns on `UIFileSharingEnabled` and
//!   `LSSupportsOpeningDocumentsInPlace`, so the Files app shows it ("On My iPhone" ›
//!   PROJECT ÉTOILE) and the user can copy saves and pictures in and out. Xcode keeps it when the
//!   app is installed again with the same bundle identifier (`app.etoile.ios`, never changed);
//!   deleting the app deletes it.

use std::path::PathBuf;

/// Which of the platform folders holds the user data.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Root {
    /// Tauri's `app_data_dir` (desktop).
    AppData,
    /// Tauri's `document_dir` (iOS: `<app container>/Documents`, seen in the Files app).
    Documents,
}

/// The root for a target OS (`std::env::consts::OS` / `cfg!(target_os)`).
pub fn root_for(os: &str) -> Root {
    if os == "ios" {
        Root::Documents
    } else {
        Root::AppData
    }
}

/// The user data folder of this build (made if missing).
pub fn user_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let path = app.path();
    let dir = match root_for(std::env::consts::OS) {
        Root::AppData => path.app_data_dir(),
        Root::Documents => path.document_dir(),
    }
    .map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ios_keeps_its_data_in_documents_and_the_desktop_in_app_data() {
        assert_eq!(root_for("ios"), Root::Documents);
        for os in ["macos", "windows", "linux"] {
            assert_eq!(root_for(os), Root::AppData, "{os}");
        }
    }
}
