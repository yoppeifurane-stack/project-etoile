/** Study photos (ADR-023, docs/11 §13, T17-01): file names, and the photo a study together shows. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLEAR_TIER,
  TRAINING_TIER,
  parseStudyFilename,
  pickStudyPhoto,
  pickTrainingPhoto,
  studyCandidates,
  studyFilename,
  studyTierCap,
  type StudyCandidate,
} from '../../src/art/studyPhoto.ts';

const chars = [
  { key: 'eva', firstName: 'Eva', lastName: 'Carlisle' },
  { key: 'mio', firstName: 'Mio', lastName: 'Tachibana' },
  { key: 'seraphina', firstName: 'Séraphina', lastName: 'Dubois' },
];

describe('study photo names', () => {
  it('reads name, tier and number in any case', () => {
    assert.deepEqual(parseStudyFilename('eva_carlisle_study3_01.png', chars), {
      key: 'eva',
      tier: 3,
      number: 1,
    });
    assert.deepEqual(parseStudyFilename('Mio_Tachibana_STUDY1_12.JPG', chars), {
      key: 'mio',
      tier: 1,
      number: 12,
    });
    assert.deepEqual(parseStudyFilename('seraphina_dubois_study4.webp', chars), {
      key: 'seraphina',
      tier: 4,
    });
    assert.deepEqual(parseStudyFilename('eva_study_2_3.png', chars), {
      key: 'eva',
      tier: 2,
      number: 3,
    });
    assert.equal(studyFilename(chars[0]!, 3, 1), 'eva_carlisle_study3_01.png');
    assert.equal(studyFilename(chars[2]!, 4, 12, 'jpeg'), 'seraphina_dubois_study4_12.jpg');
  });
  it('reads the training photos and the clear images (T24-01): full name or key, any case', () => {
    assert.deepEqual(parseStudyFilename('eva_carlisle_training_03.png', chars), {
      key: 'eva',
      tier: 5,
      number: 3,
    });
    assert.deepEqual(parseStudyFilename('Mio_Tachibana_CLEAR_01.JPG', chars), {
      key: 'mio',
      tier: 6,
      number: 1,
    });
    assert.deepEqual(parseStudyFilename('mio_training_12.webp', chars), {
      key: 'mio',
      tier: 5,
      number: 12,
    });
    assert.deepEqual(parseStudyFilename('Eva_Clear.png', chars), { key: 'eva', tier: 6 });
    assert.equal(studyFilename(chars[0]!, 5, 3), 'eva_carlisle_training_03.png');
    assert.equal(studyFilename(chars[1]!, 6, 1, 'jpeg'), 'mio_tachibana_clear_01.jpg');
    // Read back as written.
    assert.deepEqual(parseStudyFilename(studyFilename(chars[2]!, 5, 7), chars), {
      key: 'seraphina',
      tier: 5,
      number: 7,
    });
    assert.equal(parseStudyFilename('eva_carlisle_training_x.png', chars), undefined);
    assert.equal(parseStudyFilename('training_01.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_cleared_01.png', chars), undefined);
  });
  it('a study together never picks the training or the clear tiers (T24-01)', () => {
    const open = [photo(5, 1), photo(6, 1)];
    assert.deepEqual(pickStudyPhoto(open, { tier: 4, fanService: 3, seed: 's' }), { kind: 'BASE' });
  });
  it('leaves other names alone', () => {
    assert.equal(parseStudyFilename('eva_carlisle_main.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_sauna_01.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_study5_01.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_study0_01.png', chars), undefined);
    assert.equal(parseStudyFilename('nobody_here_study1_01.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_study1_smile.png', chars), undefined);
    assert.equal(parseStudyFilename('study1_01.png', chars), undefined);
    assert.equal(parseStudyFilename('eva_carlisle_study1_01.gif', chars), undefined);
  });
});

const photo = (tier: number, n: number, seen = false): StudyCandidate => ({
  source: 'study',
  hash: `t${tier}-${n}`,
  tier,
  order: `a${String(n).padStart(4, '0')}`,
  seen,
  group: String(tier),
});

describe('pickStudyPhoto', () => {
  it('the fan-service setting caps the tier (1 → 1, 2 → 2, 3 → 4; 0 none)', () => {
    assert.deepEqual([0, 1, 2, 3].map(studyTierCap), [0, 1, 2, 4]);
    const all = [photo(1, 1), photo(2, 1), photo(3, 1), photo(4, 1)];
    assert.equal(
      (pickStudyPhoto(all, { tier: 4, fanService: 1, seed: 's' }) as { tier: number }).tier,
      1,
    );
    assert.equal(
      (pickStudyPhoto(all, { tier: 4, fanService: 2, seed: 's' }) as { tier: number }).tier,
      2,
    );
    assert.equal(
      (pickStudyPhoto(all, { tier: 4, fanService: 3, seed: 's' }) as { tier: number }).tier,
      4,
    );
    assert.equal(
      (pickStudyPhoto(all, { tier: 3, fanService: 3, seed: 's' }) as { tier: number }).tier,
      3,
    );
    assert.deepEqual(pickStudyPhoto(all, { tier: 2, fanService: 0, seed: 's' }), { kind: 'BASE' });
  });

  it('one not seen yet; the same seed, the same photo; different seeds spread', () => {
    const pool = [photo(1, 1, true), photo(1, 2), photo(1, 3), photo(1, 4, true), photo(1, 5)];
    const seen = new Set<string>();
    for (let k = 0; k < 40; k++) {
      const p = pickStudyPhoto(pool, { tier: 1, fanService: 3, seed: `x|${k}` });
      assert.equal(p.kind, 'PHOTO');
      if (p.kind !== 'PHOTO') return;
      assert.equal(p.photo.seen, false);
      assert.equal(p.reset, false);
      seen.add(p.photo.hash);
      assert.deepEqual(pickStudyPhoto(pool, { tier: 1, fanService: 3, seed: `x|${k}` }), p);
    }
    assert.deepEqual([...seen].sort(), ['t1-2', 't1-3', 't1-5']);
  });

  it('all seen: start over (reset), leaving out the last one shown', () => {
    const pool = [photo(2, 1, true), photo(2, 2, true)];
    for (let k = 0; k < 20; k++) {
      const p = pickStudyPhoto(pool, { tier: 2, fanService: 3, seed: `r|${k}`, last: 't2-1' });
      assert.ok(p.kind === 'PHOTO' && p.reset && p.photo.hash === 't2-2');
    }
    // A single photo comes again even when it was the last.
    const one = pickStudyPhoto([photo(2, 1, true)], {
      tier: 2,
      fanService: 3,
      seed: 'r',
      last: 't2-1',
    });
    assert.ok(one.kind === 'PHOTO' && one.photo.hash === 't2-1' && one.reset);
  });

  it('a tier with none falls to the one below, then the costume picture, then the base', () => {
    const p = pickStudyPhoto([photo(1, 1)], { tier: 3, fanService: 3, seed: 's' });
    assert.ok(p.kind === 'PHOTO' && p.tier === 1);
    assert.deepEqual(pickStudyPhoto([], { tier: 3, fanService: 3, seed: 's', hasCostume: true }), {
      kind: 'COSTUME',
    });
    assert.deepEqual(pickStudyPhoto([photo(2, 1)], { tier: 1, fanService: 3, seed: 's' }), {
      kind: 'BASE',
    });
  });

  it("the intimate spots' scene photos count in their place's tier", () => {
    const c = studyCandidates(
      [{ tier: 2, number: 1, hash: 's1', seen: true }],
      [
        { venue: 'sauna', number: 1, hash: 'sauna1', seen: false },
        { venue: 'spa', number: 2, hash: 'spa2', seen: false },
        { venue: 'beach', number: 1, hash: 'nowhere', seen: false },
      ],
    );
    assert.deepEqual(
      c.map((x) => [x.source, x.hash, x.tier, x.group]),
      [
        ['study', 's1', 2, '2'],
        ['scene', 'sauna1', 2, 'sauna'],
        ['scene', 'spa2', 3, 'spa'],
      ],
    );
    const two = pickStudyPhoto(c, { tier: 2, fanService: 3, seed: 'q' });
    assert.ok(two.kind === 'PHOTO' && two.photo.hash === 'sauna1');
    const three = pickStudyPhoto(c, { tier: 3, fanService: 3, seed: 'q' });
    assert.ok(
      three.kind === 'PHOTO' && three.photo.hash === 'spa2' && three.photo.source === 'scene',
    );
  });
});

describe('pickTrainingPhoto (T24-03, docs/11 §14)', () => {
  it('a training photo not seen yet, whatever the fan service; the same seed, the same photo', () => {
    const pool = [photo(5, 1, true), photo(5, 2), photo(5, 3), photo(1, 1), photo(6, 1)];
    const got = new Set<string>();
    for (let k = 0; k < 30; k++) {
      const p = pickTrainingPhoto(pool, { tier: TRAINING_TIER, seed: `t|${k}` });
      assert.ok(p.kind === 'PHOTO' && !p.photo.seen && !p.reset && p.tier === TRAINING_TIER);
      got.add(p.photo.hash);
      assert.deepEqual(pickTrainingPhoto(pool, { tier: TRAINING_TIER, seed: `t|${k}` }), p);
    }
    assert.deepEqual([...got].sort(), ['t5-2', 't5-3']);
  });

  it('all seen: start over, leaving out the last one shown', () => {
    const pool = [photo(5, 1, true), photo(5, 2, true)];
    for (let k = 0; k < 10; k++) {
      const p = pickTrainingPhoto(pool, { tier: TRAINING_TIER, seed: `r|${k}`, last: 't5-1' });
      assert.ok(p.kind === 'PHOTO' && p.reset && p.photo.hash === 't5-2');
    }
  });

  it('no training photo: the costume picture, else the base (never a study photo)', () => {
    assert.deepEqual(
      pickTrainingPhoto([photo(1, 1), photo(6, 1)], {
        tier: TRAINING_TIER,
        seed: 's',
        hasCostume: true,
      }),
      { kind: 'COSTUME' },
    );
    assert.deepEqual(pickTrainingPhoto([photo(4, 1)], { tier: TRAINING_TIER, seed: 's' }), {
      kind: 'BASE',
    });
  });

  it('the clear image: one not seen yet; none, a training photo not shown this time, else the base', () => {
    const clear = pickTrainingPhoto([photo(6, 1, true), photo(6, 2), photo(5, 1)], {
      tier: CLEAR_TIER,
      seed: 'c',
    });
    assert.ok(clear.kind === 'PHOTO' && clear.photo.hash === 't6-2' && clear.tier === CLEAR_TIER);
    const trainings = [photo(5, 1), photo(5, 2, true), photo(5, 3)];
    for (let k = 0; k < 10; k++) {
      const p = pickTrainingPhoto(trainings, {
        tier: CLEAR_TIER,
        seed: `c|${k}`,
        shown: new Set(['t5-1', 't5-3']),
      });
      assert.ok(
        p.kind === 'PHOTO' && p.photo.hash === 't5-2' && p.tier === TRAINING_TIER && !p.reset,
      );
    }
    assert.deepEqual(
      pickTrainingPhoto(trainings, {
        tier: CLEAR_TIER,
        seed: 'c',
        shown: new Set(['t5-1', 't5-2', 't5-3']),
        hasCostume: true,
      }),
      { kind: 'BASE' },
    );
    assert.deepEqual(pickTrainingPhoto([photo(3, 1)], { tier: CLEAR_TIER, seed: 'c' }), {
      kind: 'BASE',
    });
  });
});
