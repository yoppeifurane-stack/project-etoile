/**
 * Play diagrams in SVG (docs/06 §4.5): an offensive play on its formation (routes from each
 * receiver's alignment, run paths to the target gaps, pullers dashed), or a defensive call
 * (rushers, man defenders, and each zone defender's cells from the coverage roles, shaded by
 * responsibility). Drawn from the content only: the same columns and depth bands as the engine's
 * pass grid (docs/03 §4.2), so the picture shows what the engine plays.
 * @see docs/06_ui_ux.md §4.5, docs/03_football_engine.md §4.2
 */
import type { PlaybookCall, PlaybookData, PlaybookPlay } from '../ipc/protocol.ts';

const W = 320;
const H = 230;
const LOS = 160;
const YD = 4;
const y = (yards: number) => LOS - yards * YD;
const COL_X = [30, 95, 160, 225, 290] as const;
const COLUMN: Readonly<Record<string, number>> = {
  WL: 0, SL: 1, MD: 2, SR: 3, WR: 4, INLINE_L: 1, INLINE_R: 3, BF: 2, OL: 2,
}; // prettier-ignore
const OL_X: Readonly<Record<string, number>> = { LT: 124, LG: 142, C: 160, RG: 178, RT: 196 };
const ALIGN_X: Readonly<Record<string, number>> = { INLINE_L: 108, INLINE_R: 212 };
/** Gap x by side (strong = right) and gap. */
const GAP_X: Readonly<Record<string, readonly [number, number]>> = {
  A: [151, 169], B: [133, 187], C: [115, 205], EDGE: [92, 228],
}; // prettier-ignore

function Defs() {
  return (
    <defs>
      <marker
        id="arrow"
        viewBox="0 0 10 10"
        refX="8"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
      </marker>
    </defs>
  );
}

function Field({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="play-diagram" role="img" aria-label={label}>
      <Defs />
      <rect x="0" y="0" width={W} height={H} className="turf" />
      {[5, 10, 15, 20, 25, 30].map((d) => (
        <line key={d} x1="0" x2={W} y1={y(d)} y2={y(d)} className="yard" />
      ))}
      <line x1="0" x2={W} y1={LOS} y2={LOS} className="los" />
      {children}
    </svg>
  );
}

const Player = ({
  x,
  yy,
  label,
  kind,
}: {
  x: number;
  yy: number;
  label: string;
  kind: 'off' | 'def';
}) => (
  <g className={`dot dot-${kind}`}>
    {kind === 'off' ? (
      <circle cx={x} cy={yy} r="7" />
    ) : (
      <text x={x} y={yy + 4} textAnchor="middle" className="def-x">
        ✕
      </text>
    )}
    <text x={x} y={yy + (kind === 'off' ? 18 : -8)} textAnchor="middle" className="dot-label">
      {label}
    </text>
  </g>
);

/** Start point of an offensive slot in a formation variant. */
function startOf(slot: string, align: string, qb: string, bf: readonly string[]): [number, number] {
  if (align === 'OL') return [OL_X[slot] ?? 160, LOS + 6];
  if (slot === 'QB')
    return [160, qb === 'UNDER_CENTER' ? LOS + 10 : qb === 'PISTOL' ? LOS + 18 : LOS + 22];
  if (align === 'BF') {
    // Backs: beside the shotgun QB, or behind the QB (the FB in front of the RB).
    if (qb === 'SHOTGUN') return [slot === 'FB' ? 140 : 182, LOS + 22];
    const k = bf.indexOf(slot);
    const qbY = qb === 'PISTOL' ? LOS + 18 : LOS + 10;
    return [160, qbY + 16 + 14 * (bf.length > 1 ? k : 1)];
  }
  const x = ALIGN_X[align] ?? COL_X[COLUMN[align] ?? 2]!;
  const yy = align === 'SL' || align === 'SR' || align === 'MD' ? LOS + 7 : LOS + 4;
  return [x, yy];
}

