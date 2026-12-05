/**
 * Which device the app runs on, from the WebView's user agent (T8-02, T8-03, ADR-012). Works in
 * the window and in workers. The iPhone's WKWebView says `iPhone`/`iPad`/`iPod`; an iPad that asks
 * for the desktop site says `Macintosh` and has touch points.
 * @see docs/adr/ADR-012-ios.md
 */
export interface DeviceHints {
  readonly userAgent: string;
  readonly maxTouchPoints?: number;
}

const here = (): DeviceHints => {
  const n = (globalThis as { navigator?: { userAgent?: string; maxTouchPoints?: number } }).navigator;
  return { userAgent: n?.userAgent ?? '', maxTouchPoints: n?.maxTouchPoints ?? 0 };
};

/** iPhone, iPad or iPod (an iPad in desktop mode too). */
export function isIOS(d: DeviceHints = here()): boolean {
  return /iPhone|iPad|iPod/.test(d.userAgent) || (/Macintosh/.test(d.userAgent) && (d.maxTouchPoints ?? 0) > 1);
}

/** A phone or tablet (iOS or Android): fewer cores to spare and less memory than a desktop. */
export function isMobile(d: DeviceHints = here()): boolean {
  return isIOS(d) || /Android/.test(d.userAgent);
}
