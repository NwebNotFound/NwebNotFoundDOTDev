import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog, example } from './fixtures/satchel-editor.mjs';
import { analyzeDraft, balanceZone, percentToPpm, simulate, suggestedTier, tenPrice, validateDraft } from '../src/satchel-editor/model.mjs';

const items = new Map(catalog.map(item => [item.id, item]));
test('prices round down to cents and odds accept only exact ppm precision', () => {
  assert.equal(tenPrice(40_000, 100_000), 360_000);
  assert.equal(tenPrice(100, 1), 999);
  assert.equal(percentToPpm('0,0001'), 1);
  assert.equal(percentToPpm('0.0075'), 75);
  for (const invalid of ['', '1,00001', '-1', '1e2']) assert.ok(Number.isNaN(percentToPpm(invalid)));
  assert.equal(balanceZone(.85), 'grenzwertig');
  assert.equal(balanceZone(.55), 'passt');
});

test('rejects invalid price, probability total, missing tier, rarity mismatch, excess stack, duplicates and date', () => {
  assert.deepEqual(validateDraft(example, items), []);
  const draft = structuredClone(example);
  draft.price = 0;
  draft.odds.C--;
  draft.start = '2026-02-31';
  const crown = draft.pool.find(row => row.item === 'crown');
  Object.assign(crown, { tier: 'R', quantity: 2 });
  draft.pool.push({ ...crown });
  const errors = validateDraft(draft, items).join(' ');
  for (const phrase of ['positive ganze CP', '100 %', 'Stufe mit Items', 'passt nicht', 'Gewicht und Menge', 'doppelte', 'gültiges Start-']) {
    assert.ok(errors.includes(phrase), phrase);
  }
  assert.match(validateDraft({ ...example, start: '2026-11-10' }, items).join(' '), /montags um 18:00/);
});

test('uses the tier lottery followed by weighted item odds and labels balance warnings', () => {
  const draft = structuredClone(example);
  draft.pool.find(row => row.item === 'diamond').weight = 2;
  const analysis = analyzeDraft(draft, items);
  const diamond = analysis.rows.find(row => row.item === 'diamond');
  assert.equal(diamond.chance, .03);
  assert.equal(diamond.value, 2016);
  assert.ok(Math.abs(analysis.rows.reduce((sum, row) => sum + row.chance, 0) - 1) < 1e-12);
  assert.ok(analysis.warnings.some(warning => warning.code === 'ITEM_UNDER_TIER' && warning.item === 'miner-helmet'));
  assert.equal(suggestedTier(items.get('diamond')), 'C');
  assert.equal(suggestedTier(items.get('crown')), 'SSR+');
  assert.ok(analysis.tenRatio > analysis.ratio);
  const picks = [0, 0, .35, 0, .99999, .99999];
  const draws = simulate(draft, analysis, 3, () => picks.shift());
  assert.equal(draws.distribution.C, 1);
  assert.equal(draws.distribution.UC, 1);
  assert.equal(draws.distribution['SSR+'], 1);
  assert.equal(draws.median, 64);
  assert.equal(draws.p90, 2189);
});