/** The path of a route from its start (docs/03 §4.2 columns, depth in yards). */
function routePath(
  id: string,
  r: PlaybookData['routes'][string],
  x0: number,
  y0: number,
  col: number,
): string {
  const left = col < 2;
  const outSign = left ? -1 : 1;
  const n = r.cols ?? 1;
  const colX = (c: number) => (c < 0 ? 8 : c > 4 ? W - 8 : COL_X[c]!);
  const d = r.depth;
  const M = `M ${x0} ${y0}`;
  if (r.dir === 'BF' || r.cls === 'SCREEN') return `${M} L ${x0 + outSign * 28} ${LOS + 12}`;
  switch (r.dir) {
    case 'NONE':
      if (d >= 18) return `${M} L ${x0} ${y(d)}`;
      return `${M} L ${x0} ${y(d + 2)} L ${x0 - outSign * 8} ${y(d)}`;
    case 'MIDDLE':
      return `${M} L ${(x0 + 160) / 2} ${y(d)}`;
    case 'CROSS':
      return `${M} L ${x0} ${y(4)} L ${colX(4 - col)} ${y(d)}`;
    case 'IN':
    case 'OUT': {
      const tc = r.dir === 'IN' ? col - outSign * n : col + outSign * n;
      const xt = colX(tc);
      if (id === 'COMEBACK') return `${M} L ${x0} ${y(d + 3)} L ${x0 + outSign * 12} ${y(d)}`;
      if (id === 'WHEEL')
        return `${M} L ${x0 + outSign * 25} ${y(1)} L ${x0 + outSign * 35} ${y(d)}`;
      if (id === 'SLANT') return `${M} L ${x0} ${y(2)} L ${xt} ${y(d)}`;
      if (id === 'FLAT') return `${M} L ${xt} ${y(d)}`;
      if (d >= 18) return `${M} L ${x0} ${y(d - 6)} L ${xt} ${y(d)}`;
      return `${M} L ${x0} ${y(d)} L ${xt} ${y(d)}`;
    }
  }
  return `${M} L ${x0} ${y(d)}`;
}

export function OffenseDiagram({ play, data }: { play: PlaybookPlay; data: PlaybookData }) {
  const f = data.formations.find((x) => x.id === play.formation);
  const variant = f?.variants[play.personnel] ?? {};
  const bf = Object.entries(variant)
    .filter(([s, a]) => a === 'BF' && s !== 'QB')
    .map(([s]) => s)
    .sort((a, b) => (a === 'FB' ? -1 : b === 'FB' ? 1 : 0));
  const starts = new Map(
    Object.entries(variant).map(([s, a]) => [s, startOf(s, a, f?.qb ?? 'SHOTGUN', bf)] as const),
  );
  const order = new Map(play.progression.map((s, i) => [s, i + 1]));
  return (
    <Field label={play.nameJa}>
      {play.kind === 'PASS' &&
        Object.entries(play.routes).map(([slot, rid]) => {
          const r = data.routes[rid];
          const st = starts.get(slot);
          if (!r || !st) return null;
          const col = COLUMN[variant[slot] ?? 'MD'] ?? 2;
          const d = routePath(rid, r, st[0], st[1], col);
          const end = d.split(' ').slice(-2).map(Number);
          return (
            <g key={slot} className={`route${order.get(slot) === 1 ? ' first-read' : ''}`}>
              <path d={d} markerEnd="url(#arrow)" />
              {order.has(slot) && (
                <text x={end[0]! + 6} y={end[1]! - 4} className="read-no">
                  {order.get(slot)}
                </text>
              )}
            </g>
          );
        })}
      {play.kind === 'RUN' &&
        play.run &&
        (() => {
          const rc = data.runConcepts[play.run.concept];
          const st = starts.get(play.run.carrier) ?? [160, LOS + 26];
          if (!rc) return null;
          return (
            <g className="route run">
              {rc.gaps.map((g, i) => {
                const gx = GAP_X[g.gap]![g.side === 'STRONG' ? 1 : 0];
                return (
                  <path
                    key={i}
                    d={`M ${st[0]} ${st[1]} L ${gx} ${LOS} L ${gx} ${y(5)}`}
                    markerEnd="url(#arrow)"
                    className={i === 0 ? '' : 'alt'}
                  />
                );
              })}
              {rc.pullers.map((p) => {
                const [sx, gx] = p === 'BACKSIDE_G' ? [OL_X['LG']!, 190] : [OL_X['LT']!, 205];
                return (
                  <path
                    key={p}
                    d={`M ${sx} ${LOS + 6} L ${sx} ${LOS + 14} L ${gx} ${LOS + 10}`}
                    className="pull"
                    markerEnd="url(#arrow)"
                  />
                );
              })}
            </g>
          );
        })()}
      {[...starts].map(([slot, [x, yy]]) => (
        <Player key={slot} x={x} yy={yy} label={slot} kind="off" />
      ))}
    </Field>
  );
}

