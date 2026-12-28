// Unit tests: controleren de rekenkern (js/logic.js) en het standaardschema (js/plan.js).
// Uitvoeren:  npm test     (of: node --test tests/)
//
// Elke test() beschrijft één verwachting. assert.equal(a, b) faalt als a niet gelijk is aan b.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  e1rm, topReps, lowReps, increment, isReady, progression,
  movingAverage, weeklyRate, weeksToGoal, compareText, buildSteps, weekStart, slug,
} from '../js/logic.js';
import { DEFAULT_PLAN, DEFAULT_REFS } from '../js/plan.js';

test('geschatte max volgens Epley', () => {
  assert.equal(e1rm(100, 0), 100);
  assert.equal(e1rm(60, 30), 120);
  assert.equal(e1rm(null, 10), 0);
});

test('reps lezen uit tekst', () => {
  assert.equal(topReps('8-12'), 12);
  assert.equal(lowReps('8-12'), 8);
  assert.equal(topReps('10 per been'), 10);
  assert.equal(topReps('10-12 min'), 12);
  assert.equal(topReps(''), 0);
});

test('stap om zwaarder te gaan', () => {
  assert.equal(increment(57), 2.5);
  assert.equal(increment(12), 1);
});

test('klaar om zwaarder te gaan: alleen als alle sets op max', () => {
  const x = { s: 3, r: '8-12' };
  assert.equal(isReady(x, [[60, 12], [60, 12], [60, 12]]), true);
  assert.equal(isReady(x, [[60, 12], [60, 11], [60, 12]]), false);
  assert.equal(isReady(x, [[60, 12], [60, 12]]), false, 'te weinig sets');
  assert.equal(isReady({ ...x, c: true }, [[0, 12], [0, 12], [0, 12]]), false, 'cardio telt niet');
});

test('voorstel voor vandaag', () => {
  const x = { s: 3, r: '8-12' };
  assert.deepEqual(progression(x, [[60, 12], [60, 12], [60, 12]], 0), [62.5, 8, true]);
  assert.deepEqual(progression(x, [[60, 12], [60, 10], [60, 9]], 1), [60, 10, false]);
  assert.deepEqual(progression({ s: 2, r: '10-15' }, [[12, 15], [12, 15]], 1), [13, 10, true]);
  assert.equal(progression(x, [], 0), null);
  // een set die vorige keer niet bestond: neem de laatste set
  assert.deepEqual(progression(x, [[60, 10]], 2), [60, 10, false]);
});

test('lopend gemiddelde over 7 dagen', () => {
  const pts = [{ x: '2026-12-01', y: 100 }, { x: '2026-12-03', y: 98 }, { x: '2026-12-10', y: 96 }];
  const avg = movingAverage(pts);
  assert.equal(avg[0].y, 100);
  assert.equal(avg[1].y, 99);
  assert.equal(avg[2].y, 96, 'meting van 1 dec valt buiten het venster');
});

test('tempo per week', () => {
  // elke week 0,5 kg lichter
  const pts = [0, 1, 2, 3].map(w => ({ x: `2026-12-${String(1 + w * 7).padStart(2, '0')}`, y: 100 - w * 0.5 }));
  assert.equal(weeklyRate(pts), -0.5);
  assert.equal(weeklyRate(pts.slice(0, 2)), null, 'te weinig metingen');
});

test('weken tot je doel', () => {
  assert.equal(weeksToGoal(100, 90, -0.5), 20);
  assert.equal(weeksToGoal(89, 90, -0.5), 0);
  assert.equal(weeksToGoal(100, 90, 0.2), null, 'verkeerde richting');
});

test('vergelijking op het afsluitscherm', () => {
  assert.equal(compareText(30), '');
  assert.match(compareText(250), /piano/);
  assert.match(compareText(9576), /1,9 olifanten/);
});

test('supersets worden één stap', () => {
  const xs = [{}, { g: 'a' }, { g: 'a' }, {}, { g: 'b' }];
  assert.deepEqual(buildSteps(xs), [[0], [1, 2], [3], [4]]);
});

test('week begint op maandag', () => {
  assert.equal(weekStart('2026-12-28'), '2026-12-28'); // maandag
  assert.equal(weekStart('2027-01-03'), '2026-12-28'); // zondag
});

test('slug voor vervangers', () => {
  assert.equal(slug('Leg Press, smalle stand'), 'leg-press-smalle-stand');
  assert.equal(slug('Écarté'), 'ecarte');
});

test('standaardschema is in orde', () => {
  const ids = DEFAULT_PLAN.days.flatMap(d => d.x.map(x => x.id));
  assert.equal(new Set(ids).size, ids.length, 'elke oefening heeft een unieke id');
  for (const d of DEFAULT_PLAN.days) for (const x of d.x) {
    assert.ok(x.s >= 1 && x.r, `${x.id} heeft sets en reps`);
    assert.ok(DEFAULT_REFS[x.id], `${x.id} is gekoppeld aan de bibliotheek`);
  }
  // elke superset bestaat uit opeenvolgende oefeningen
  for (const d of DEFAULT_PLAN.days) for (const st of buildSteps(d.x)) {
    const g = d.x[st[0]].g;
    if (g) assert.equal(d.x.filter(x => x.g === g).length, st.length, `superset ${g} staat aaneen`);
  }
});

test('schema-sjablonen zijn geldig', () => {
  const tpl = JSON.parse(readFileSync(new URL('../supabase/templates.json', import.meta.url)));
  assert.ok(tpl.length >= 5);
  for (const t of tpl) {
    assert.ok(t.id && t.name && t.days.length, `${t.id} heeft dagen`);
    for (const d of t.days) for (const x of d.x) assert.ok(x.ref && x.s >= 1 && x.r, `${t.id}/${d.name}: ${x.ref}`);
  }
});
