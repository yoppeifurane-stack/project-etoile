/**
 * Counting pass analyses (docs/calibration/T1-10c.md; play-action and screens: T1-11).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addPassAnalysis,
  emptyPassDiagnostics,
  formatPassDiagnostics,
  mergePassDiagnostics,
} from '../../src/index.ts';

describe('pass diagnostics', () => {
  it('counts play-action bites and screen blocking, and merges them', () => {
    const a = emptyPassDiagnostics();
    addPassAnalysis(a, { pressured: false, paBites: 2 });
    addPassAnalysis(a, { pressured: false, paBites: 0 });
    addPassAnalysis(a, { pressured: false, screen: { blockers: 2, near: 3, unblocked: 1 } });
    addPassAnalysis(a, { pressured: false, screen: { blockers: 3, near: 2, unblocked: 0 } });
    assert.equal(a.paPlays, 2);
    assert.equal(a.paBites, 2);
    assert.equal(a.screens, 2);
    assert.deepEqual(
      [a.screenBlockers, a.screenNear, a.screenUnblocked, a.screensWithFree],
      [5, 5, 1, 1],
    );
    const b = emptyPassDiagnostics();
    mergePassDiagnostics(b, a);
    mergePassDiagnostics(b, a);
    assert.equal(b.paBites, 4);
    assert.equal(b.screensWithFree, 2);
    const text = formatPassDiagnostics(a).join('\n');
    assert.match(text, /play-action: 2 plays \| 1\.00 defenders bit per play/);
    assert.match(text, /screens: 2 thrown .* with a free defender 50\.0%/);
  });
});
