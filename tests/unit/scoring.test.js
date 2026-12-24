'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, readChapter, rightAnswers } = require('../support/app.js');
const app = loadApp();

const single = { answer:[2] };
const multi = { answer:[0, 3] };

test('a single-choice question needs exactly the right option', () => {
  assert.equal(app.scoreQuestion(single, [2]), true);
  assert.equal(app.scoreQuestion(single, [1]), false);
  assert.equal(app.scoreQuestion(single, [1, 2]), false);
});

test('a multi-select question needs the whole set, in any order, with no partial credit', () => {
  assert.equal(app.scoreQuestion(multi, [0, 3]), true);
  assert.equal(app.scoreQuestion(multi, [3, 0]), true);
  assert.equal(app.scoreQuestion(multi, [0]), false);
  assert.equal(app.scoreQuestion(multi, [0, 1, 3]), false);
  assert.equal(app.scoreQuestion(multi, [1, 2]), false);
});

test('an empty, missing or odd answer is wrong and does not throw', () => {
  for(const nothing of [[], undefined, null, 'x', 7, {}]){
    assert.equal(app.scoreQuestion(single, nothing), false);
    assert.equal(app.scoreQuestion(multi, nothing), false);
  }
});

test('option order counts numerically, not as text', () => {
  assert.equal(app.scoreQuestion({ answer:[2, 10] }, [10, 2]), true);
});

test('a chapter score is the share of right answers, to one decimal', () => {
  const chapter = readChapter(1);
  const answers = rightAnswers(chapter);
  assert.deepEqual(app.gradeChapter(chapter, answers), { correct:12, total:12, pct:100 });
  const expected = [91.7, 83.3, 75, 66.7, 58.3, 50, 41.7, 33.3, 25, 16.7, 8.3, 0];
  chapter.questions.forEach((q, i) => {
    delete answers[q.id];
    assert.deepEqual(app.gradeChapter(chapter, answers), { correct:11 - i, total:12, pct:expected[i] });
  });
  assert.equal(app.gradeChapter(chapter, undefined).pct, 0);
});

test('a chapter without questions scores 0', () => {
  assert.deepEqual(app.gradeChapter({ questions:[] }, {}), { correct:0, total:0, pct:0 });
});
