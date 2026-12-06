/** Entry of the desktop UI (Vite). @see docs/07_tech_architecture.md §3.3 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ArtContext, memoryArtLibrary, tauriArtLibrary } from './art/library.ts';
import { inTauri } from './ipc/tauri-sql.ts';
import './fonts.css';
import './style.css';
import './game-look.css';
import { installAudio } from './audio/index.ts';
import { applyPrefs, loadPrefs } from './a11y/prefs.ts';

installAudio();
// The text size, zoom and motion of this device (docs/06 §7, T7-05) before the first paint.
applyPrefs(loadPrefs());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ArtContext.Provider value={inTauri() ? tauriArtLibrary() : memoryArtLibrary()}>
      <App />
    </ArtContext.Provider>
  </StrictMode>,
);
