/**
 * Decision cards (docs/02 §17.6, T21-06): asked only when a decision is needed, as three choices,
 * each with what comes of it (きまり2). The first card is a main character's expiring contract
 * (O1–O2), asked even when renewals are left to Hélène. The preview uses the same functions as the
 * action: the negotiation's own answer (`answerOffer`), the contracts screen's cap space, and the
 * home's ranks (`homeTeamRatings`) with and without her; the affinity and the morale are
 * `content/decisions.json`.
 * @see docs/02_gdd.md §17.6
 */
import { ageIn, answerOffer, homeTeamRatings, money, ovr, wantedYears, HOME_RANK_KEYS, type HomeRankKey, type Offer } from '@etoile/core';
import { activeContracts, loadDevRows, loadTeam, negotiationOf, turnState, yearsLeft, type SqlExecutor, type SqlStatement } from '@etoile/persistence';
import { DECISION_CHOICE_IDS, type DecisionCard, type DecisionChoice, type DecisionChoiceId, type DecisionResult } from '../ipc/protocol.ts';
import { collabFaces } from './collab.ts';
import { content, economy } from './content.ts';
import { askOf, contractsData, negotiate, rarities, userAbbr } from './contracts.ts';
import { addAffinity } from './events.ts';
import { inCrisis } from './finance.ts';

const decidedKey = (year: number, playerId: number) => `decision.contract.${year}.${playerId}`;

/** The cards' numbers (content/decisions.json). */
const numbers = () => content().decisions.contract;

/** The offer each choice makes (none for letting her go). @see docs/02 §17.6 */
export function choiceOffer(choice: DecisionChoiceId, ask: number, age: number): Offer | undefined {
  const eco = economy();
  const years = wantedYears(age, eco);
  const guarantee = eco.negotiation.guaranteeBase;
  if (choice === 'FULL') return { salary: money(ask), years, guarantee };
  if (choice === 'LOW') {
    const salary = money(Math.max(eco.minSalary, ask * numbers().lowShare));
    // At the minimum salary there is nothing to take off: one season instead of the years she wants.
    return salary < ask ? { salary, years, guarantee } : { salary: money(ask), years: 1, guarantee };
  }
  return undefined;
}

/** The main characters of the club whose contract ended, still to be decided this year. */
async function pending(db: SqlExecutor) {
  const st = await turnState(db);
  if (st.turnCode !== 'O1' && st.turnCode !== 'O2') return { st, list: [] };
  const mains = await db.query(
    "SELECT c.player_id, c.content_key FROM characters c JOIN players p USING (player_id) JOIN teams t ON t.team_id = p.team_id WHERE c.role = 'MAIN' AND t.is_user = 1 ORDER BY c.player_id",
  );
  if (mains.length === 0) return { st, list: [] };
  const keyOf = new Map(mains.map((r) => [Number(r['player_id']), String(r['content_key'])]));
  const decided = new Set(
    (await db.query("SELECT key FROM game_settings WHERE key LIKE 'decision.contract.%'")).map((r) => String(r['key'])),
  );
  const user = await userAbbr(db);
  const list: { playerId: number; key: string; contractId: number }[] = [];
  for (const c of await activeContracts(db, user)) {
    const key = keyOf.get(c.playerId);
    if (key === undefined || yearsLeft(c, st.year) > 0 || decided.has(decidedKey(st.year, c.playerId))) continue;
    const talk = await negotiationOf(db, c.playerId, st.turnIndex);
    // A talk already over this turn (refused or signed) is not asked again.
    if (talk && talk.status !== 'OPEN') continue;
    list.push({ playerId: c.playerId, key, contractId: c.contractId });
  }
  return { st, list };
}

/**
 * The card on the home: the first main character still to be decided, her three choices with
 * their previews, and how many more wait. @see docs/02 §17.6
 */
