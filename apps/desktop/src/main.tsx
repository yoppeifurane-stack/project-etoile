/** Entry of the desktop UI (Vite). @see docs/07_tech_architecture.md §3.3 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { UnlockHost } from './ui/unlock.tsx';
import { ArtContext, memoryArtLibrary, tauriArtLibrary } from './art/library.ts';
import { inTauri } from './ipc/tauri-sql.ts';
import './fonts.css';
import './style.css';
import './design.css';
import './screens.css';
import './screens-manage.css';
import './screens-league.css';
import './screens-team.css';
import './screens-settings.css';
import { installAudio } from './audio/index.ts';
import { applyPrefs, loadPrefs } from './a11y/prefs.ts';

installAudio();
// The text size, zoom and motion of this device (docs/06 §7, T7-05) before the first paint.
applyPrefs(loadPrefs());

const root = createRoot(document.getElementById('root')!);
// The style guide (T12-12): the dev server only, at /?styleguide; not in the product's build.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('styleguide')) {
  void import('./dev/StyleGuide.tsx').then(({ StyleGuide }) =>
    root.render(
      <StrictMode>
        <StyleGuide />
      </StrictMode>,
    ),
  );
} else {
  root.render(
    <StrictMode>
      <ArtContext.Provider value={inTauri() ? tauriArtLibrary() : memoryArtLibrary()}>
        <UnlockHost>
          <App />
        </UnlockHost>
      </ArtContext.Provider>
    </StrictMode>,
  );
}
