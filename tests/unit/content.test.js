'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { APP_DIR, readJson, readChapter } = require('../support/app.js');

const text = (value, where) => assert.ok(typeof value === 'string' && value.trim() === value && value.length > 0, where);
const unique = (list, where) => assert.equal(new Set(list).size, list.length, where);

test('there are 12 chapter files and one capstone file', () => {
  const names = Array.from({ length:12 }, (_, i) => 'ch' + String(i + 1).padStart(2, '0') + '.json');
  assert.deepEqual(fs.readdirSync(path.join(APP_DIR, 'content')).sort(), ['capstone.json', ...names]);
});

for(let n = 1; n <= 12; n++) test('chapter ' + n + ' is complete', () => {
  const chapter = readChapter(n);
  assert.equal(chapter.chapter, n);
  text(chapter.title, 'title');
  text(chapter.summary.overview, 'overview');
  assert.ok(chapter.summary.sections.length >= 2);
  chapter.summary.sections.forEach(s => {
    text(s.heading, 'heading');
    assert.ok(s.takeaways.length >= 2, s.heading);
    s.takeaways.forEach(t => text(t, s.heading));
  });
  assert.equal(chapter.questions.length, 12);
  assert.equal(chapter.questions.filter(q => q.type === 'single').length, 7);
  assert.equal(chapter.questions.filter(q => q.type === 'multi').length, 5);
  chapter.questions.forEach(q => {
    for(const field of ['id', 'question', 'explanation', 'bookRef']) text(q[field], q.id + ' ' + field);
    assert.equal(q.options.length, 4, q.id);
    q.options.forEach(o => text(o, q.id));
    unique(q.options, q.id + ' has the same option twice');
    unique(q.answer, q.id + ' answers');
    assert.ok(q.answer.every(i => Number.isInteger(i) && i >= 0 && i < 4), q.id);
    // Explanations name options in words, so they stay true if options are ever added or reordered.
    assert.doesNotMatch(q.explanation, /\boptions? \d|(?<!\w)\(\d\)/i, q.id + ' numbers its options');
    assert.ok(q.type === 'single' ? q.answer.length === 1 : q.answer.length >= 2, q.id + ' answer count');
  });
});

test('question ids are unique across the app and safe to use in a selector', () => {
  const ids = [];
  for(let n = 1; n <= 12; n++) readChapter(n).questions.forEach(q => ids.push(q.id));
  unique(ids, 'question ids');
  ids.forEach(id => assert.match(id, /^[\w-]+$/));
});

test('the capstone has 4 cases of 5 questions with full rubrics', () => {
  const { cases } = readJson('capstone.json');
  assert.equal(cases.length, 4);
  unique(cases.map(c => c.id), 'case ids');
  cases.forEach(c => {
    for(const field of ['id', 'title', 'description', 'scenario']) text(c[field], c.id + ' ' + field);
    assert.equal(c.questions.length, 5, c.id);
    c.questions.forEach(q => {
      text(q.question, q.id);
      text(q.rubric.strongAnswer, q.id);
      assert.ok(q.rubric.commonMistakes.length > 0, q.id);
      assert.ok(q.rubric.keyPoints.length > 0, q.id);
      q.rubric.keyPoints.forEach(k => {
        text(k.point, q.id);
        assert.ok(k.chapters.length > 0 && k.chapters.every(n => Number.isInteger(n) && n >= 1 && n <= 12), q.id);
      });
    });
  });
});