const DEF_POS: Readonly<Record<string, readonly [number, number]>> = {
  DE_L: [112, 148], DT_L: [145, 148], NT: [160, 148], DT_R: [175, 148], DE_R: [208, 148],
  DL_L: [132, 148], DL_R: [188, 148],
  OLB_L: [100, 128], ILB_L: [140, 128], MLB: [160, 128], ILB_R: [180, 128], OLB_R: [220, 128],
  CB1: [30, 150], CB2: [290, 150], CB3: [95, 140], CB4: [225, 140], FS: [160, 88], SS: [200, 104],
}; // prettier-ignore
const SIDE_COLS: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = {
  L: { W: [0], S: [1], MD: [2], S_FAR: [3], W_FAR: [4] },
  R: { W: [4], S: [3], MD: [2], S_FAR: [1], W_FAR: [0] },
  M: { W: [0, 4], S: [1, 3], MD: [2], S_FAR: [1, 3], W_FAR: [0, 4] },
}; // prettier-ignore
/** Zone cells drawn: responsibility at least this. */
const MAIN_RESP = 0.6;
const BAND: Readonly<Record<string, readonly [number, number]>> = {
  S: [0, 9],
  I: [10, 19],
  D: [20, 30],
};

export function DefenseDiagram({ call, data }: { call: PlaybookCall; data: PlaybookData }) {
  const entries = Object.entries(call.assignments);
  return (
    <Field label={call.nameJa}>
      {entries.map(([slot, a]) => {
        const role = data.roles[a.role];
        const pos = DEF_POS[slot];
        if (!pos) return null;
        const kind = role?.kind ?? a.role;
        if (kind === 'DEEP_ZONE' || kind === 'UNDER_ZONE') {
          const cols = SIDE_COLS[a.side ?? 'M'] ?? SIDE_COLS['M']!;
          // The main cells only (responsibility ≥ 0.6): the rest overlap into a blur.
          const cells = (role?.cells ?? [])
            .filter((c) => c.resp >= MAIN_RESP)
            .flatMap((c) =>
              (cols[c.col] ?? []).map((k) => ({ k, band: BAND[c.depth]!, resp: c.resp })),
            );
          const main = [...cells].sort((p, q) => q.resp - p.resp)[0];
          return (
            <g key={slot} className={`zone zone-${kind === 'DEEP_ZONE' ? 'deep' : 'under'}`}>
              {cells.map((c, i) => (
                <rect
                  key={i}
                  x={COL_X[c.k]! - 28}
                  y={y(c.band[1]) + 2}
                  width="56"
                  height={(c.band[1] - c.band[0]) * YD - 4}
                  rx="6"
                  style={{ opacity: 0.2 + 0.3 * c.resp }}
                />
              ))}
              {main && (
                <line
                  x1={pos[0]}
                  y1={pos[1]}
                  x2={COL_X[main.k]}
                  y2={y((main.band[0] + main.band[1]) / 2)}
                  className="drop"
                />
              )}
            </g>
          );
        }
        if (kind === 'RUSH' || a.role.startsWith('RUSH') || a.role === 'BLITZ')
          return (
            <path
              key={slot}
              d={`M ${pos[0]} ${pos[1]} L ${(pos[0] + 160) / 2} ${LOS + 14}`}
              className="rush"
              markerEnd="url(#arrow)"
            />
          );
        if (kind === 'MAN')
          return (
            <text key={slot} x={pos[0] + 8} y={pos[1] - 10} className="man">
              M
            </text>
          );
        return null;
      })}
      {entries.map(([slot]) => {
        const pos = DEF_POS[slot];
        return pos ? <Player key={slot} x={pos[0]} yy={pos[1]} label={slot} kind="def" /> : null;
      })}
    </Field>
  );
}
