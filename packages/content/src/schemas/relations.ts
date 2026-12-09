/**
 * The main characters among themselves (T22-02, ADR-025 I, docs/02 §17.8): each pair's tie, shown
 * on the relation map with her affinity with the GM.
 * @see docs/02_gdd.md §17.8
 */
import { z } from 'zod';

/** 仲良し・ライバル・見守り役（a が b を見守る）・からかい合い. */
export const RELATION_KINDS = ['FRIEND', 'RIVAL', 'CARE', 'TEASE'] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

const Id = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const CharacterRelationsSchema = z.strictObject({
  version: z.string(),
  description: z.string(),
  relations: z
    .array(
      z.strictObject({
        a: Id,
        b: Id,
        kind: z.enum(RELATION_KINDS),
        /** One short line on what ties them (a banter event's moment). */
        noteJa: z.string().min(1).max(30),
      }),
    )
    .min(1),
});
export type CharacterRelations = z.infer<typeof CharacterRelationsSchema>;

/**
 * The pairs that break the map: an unknown or non-main character, a pair with herself, a pair twice
 * (either way round), and a main with fewer than two ties.
 * @see docs/02_gdd.md §17.8
 */
export function checkRelations(r: CharacterRelations, mains: readonly string[]): { where: string; message: string }[] {
  const out: { where: string; message: string }[] = [];
  const seen = new Set<string>();
  const ties = new Map(mains.map((m) => [m, 0]));
  r.relations.forEach((x, i) => {
    for (const c of [x.a, x.b]) if (!ties.has(c)) out.push({ where: `relations.${i}`, message: `${c} is not a main character` });
    if (x.a === x.b) out.push({ where: `relations.${i}`, message: 'a pair with herself' });
    const key = [x.a, x.b].sort().join('|');
    if (seen.has(key)) out.push({ where: `relations.${i}`, message: `the pair ${key} twice` });
    seen.add(key);
    for (const c of [x.a, x.b]) if (ties.has(c)) ties.set(c, ties.get(c)! + 1);
  });
  for (const [m, n] of ties) if (n < 2) out.push({ where: 'relations', message: `${m} has ${n} tie(s), fewer than two` });
  return out;
}