export async function decisionCard(db: SqlExecutor): Promise<DecisionCard | undefined> {
  const { st, list } = await pending(db);
  const first = list[0];
  if (!first) return undefined;
  const eco = economy();
  const c = content();
  const p = (await loadDevRows(db)).find((x) => x.playerId === first.playerId);
  if (!p) return undefined;
  const talk = await negotiationOf(db, p.playerId, st.turnIndex);
  const ask = talk?.ask ?? askOf(p, st.year, await rarities(db));
  const age = ageIn(p.birthYear, st.year);
  const round = (talk?.round ?? 0) + 1;
  const data = await contractsData(db);
  const crisis = await inCrisis(db, await userAbbr(db));
  // The team's ranks now and without her (the next in the depth chart steps up).
  const team = await loadTeam(db, await userAbbr(db), c);
  const [fam] = await db.query('SELECT scheme_fam_off, scheme_fam_def FROM teams WHERE is_user = 1');
  const familiarity = { OFF: Number(fam?.['scheme_fam_off'] ?? 0), DEF: Number(fam?.['scheme_fam_def'] ?? 0) };
  const rate = (t: typeof team) => homeTeamRatings(t, (x) => ovr(x, c.ratings), familiarity);
  const now = rate(team);
  const without = rate({
    ...team,
    depth: Object.fromEntries(Object.entries(team.depth).map(([slot, ids]) => [slot, (ids ?? []).filter((id) => id !== `P${p.playerId}`)])) as typeof team.depth,
  });
  const loss = HOME_RANK_KEYS.map((k: HomeRankKey) => ({ rank: k, delta: Math.round(without[k] - now[k]) })).filter((d) => d.delta !== 0);
  const fx = numbers().effects;
  const choices = DECISION_CHOICE_IDS.map((id): DecisionChoice => {
    const offer = choiceOffer(id, ask, age);
    if (!offer) return { id, space: data.space, team: loss, affinity: fx.LET_GO.affinity, morale: fx.LET_GO.morale };
    const blocked = crisis && offer.salary > eco.minSalary + 1e-9 ? 'CRISIS' : offer.salary > data.space + 1e-9 ? 'CAP' : undefined;
    const answer = answerOffer(offer, ask, age, round, eco);
    const accepted = answer.kind === 'ACCEPT';
    return {
      id,
      salary: offer.salary,
      years: offer.years,
      space: accepted ? money(data.space - offer.salary) : data.space,
      team: answer.kind === 'REJECT' ? loss : [],
      affinity: accepted ? fx[id].affinity : 0,
      morale: accepted ? fx[id].morale : answer.kind === 'REJECT' ? eco.negotiation.rejectMorale : 0,
      answer: answer.kind,
      ...(answer.kind === 'COUNTER' ? { counter: answer.counter.salary } : {}),
      ...(blocked ? { blocked } : {}),
    };
  });
  const def = c.characters.find((x) => x.id === first.key);
  const face = (await collabFaces(db, [first.key]))[first.key];
  return {
    kind: 'CONTRACT',
    playerId: p.playerId,
    key: first.key,
    name: def?.nicknameJa ?? p.name,
    position: p.position,
    ovr: p.ovr,
    age,
    ask,
    ...(face ? { face } : {}),
    choices,
    more: list.length - 1,
  };
}

/**
 * Carries out a choice: the offer goes through the real negotiation (`negotiate`), letting her go
 * leaves her contract to end at O2; the card's affinity and morale follow, and the card is not
 * asked again this year. @see docs/02 §17.6
 */
export async function decide(db: SqlExecutor, playerId: number, choice: DecisionChoiceId): Promise<DecisionResult> {
  const card = await decisionCard(db);
  if (!card || card.playerId !== playerId) throw new Error('no decision for this player');
  const picked = card.choices.find((x) => x.id === choice)!;
  if (picked.blocked) throw new Error(picked.blocked === 'CRISIS' ? 'crisis' : 'over the cap');
  const st = await turnState(db);
  const fx = numbers().effects[choice];
  let answer: DecisionResult['answer'];
  const offer = choiceOffer(choice, card.ask, card.age);
  if (offer) {
    const r = await negotiate(db, playerId, offer);
    answer = r.answer.kind;
    if (r.answer.kind === 'COUNTER') return finish(db, st.year, playerId, [], { answer, counter: r.answer.counter.salary });
    if (r.answer.kind !== 'ACCEPT') return finish(db, st.year, playerId, [], { answer });
  }
  const statements: SqlStatement[] = [];
  if (fx.morale !== 0)
    statements.push({ sql: 'UPDATE players SET morale = MIN(100, MAX(0, morale + ?)) WHERE player_id = ?', params: [fx.morale, playerId] });
  if (fx.affinity !== 0) await addAffinity(db, `P${playerId}`, fx.affinity);
  return finish(db, st.year, playerId, statements, answer ? { answer } : {});
}

async function finish(db: SqlExecutor, year: number, playerId: number, statements: SqlStatement[], out: Omit<DecisionResult, 'card'>): Promise<DecisionResult> {
  await db.execBatch([...statements, { sql: 'INSERT OR REPLACE INTO game_settings (key, value) VALUES (?, ?)', params: [decidedKey(year, playerId), '1'] }]);
  const card = await decisionCard(db);
  return { ...out, ...(card ? { card } : {}) };
}
