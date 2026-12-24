'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, save, doneChapter, doneUpTo } = require('../support/app.js');
const app = loadApp();

const best = value => save({ 1:{ answers:{}, checked:false, best:value, attempts:1 } });

test('a chapter is done only when the best score is 100', () => {
  assert.equal(app.chapterDone(best(100), 1), true);
  for(const score of [0, 50, 91.7, 99, 99.9]) assert.equal(app.chapterDone(best(score), 1), false, String(score));
});

test('missing or odd saved scores never count as done', () => {
  assert.equal(app.chapterDone(save(), 1), false);
  for(const odd of [undefined, null, NaN, Infinity, -5, true, 'abc', '', [], [100], {}]){
    assert.equal(app.chapterDone(best(odd), 1), false, String(odd));
    assert.equal(app.windowsLit(best(odd), 1), 0, String(odd));
  }
  for(const odd of [null, 'done', 100, [], true]) assert.equal(app.chapterDone(save({ 1:odd }), 1), false, String(odd));
});

test('the old completed flag is ignored', () => {
  const state = save({ 1:{ completed:true, best:50, attempts:1 }, 2:{ completed:false, best:100, attempts:1 } });
  assert.equal(app.chapterDone(state, 1), false);
  assert.equal(app.chapterDone(state, 2), true);
});

test('a worse retake does not undo a finished chapter', () => {
  const state = save({ 1:{ answers:{ 'ch1-q01':[0] }, checked:true, best:100, attempts:4 } });
  assert.equal(app.chapterDone(state, 1), true);
  assert.equal(app.windowsLit(state, 1), 4);
  assert.equal(app.chapterOpen(state, 2), true);
});

test('one window lights for every three right answers at the best score', () => {
  const lit = { 0:0, 1:0, 2:0, 3:1, 4:1, 5:1, 6:2, 7:2, 8:2, 9:3, 10:3, 11:3, 12:4 };
  for(const [right, windows] of Object.entries(lit)){
    const rounded = Math.round(right / 12 * 1000) / 10;
    assert.equal(app.windowsLit(best(rounded), 1), windows, right + ' right, saved as ' + rounded);
    assert.equal(app.windowsLit(best(right / 12 * 100), 1), windows, right + ' right, not rounded');
  }
});

test('all four windows mean done, even at 99.9', () => {
  assert.equal(app.windowsLit(best(99.9), 1), 3);
  assert.equal(app.windowsLit(best(100), 1), 4);
});

test('on a fresh start only chapter 1 is open', () => {
  assert.equal(app.chapterOpen(save(), 1), true);
  for(let n = 2; n <= 12; n++) assert.equal(app.chapterOpen(save(), n), false, 'chapter ' + n);
});

test('finishing a chapter opens the next one and no other', () => {
  for(let n = 1; n < 12; n++){
    const state = doneUpTo(n);
    assert.equal(app.chapterOpen(state, n + 1), true, 'chapter ' + (n + 1));
    for(let later = n + 2; later <= 12; later++) assert.equal(app.chapterOpen(state, later), false, 'chapter ' + later);
  }
});

test('91.7% on a chapter leaves the next one closed', () => {
  assert.equal(app.chapterOpen(best(91.7), 2), false);
});

test('a chapter already begun stays open', () => {
  assert.equal(app.chapterOpen(save({ 5:{ answers:{}, best:0, attempts:1 } }), 5), true, 'an attempt at 0%');
  assert.equal(app.chapterOpen(save({ 5:{ answers:{ 'ch5-q01':[2] }, best:0, attempts:0 } }), 5), true, 'a saved answer');
  assert.equal(app.chapterOpen(save({ 5:{ answers:{ 'ch5-q01':[2] } } }), 6), false, 'the one after it');
});

test('an empty saved chapter does not count as begun', () => {
  for(const empty of [{ answers:{}, checked:false, best:0, attempts:0 }, { answers:{ 'ch5-q01':[] } }, { answers:null }, { answers:'x' }, null, 'x', []]){
    assert.equal(app.chapterBegun(save({ 5:empty }), 5), false, JSON.stringify(empty));
    assert.equal(app.chapterOpen(save({ 5:empty }), 5), false, JSON.stringify(empty));
  }
});

test('the count and the next chapter follow the finished ones', () => {
  assert.equal(app.doneCount(save()), 0);
  assert.equal(app.nextChapter(save()), 1);
  const gap = save({ 1:doneChapter(), 2:{ best:91.7, attempts:2 }, 3:doneChapter() });
  assert.equal(app.doneCount(gap), 2);
  assert.equal(app.doneCount(gap, 1, 2), 1);
  assert.equal(app.nextChapter(gap), 2);
  assert.equal(app.nextChapter(doneUpTo(12)), null);
});

test('the capstone opens only when all 12 are done', () => {
  const chapters = Array.from({ length:12 }, (_, i) => ({ chapter:i + 1 }));
  assert.equal(app.allChaptersDone(save()), false);
  assert.equal(app.allChaptersDone(doneUpTo(12)), true);
  assert.deepEqual(app.missingChapters(doneUpTo(12), chapters), []);
  for(let n = 1; n <= 12; n++){
    const state = doneUpTo(12, { [n]:{ answers:{}, best:91.7, attempts:3 } });
    assert.equal(app.allChaptersDone(state), false, 'without chapter ' + n);
    assert.deepEqual(app.missingChapters(state, chapters).map(c => c.chapter), [n]);
  }
});

test('the book parts cover chapters 1 to 12 once each', () => {
  assert.deepEqual(app.PARTS.map(p => [p.from, p.to]), [[1, 4], [5, 9], [10, 12]]);
});
