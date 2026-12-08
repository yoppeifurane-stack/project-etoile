/**
 * Copying a short text to the clipboard (T16-02: the short picture descriptions). True when copied.
 * @see docs/11_art_pipeline.md §5.2
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
