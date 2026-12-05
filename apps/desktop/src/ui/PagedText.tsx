/**
 * A long text a screen at a time (ADR-015): its paragraphs fill the page and go on on the next;
 * a paragraph is not cut between pages where it fits on one.
 * @see docs/06_ui_ux.md §9
 */
import { PagedFlow } from './PagedFlow.tsx';

export function PagedText({ paragraphs, className = '' }: { paragraphs: readonly string[]; className?: string }) {
  return (
    <PagedFlow className={`paged-text ${className}`}>
      {paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </PagedFlow>
  );
}
