'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, loadVillage } = require('../support/app.js');
const village = loadVillage();

const count = (text, piece) => text.split(piece).length - 1;

test('the village and the quiz agree on four windows', () => {
  assert.equal(village.WINDOW_COUNT, 4);
  assert.equal(loadApp().WINDOWS, 4);
});

test('the number of lit windows is always a whole number from 0 to 4', () => {
  for(const [value, lit] of [[0, 0], ['0', 0], ['3', 3], [3.9, 3], [4, 4], [9, 4], [-1, 0], [undefined, 0], ['x', 0], [null, 0]])
    assert.equal(village.litCount(value), lit, String(value));
});

test('each house lights exactly the windows it is given', () => {
  for(const kind of ['cabin', 'cottage', 'chapel']) for(let lit = 0; lit <= 4; lit++){
    const svg = village.sceneryMarkup(kind, lit);
    assert.equal(count(svg, 'class="light'), 4, kind);
    assert.equal(count(svg, 'class="light on"'), lit, kind + ' ' + lit);
  }
});

test('smoke and light on the snow appear only when all four windows are lit', () => {
  for(const kind of ['cabin', 'cottage']) for(let lit = 0; lit <= 4; lit++){
    const svg = village.sceneryMarkup(kind, lit);
    assert.equal(count(svg, 'class="smoke"'), lit === 4 ? 1 : 0, kind + ' ' + lit);
    assert.equal(count(svg, 'class="snow-light"'), lit === 4 ? 1 : 0, kind + ' ' + lit);
  }
});

test('a fir has no windows', () => assert.equal(count(village.sceneryMarkup('tree', 4), 'class="light'), 0));

test('nightfall runs from 0 to 1 between its two marks and never backwards', () => {
  assert.equal(village.nightProgress(0, 500, 1500), 0);
  assert.equal(village.nightProgress(500, 500, 1500), 0);
  assert.equal(village.nightProgress(1000, 500, 1500), 0.5);
  assert.equal(village.nightProgress(1500, 500, 1500), 1);
  assert.equal(village.nightProgress(9999, 500, 1500), 1);
  let last = 0;
  for(let y = 0; y <= 2000; y += 7){
    const now = village.nightProgress(y, 500, 1500);
    assert.ok(now >= last, 'at ' + y);
    last = now;
  }
});

test('nightfall copes with marks at the same height or swapped', () => {
  for(const [start, end] of [[500, 500], [500, 100]]) for(const y of [0, 500, 501, 2000]){
    const p = village.nightProgress(y, start, end);
    assert.ok(p >= 0 && p <= 1, y + ' ' + start + ' ' + end);
  }
});

test('the sky is clear by day, has dusk before night, and ends fully dark', () => {
  assert.deepEqual(village.skyAt(0), { dusk:0, night:0 });
  const dusk = village.skyAt(0.36);
  assert.ok(dusk.dusk > 0.5 && dusk.night === 0);
  assert.equal(village.skyAt(1).night, 1);
});

test('the snowball message names what was hit', () => {
  assert.match(village.hitMessage({ kind:'cabin', name:'the chapter 3 house', lit:2 }), /chapter 3 house.*2 of 4/);
  assert.match(village.hitMessage({ kind:'cottage', lit:0 }), /a house.*0 of 4/);
  assert.match(village.hitMessage({ kind:'chapel', lit:4 }), /chapel.*lit/);
  assert.match(village.hitMessage({ kind:'chapel', lit:0 }), /chapel.*dark/);
  assert.match(village.hitMessage({ kind:'tree' }), /fir/);
  assert.match(village.hitMessage({ kind:'snow' }), /open snow/);
  assert.match(village.hitMessage(null), /Nothing in reach/);
});
