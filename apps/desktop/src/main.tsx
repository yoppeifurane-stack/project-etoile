/** Entry of the desktop UI (Vite). @see docs/07_tech_architecture.md §3.3 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ArtContext, memoryArtLibrary, tauriArtLibrary } from './art/library.ts';
import { inTauri } from './ipc/tauri-sql.ts';
import './style.css';
import { installAudio } from './audio/index.ts';

installAudio();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ArtContext.Provider value={inTauri() ? tauriArtLibrary() : memoryArtLibrary()}>
      <App />
    </ArtContext.Provider>
  </StrictMode>,
);
