/** Bulk import names and the prompt helper (docs/11 §4.2, §5.2, §8; T3-13). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TEMPLATES,
  buildPrompt,
  checkDuplicates,
  colorName,
  fillTemplate,
  matchArtFiles,
  parseArtFilename,
  teamSheet,
  type Appearance,
  type PromptInput,
} from '../../src/index.ts';

const players = [
  { id: 'P1', name: 'Sophie Martin', jersey: 12 },
  { id: 'P2', name: 'Élodie Dupré', jersey: 7 },
  { id: 'P3', name: 'Mia Martin', jersey: 3 },
  { id: 'P4', name: 'Sophie Laurent' },
];

describe('bulk import names (docs/11 §4.2)', () => {
  it('parses jersey and name forms with variants', () => {
    assert.deepEqual(parseArtFilename('12_main.png'), {
      key: { jersey: 12 },
      slot: 'MAIN',
      variant: '',
    });
    assert.deepEqual(parseArtFilename('/x/y/12_card_uniform_away.webp'), {
      key: { jersey: 12 },
      slot: 'CARD',
      variant: 'UNIFORM_AWAY',
    });
    assert.deepEqual(parseArtFilename('Elodie_Dupre_stand_smile.PNG'), {
      key: { name: 'elodiedupre' },
      slot: 'STAND',
      variant: 'SMILE',
    });
    assert.equal(parseArtFilename('portrait.png'), undefined);
    assert.equal(parseArtFilename('main.png'), undefined);
  });

  it('matches players, finds clashes, unknown players and bad variants', () => {
    const rows = matchArtFiles(
      [
        '12_main.png',
        'dupre_card.png',
        'sophie_martin_icon.png',
        'martin_main.png',
        'mia_card.png',
        '99_main.png',
        '7_card_smile.png',
        'P1_card.png',
        'sophie-martin-main.jpg',
        'notes.txt',
      ],
      players,
    );
    assert.deepEqual(
      rows.map((r) => [r.player ?? '-', r.slot ?? '-', r.status]),
      [
        ['P1', 'MAIN', 'DUPLICATE'],
        ['P2', 'CARD', 'OK'],
        ['P1', 'ICON', 'OK'],
        ['-', 'MAIN', 'NOT_FOUND'], // two Martins
        ['P3', 'CARD', 'OK'],
        ['-', 'MAIN', 'NOT_FOUND'],
        ['P2', 'CARD', 'BAD_VARIANT'], // expressions are for STAND
        ['-', 'CARD', 'NOT_FOUND'],
        ['P1', 'MAIN', 'DUPLICATE'],
        ['-', '-', 'BAD_NAME'],
      ],
    );
    // A hand correction clears the clash.
    const fixed = checkDuplicates(rows.map((r, i) => (i === 8 ? { ...r, slot: 'CARD' } : r)));
    assert.equal(fixed[0]!.status, 'OK');
    assert.equal(fixed[8]!.status, 'OK');
  });
});

const appearance: Appearance = {
  hairColor: 'DARK_BROWN',
  hairStyle: 'PONYTAIL',
  hairLength: 'LONG',
  eyeColor: 'GRAY',
  skinTone: 3,
  build: 'ATHLETIC',
  features: ['FRECKLES', 'EARRINGS'],
};
const input: PromptInput = {
  lang: 'en',
  slot: 'CARD',
  expression: 'SMILE',
  outfit: 'UNIFORM_HOME',
  teamStyle: 'clean anime illustration, soft lighting',
  uniformNote: '',
  teamName: 'Las Vegas Étoiles',
  colors: { primary: '#5b2a86', secondary: '#f2c94c' },
  age: 24,
  position: 'WR',
  jersey: 12,
  appearance,
  personality: 'LEADER',
};

describe('prompt helper (docs/11 §5.2)', () => {
  it('fills the English template', () => {
    const text = buildPrompt(DEFAULT_TEMPLATES[0]!, input);
    assert.equal(
      text,
      [
        'clean anime illustration, soft lighting',
        'adult woman, 24 years old, professional American football wide receiver,',
        'long ponytail dark brown hair, gray eyes, light skin, athletic build, freckles, small earrings,',
        'wearing Las Vegas Étoiles home uniform in purple and gold, plain purple jersey with gold trim, no logos or text, jersey number 12, no helmet,',
        'warm smile, confident, composed,',
        'upper body portrait, 3:4',
      ].join('\n'),
    );
    assert.doesNotMatch(text, /\{/);
  });

  it('fills the Japanese template and drops empty items', () => {
    const text = buildPrompt(DEFAULT_TEMPLATES[1]!, {
      ...input,
      teamStyle: '',
      jersey: undefined,
      personality: undefined,
      appearance: { ...appearance, features: [] },
      slot: 'STAND',
    });
    assert.match(text, /^成人女性、24歳、プロのアメリカンフットボール選手（ワイドレシーバー）、/);
    assert.match(
      text,
      /ロングのポニーテール、ダークブラウンの髪、グレーの目、明るい色の肌、引き締まった体型、\n/,
    );
    assert.doesNotMatch(text, /背番号|、、/);
    assert.match(text, /膝上の立ちポーズ、単色の背景$/);
  });

  it('always states an adult woman of 20 or more (docs/11 §8)', () => {
    const young = buildPrompt(DEFAULT_TEMPLATES[0]!, { ...input, age: 19 });
    assert.match(young, /adult woman, 20 years old/);
    // The young club's players (ADR-010) are 20 and say so.
    assert.match(buildPrompt(DEFAULT_TEMPLATES[0]!, { ...input, age: 20 }), /adult woman, 20 years old/);
    const bare = fillTemplate(
      '{hair_color} hair, {framing}',
      { hair_color: 'red', framing: 'x' },
      'en',
    );
    assert.equal(bare, 'adult woman, 20 years old,\nred hair, x');
    const ja = fillTemplate('{hair_color}の髪', { hair_color: '赤', age: '30' }, 'ja');
    assert.equal(ja, '成人女性、30歳、\n赤の髪');
  });

  it('names colours and writes the team sheet', () => {
    assert.equal(colorName('#5B2A86', 'en'), 'purple');
    assert.equal(colorName('#101830', 'ja'), 'ネイビー');
    const sheet = teamSheet(
      { teamName: 'Las Vegas Étoiles', colors: input.colors, teamStyle: '', uniformNote: '' },
      'ja',
    );
    assert.match(sheet, /メインカラー：紫 \(#5b2a86\)/);
    assert.match(sheet, /成人女性/);
  });
});
