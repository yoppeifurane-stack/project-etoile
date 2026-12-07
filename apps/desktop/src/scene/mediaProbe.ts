/**
 * What the WebView reads from a sound or a video before it is imported (AS-13, docs/12 §10.1): its
 * length, and a video's first frame as a picture (no ffmpeg in the app). Either may be missing
 * (an old WebView, a format it cannot open, the tests): the import goes on without it.
 * @see docs/12_assets.md §10.1
 */

const WAIT_MS = 4000;

function withUrl<T>(file: Blob, run: (url: string, done: (v: T | undefined) => void) => void): Promise<T | undefined> {
  if (typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (v: T | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(undefined), WAIT_MS);
    try {
      run(url, done);
    } catch {
      done(undefined);
    }
  });
}

/** A sound's or a video's length in seconds. */
export function mediaSeconds(file: Blob, video = false): Promise<number | undefined> {
  return withUrl<number>(file, (url, done) => {
    const el = document.createElement(video ? 'video' : 'audio');
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : undefined);
    el.onerror = () => done(undefined);
    el.src = url;
  });
}

/** A video's first frame as a PNG (and its length). */
export function firstFrame(file: Blob): Promise<{ png: Uint8Array; seconds?: number } | undefined> {
  return withUrl(file, (url, done) => {
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.onloadeddata = () => {
      try {
        const c = document.createElement('canvas');
        c.width = el.videoWidth;
        c.height = el.videoHeight;
        const ctx = c.getContext('2d');
        if (!ctx || c.width === 0) return done(undefined);
        ctx.drawImage(el, 0, 0);
        c.toBlob((b) => {
          if (!b) return done(undefined);
          void b.arrayBuffer().then((buf) =>
            done({ png: new Uint8Array(buf), ...(Number.isFinite(el.duration) ? { seconds: el.duration } : {}) }),
          );
        }, 'image/png');
      } catch {
        done(undefined);
      }
    };
    el.onerror = () => done(undefined);
    el.src = url;
  });
}
