'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, readJson } = require('../support/app.js');
const app = loadApp();

const theCase = readJson('capstone.json').cases[0];
const qa = theCase.questions.map((q, i) => ({ question:q.question, rubric:q.rubric, transcript:i === 1 ? '' : 'spoken answer ' + i }));

test('the grading request goes to the chat endpoint with the key only in its header', () => {
  const request = app.gradingRequest(theCase, qa, 'sk-secret');
  assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(request.headers.Authorization, 'Bearer sk-secret');
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.ok(!request.body.includes('sk-secret'));
  const body = JSON.parse(request.body);
  assert.equal(body.model, app.GRADE_MODEL);
  assert.deepEqual(body.response_format, { type:'json_object' });
  assert.deepEqual(body.messages.map(m => m.role), ['system', 'user']);
});

test('the grader sees the case, every question, rubric point and answer', () => {
  const user = app.buildGradingMessages(theCase, qa)[1].content;
  assert.ok(user.includes(theCase.title));
  qa.forEach((x, i) => {
    assert.ok(user.includes(x.question));
    x.rubric.keyPoints.forEach(k => assert.ok(user.includes(k.point)));
    assert.ok(user.includes('Answer ' + (i + 1) + ' transcript:\n' + (x.transcript || '(no answer recorded)')));
  });
});

test('a grade is read, and its rating kept between 1 and 5', () => {
  const read = o => app.parseGradingResult(JSON.stringify(o));
  assert.deepEqual(read({ rating:4, feedback:'Good', missedConcepts:['Quorums'] }), { rating:4, feedback:'Good', missedConcepts:['Quorums'] });
  assert.equal(read({ rating:99 }).rating, 5);
  assert.equal(read({ rating:0 }).rating, 1);
  assert.equal(read({ rating:'3' }).rating, 3);
  assert.deepEqual(read({ rating:2, missedConcepts:'x' }).missedConcepts, []);
  assert.ok(read({ rating:2 }).feedback.length > 0);
});

test('a grade that is not JSON is an error', () => {
  assert.throws(() => app.parseGradingResult('Sorry, I cannot do that'), /invalid JSON/);
});

test('a grade without a rating is an error, not a made-up 1', () => {
  for(const text of ['{}', 'null', '[]', '{"rating":"good"}']) assert.throws(() => app.parseGradingResult(text), /no rating/, text);
});

test('the grade is the message inside the chat reply', () => {
  assert.equal(app.gradeText('{"choices":[{"message":{"content":"{\\"rating\\":4}"}}]}'), '{"rating":4}');
  for(const reply of ['', 'x', 'null', '{}', '{"choices":[]}', '{"choices":[{"message":{"content":null}}]}'])
    assert.throws(() => app.gradeText(reply), /no grade/, reply);
});

test('the transcription request carries the recording', async () => {
  const request = app.whisperRequest(new Blob(['audio bytes']), 'sk-secret');
  assert.equal(request.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(request.headers.Authorization, 'Bearer sk-secret');
  assert.equal(request.body.get('model'), 'whisper-1');
  assert.equal(await request.body.get('file').text(), 'audio bytes');
});

test('the suggested self-rating follows the share of rubric points hit', () => {
  const cases = [[0, 0, 1], [0, 10, 1], [2, 10, 1], [3, 10, 2], [4, 10, 2], [5, 10, 3], [6, 10, 3], [7, 10, 4], [8, 10, 4], [9, 10, 5], [10, 10, 5]];
  for(const [hit, total, rating] of cases) assert.equal(app.suggestSelfRating(hit, total), rating, hit + ' of ' + total);
});

test('every rating has its label', () => {
  assert.deepEqual(app.RATING_LABELS, { 1:'fail', 2:'needs work', 3:'maybe', 4:'pass', 5:'exceptional' });
});
