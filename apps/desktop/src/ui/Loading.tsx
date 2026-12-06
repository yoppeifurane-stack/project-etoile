/**
 * Waiting (T11-05, docs/06 §3.1): a turning ring and what is being made ready, instead of a bare
 * 「準備中…」. Read out once as a status.
 * @see docs/06_ui_ux.md §3.1
 */
export function Loading({ text }: { text: string }) {
  return (
    <p className="loading" role="status">
      <span className="loading-ring" aria-hidden="true" />
      {text}
    </p>
  );
}
