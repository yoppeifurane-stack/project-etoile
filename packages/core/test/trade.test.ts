import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTrade, teamMode, tradeValue, type ClubView, type TradePlayer } from '../src/index.ts';
import { content } from './support/content.ts';

const eco = content().economy;
const club: ClubView = { mode: 'MIDDLE', needs: [], surplus: [] };
const p = (id: number, o: Partial<TradePlayer> = {}): TradePlayer => ({
  id,
  position: 'WR',
  ovr: 75,
  age: 27,
  potential: 'B',
  rarities: [],
  salary: 3,
  yearsLeft: 2,
  ...o,
});
const deal = (receives: TradePlayer[], gives: TradePlayer[], o: Partial<Parameters<typeof evaluateTrade>[0]> = {}) =>
  evaluateTrade(
    {
      receives,
      gives,
      club,
      untouchable: new Set(),
      tradesThisSeason: 0,
      refused: 0,
      capOk: true,
      rosterOk: true,
      difficulty: 'NORMAL',
      ...o,
    },
    eco,
  );

describe('trades (T4-07, docs/02 §7.5)', () => {
  it('the mode follows last season’s win share', () => {
    assert.equal(teamMode(0.7, eco), 'CONTEND');
    assert.equal(teamMode(0.5, eco), 'MIDDLE');
    assert.equal(teamMode(0.2, eco), 'REBUILD');
  });

  it('value: better, longer, cheaper is worth more; a need raises it, a surplus lowers it', () => {
    const v = (x: TradePlayer, c = club) => tradeValue(x, c, eco);
    assert.ok(v(p(1, { ovr: 85 })) > v(p(1)));
    assert.ok(v(p(1, { yearsLeft: 3 })) > v(p(1, { yearsLeft: 1 })));
    assert.ok(v(p(1, { salary: 1 })) > v(p(1, { salary: 8 })));
    assert.ok(v(p(1), { ...club, needs: ['WR'] }) > v(p(1)));
    assert.ok(v(p(1), { ...club, surplus: ['WR'] }) < v(p(1)));
  });

  it('a rebuilding club pays for youth and potential, a contender for veterans', () => {
    const young = p(1, { age: 23, potential: 'A' });
    const old = p(2, { age: 31 });
    const rebuild = { ...club, mode: 'REBUILD' as const };
    const contend = { ...club, mode: 'CONTEND' as const };
    assert.ok(tradeValue(young, rebuild, eco) / tradeValue(old, rebuild, eco) > tradeValue(young, contend, eco) / tradeValue(old, contend, eco));
  });

  it('even value is not enough: the threshold asks for more, by difficulty', () => {
    assert.equal(deal([p(1)], [p(2)]).accept, false);
    assert.deepEqual(deal([p(1)], [p(2)]).reasons.includes('VALUE_LOW'), true);
    assert.equal(deal([p(1)], [p(2)], { difficulty: 'ROOKIE' }).accept, true);
    assert.equal(deal([p(1, { ovr: 80 })], [p(2)]).accept, true);
    assert.ok(deal([p(1, { ovr: 80 })], [p(2)], { difficulty: 'LEGEND' }).ratio < deal([p(1, { ovr: 80 })], [p(2)]).ratio);
  });

  it('refusals this turn raise the bar', () => {
    assert.ok(deal([p(1, { ovr: 80 })], [p(2)], { refused: 3 }).ratio < deal([p(1, { ovr: 80 })], [p(2)]).ratio);
  });

  it('hard stops with their reasons', () => {
    const good = [p(1, { ovr: 90 })];
    const r = (o: Partial<Parameters<typeof evaluateTrade>[0]>, recv = good, give = [p(2)]) => deal(recv, give, o).reasons;
    assert.ok(r({ untouchable: new Set([2]) }).includes('UNTOUCHABLE'));
    assert.ok(r({ tradesThisSeason: eco.trade.maxPerSeason }).includes('LIMIT'));
    assert.ok(r({ capOk: false }).includes('CAP'));
    assert.ok(r({ rosterOk: false }).includes('ROSTER'));
    assert.ok(r({}, [p(1, { ovr: 90 }), p(3), p(4)], [p(2)]).includes('TOO_MANY'));
    assert.deepEqual(deal(good, [p(2)]).reasons, ['ACCEPT']);
  });

  it('a low offer for players it does not need says so', () => {
    const v = deal([p(1, { ovr: 60 })], [p(2)], { club: { ...club, needs: ['QB'] } });
    assert.ok(v.reasons.includes('VALUE_LOW') && v.reasons.includes('NEED_LOW'));
  });
});
