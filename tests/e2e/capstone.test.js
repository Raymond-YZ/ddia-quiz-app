'use strict';
const { useBrowser, pageTest, go, readSave, windowsOnScreen, assert } = require('../support/browser.js');
const { readChapter, readJson, rightAnswers, doneUpTo } = require('../support/app.js');
useBrowser({ args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

const cases = readJson('capstone.json').cases;
const theCase = cases[0];
const KEY = { settings:{ apiKey:'sk-test', transcription:'whisper' } };
const allDone = extra => doneUpTo(12, {}, extra);

/* Answers api.openai.com from here and keeps what was sent. reply(number of the call) gives the answer. */
function stubApi(sent, reply){
  return page => page.route('https://api.openai.com/**', route => {
    const request = route.request();
    sent.push({ url:request.url(), headers:request.headers(), body:request.postData() });
    return route.fulfill({ contentType:'application/json', headers:{ 'Access-Control-Allow-Origin':'*' }, ...reply(sent.length) });
  });
}
/* What the chat API really sends: the grade is text inside the first choice. */
const chatReply = grade => ({ status:200, body:JSON.stringify({ id:'chatcmpl-1', object:'chat.completion', model:'gpt-4o-mini',
  choices:[{ index:0, finish_reason:'stop', message:{ role:'assistant', content:JSON.stringify(grade) } }] }) });

async function typeThrough(page){
  for(let i = 0; i < 5; i++){
    await page.waitForSelector('.qmeta:has-text("Question ' + (i + 1) + ' of 5")');
    assert.equal(await page.innerText('#iquestion'), theCase.questions[i].question);
    assert.equal(await page.isDisabled('#nextq'), true, 'an answer is needed first');
    await page.fill('#transcript', 'my answer ' + (i + 1));
    await page.click('#nextq');
  }
  await page.waitForSelector('#gstage');
}

pageTest('finishing the twelfth chapter lights the chapel and opens the capstone',
  { hash:'#/chapter/12', save:doneUpTo(11, { 12:{ answers:rightAnswers(readChapter(12)), checked:false, best:0, attempts:0 } }) }, async page => {
    const chapel = async () => { const c = (await windowsOnScreen(page)).filter(h => h.name === 'the chapel'); assert.ok(c.length); return c; };
    for(const c of await chapel()) assert.deepEqual([c.told, c.shining], [0, 0]);
    await page.click('#check');
    await page.waitForSelector('#result');
    for(const c of await chapel()) assert.deepEqual([c.told, c.shining], [4, 4]);
    await page.click('#result .btn:not(.ghost)');
    await page.waitForSelector('h1:has-text("Capstone interviews")');
    assert.deepEqual(await page.locator('a.case').evaluateAll(l => l.map(a => a.getAttribute('href'))), cases.map(c => '#/interview/' + c.id));
    await go(page, '#/');
    assert.match(await page.innerText('.count'), /12 of 12 houses fully lit/);
    for(const h of await windowsOnScreen(page)) assert.deepEqual([h.told, h.shining], [4, 4], h.name);
  });

pageTest('with 11 of 12 done the capstone and its interviews stay locked',
  { hash:'#/capstone', save:doneUpTo(12, { 7:{ answers:{}, best:91.7, attempts:2 } }) }, async page => {
    assert.match(await page.innerText('main'), /Locked, 1 chapter to go/);
    assert.equal(await page.locator('a.case').count(), 0);
    await go(page, '#/interview/case-1');
    assert.equal(await page.locator('#transcript').count(), 0);
    assert.match(await page.innerText('main h1'), /locked/);
    assert.equal(await page.locator('main .btn').getAttribute('href'), '#/chapter/7');
    for(const h of (await windowsOnScreen(page)).filter(h => h.name === 'the chapel')) assert.equal(h.shining, 0);
  });

pageTest('an interview typed through and self-graded is kept in the history', { hash:'#/interview/case-1', save:allDone() }, async page => {
  await page.fill('#transcript', 'first try');
  await page.click('#nextq');
  await page.waitForSelector('.qmeta:has-text("Question 2 of 5")');
  await page.click('#backq');
  await page.waitForSelector('.qmeta:has-text("Question 1 of 5")');
  assert.equal(await page.inputValue('#transcript'), 'first try');
  await page.fill('#transcript', '');
  await typeThrough(page);

  assert.match(await page.innerText('main'), /5 of 5 questions answered/);
  const points = theCase.questions.flatMap(q => q.rubric.keyPoints);
  const boxes = page.locator('[data-sg]');
  assert.equal(await boxes.count(), points.length);
  assert.match(await page.innerText('#sgsuggest'), /1\/5 fail/);
  for(let i = 0; i < points.length; i++) await boxes.nth(i).check();
  assert.match(await page.innerText('#sgsuggest'), /5\/5 exceptional/);
  await boxes.nth(0).uncheck();
  await page.click('#sgrating [data-r="4"]');
  assert.equal(await page.locator('#sgrating [aria-pressed=true]').innerText(), '4');
  await page.fill('#sgfeedback', 'Name the <partition> key');
  await page.click('#sgsave');
  await page.waitForSelector('.score:has-text("4/5")');
  assert.ok((await page.innerText('#gstage')).includes('Name the <partition> key'));

  const [attempt, ...others] = (await readSave(page)).capstone.attempts;
  assert.equal(others.length, 0);
  assert.deepEqual([attempt.caseId, attempt.rating, attempt.method], ['case-1', 4, 'self']);
  assert.deepEqual(attempt.transcripts, [1, 2, 3, 4, 5].map(i => 'my answer ' + i));
  assert.deepEqual(attempt.missedConcepts, [points[0].point]);
  await go(page, '#/capstone');
  await page.reload();
  await page.waitForSelector('.case');
  assert.match(await page.locator('.case').first().innerText(), /4\/5 pass · \d{4}-\d\d-\d\d · self-graded[^]*Best 4\/5/);
});

const graded = [];
pageTest('the AI grader gets the answers and the key', { hash:'#/interview/case-1', save:allDone(KEY),
  before:stubApi(graded, () => chatReply({ rating:4, feedback:'Clear partitioning.', missedConcepts:[] })) }, async page => {
  await typeThrough(page);
  await page.waitForSelector('#gstage .score');
  assert.equal(graded.length, 1);
  assert.equal(graded[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(graded[0].headers.authorization, 'Bearer sk-test');
  for(let i = 1; i <= 5; i++) assert.ok(graded[0].body.includes('my answer ' + i));
});

pageTest('the AI grade shown and saved is the one the grader gave', { hash:'#/interview/case-1', save:allDone(KEY),
  before:stubApi([], () => chatReply({ rating:4, feedback:'Clear partitioning.', missedConcepts:['Hot keys'] })) }, async page => {
  await typeThrough(page);
  await page.waitForSelector('#gstage .score');
  const shown = await page.innerText('#gstage');
  assert.match(shown, /4\/5\s+pass/);
  assert.match(shown, /Clear partitioning\.[^]*Hot keys/);
  const [attempt] = (await readSave(page)).capstone.attempts;
  assert.deepEqual([attempt.rating, attempt.feedback, attempt.method], [4, 'Clear partitioning.', 'ai']);
});

const failed = [];
pageTest('a failed AI grading saves nothing and offers a retry or self-grading', { hash:'#/interview/case-1', save:allDone(KEY), allow:/status of 500/,
  before:stubApi(failed, () => ({ status:500, body:'{"error":"<b>overloaded</b>"}' })) }, async page => {
  await typeThrough(page);
  await page.waitForSelector('#gstage [role=alert]');
  assert.match(await page.innerText('#gstage'), /Grading failed[^]*500[^]*<b>overloaded<\/b>/);
  assert.deepEqual((await readSave(page)).capstone.attempts, []);
  await page.click('#retrygrade');
  await page.waitForFunction(() => document.querySelector('#retrygrade'));
  assert.equal(failed.length, 2);
  assert.equal(failed[1].body, failed[0].body, 'the answers were kept');
  await page.click('#selfgrade');
  await page.click('#sgsave');
  await page.waitForSelector('.score');
  assert.deepEqual((await readSave(page)).capstone.attempts.map(a => a.method), ['self']);
});

const badReplies = ['{"choices":[]}', JSON.stringify({ choices:[{ message:{ content:'Sorry, I cannot grade this' } }] })];
pageTest('a reply without a readable grade counts as failed and saves nothing', { hash:'#/interview/case-1', save:allDone(KEY),
  before:stubApi([], n => ({ status:200, body:badReplies[n - 1] })) }, async page => {
  await typeThrough(page);
  await page.waitForSelector('#gstage:has-text("Grader returned no grade")');
  await page.click('#retrygrade');
  await page.waitForSelector('#gstage:has-text("Grader returned invalid JSON")');
  assert.match(await page.innerText('#gstage'), /Grading failed/);
  assert.deepEqual((await readSave(page)).capstone.attempts, []);
});

pageTest('"Retry this case" starts the interview again', { hash:'#/interview/case-1', save:allDone() }, async page => {
  await typeThrough(page);
  await page.click('#sgsave');
  await page.getByText('Retry this case').click();
  await page.waitForSelector('#iquestion');
  assert.equal(await page.innerText('#iquestion'), theCase.questions[0].question);
  assert.equal(await page.inputValue('#transcript'), '');
});

/* ---- recording, with the browser's fake microphone */
const speech = () => ({ status:200, body:'{"text":"what I said"}' });
const listening = page => page.evaluate(() => window.mics.some(s => s.getTracks().some(t => t.readyState === 'live')));
function withMic(sent, options){
  return async page => {
    await stubApi(sent, speech)(page);
    await page.addInitScript(hold => {
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.mics = [];
      navigator.mediaDevices.getUserMedia = async wanted => {
        const stream = await ask(wanted);
        window.mics.push(stream);
        if(hold) await new Promise(allow => { window.allowMic = allow; });
        return stream;
      };
    }, !!(options && options.hold));
  };
}

const heard = [];
pageTest('a recorded answer is transcribed and can be edited', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic(heard) }, async page => {
  await page.click('#recbtn');
  await page.waitForSelector('#recbtn.recording');
  assert.equal(await listening(page), true);
  await page.click('#recbtn');
  await page.waitForFunction(() => document.getElementById('transcript').value === 'what I said');
  assert.equal(heard[0].url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(await listening(page), false);
  assert.equal(await page.isDisabled('#nextq'), false);
});

pageTest('leaving an interview after recording causes no error', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([]) }, async page => {
  await page.click('#recbtn');
  await page.waitForSelector('#recbtn.recording');
  await page.click('#recbtn');
  await page.waitForFunction(() => document.getElementById('transcript').value === 'what I said');
  await go(page, '#/capstone');
  await page.waitForSelector('.case');
});

pageTest('leaving while the browser asks for the microphone does not leave it on', { hash:'#/interview/case-1', save:allDone(), before:withMic([], { hold:true }) }, async page => {
  await page.click('#recbtn');
  await page.waitForFunction(() => window.allowMic);
  await go(page, '#/');
  await page.evaluate(() => window.allowMic());
  await page.waitForFunction(() => !window.mics.some(s => s.getTracks().some(t => t.readyState === 'live')), null, { timeout:1500 });
});

pageTest('going on while recording does not put the recording under the next question', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([]) }, async page => {
  await page.fill('#transcript', 'typed first');
  await page.click('#recbtn');
  await page.waitForSelector('#recbtn.recording');
  await page.click('#nextq');
  await page.waitForSelector('.qmeta:has-text("Question 2 of 5")');
  assert.equal(await listening(page), false, 'the microphone is still on, under a button that says ' + await page.innerText('#recbtn'));
  assert.equal(await page.inputValue('#transcript'), '');
});

async function recordAnd(page, button){
  await page.click('#recbtn');
  await page.waitForSelector('#recbtn.recording');
  await page.click(button);
}
const question = (page, n) => page.waitForSelector('.qmeta:has-text("Question ' + n + ' of 5")');
const transcriptIs = (page, text) => page.waitForFunction(t => document.getElementById('transcript').value === t, text);

pageTest('a recording cut short by Next or Back is filed under its own question', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([]) }, async page => {
  await page.fill('#transcript', 'typed first');
  await recordAnd(page, '#nextq');
  await question(page, 2);
  await page.waitForSelector('#toast:has-text("for question 1")');
  assert.equal(await page.inputValue('#transcript'), '');
  await recordAnd(page, '#backq');
  await question(page, 1);
  assert.equal(await listening(page), false);
  await page.waitForSelector('#toast:has-text("for question 2")');
  assert.equal(await page.inputValue('#transcript'), 'typed first\nwhat I said');
  await page.click('#nextq');
  await question(page, 2);
  await transcriptIs(page, 'what I said');
});

async function toLastQuestion(page){
  for(let i = 1; i < 5; i++){ await page.fill('#transcript', 'answer ' + i); await page.click('#nextq'); await question(page, i + 1); }
  await page.fill('#transcript', 'answer 5');
}
const lastHeard = [];
pageTest('finishing while recording grades the last recording too', { hash:'#/interview/case-1', save:allDone(KEY), before:async page => {
  await withMic([])(page);
  await stubApi(lastHeard, n => n === 1 ? speech() : chatReply({ rating:3, feedback:'Fine.' }))(page);
} }, async page => {
  await toLastQuestion(page);
  await recordAnd(page, '#nextq');
  await page.waitForSelector('#gstage .score');
  assert.equal(await listening(page), false);
  assert.equal(lastHeard.length, 2);
  assert.ok(lastHeard[1].body.includes('answer 5\\nwhat I said'));
});

pageTest('if the last recording cannot be transcribed, the question stays open once', { hash:'#/interview/case-1', save:allDone(), before:withMic([]) }, async page => {
  await toLastQuestion(page);
  await recordAnd(page, '#nextq');
  await page.waitForSelector('#recnote:has-text("Transcription failed")');
  assert.equal(await page.inputValue('#transcript'), 'answer 5');
  await page.click('#nextq');
  await page.waitForSelector('#gstage');
});

/* The transcription is answered when the test says so, with the text it gives. */
function heldSpeech(page){
  let answer;
  const held = new Promise(resolve => { answer = text => resolve(text); });
  return { answer, route:page.route('https://api.openai.com/v1/audio/**', async route => route.fulfill({ status:200, contentType:'application/json',
    headers:{ 'Access-Control-Allow-Origin':'*' }, body:JSON.stringify({ text:await held }) })) };
}

for(const meter of [true, false]) pageTest('the waveform moves while recording, ' + (meter ? 'from the microphone' : 'also without an audio meter'),
  { hash:'#/interview/case-1', save:allDone(KEY), before:async page => {
    await withMic([])(page);
    if(!meter) await page.addInitScript(() => { window.AudioContext = window.webkitAudioContext = undefined; });
  } }, async page => {
    await page.click('#recbtn');
    await page.waitForSelector('#recbtn.recording');
    const picture = () => page.evaluate(() => document.getElementById('wave').toDataURL());
    const first = await picture();
    await page.waitForFunction(before => document.getElementById('wave').toDataURL() !== before, first);
    const second = await picture();
    await page.waitForFunction(before => document.getElementById('wave').toDataURL() !== before, second);
    await page.click('#recbtn');
    await transcriptIs(page, 'what I said');
  });

pageTest('nothing can be recorded while finishing waits, and Record comes back if it fails', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([]) }, async page => {
  const later = heldSpeech(page);
  await later.route;
  await toLastQuestion(page);
  await recordAnd(page, '#nextq');
  for(const id of ['#recbtn', '#backq', '#nextq']) assert.equal(await page.isDisabled(id), true, id);
  later.answer(' ');
  await page.waitForSelector('#recnote:has-text("No speech heard")');
  for(const id of ['#recbtn', '#backq', '#nextq']) assert.equal(await page.isDisabled(id), false, id);
  assert.equal(await page.inputValue('#transcript'), 'answer 5');
});

pageTest('a microphone allowed while finishing waits is turned off', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([], { hold:true }) }, async page => {
  const later = heldSpeech(page);
  await later.route;
  await toLastQuestion(page);
  const allow = async () => { await page.waitForFunction(() => window.allowMic); await page.evaluate(() => { window.allowMic(); window.allowMic = null; }); };
  await page.click('#recbtn');
  await allow();
  await page.waitForSelector('#recbtn.recording');
  await page.click('#recbtn');
  await page.click('#recbtn');
  await page.waitForFunction(() => window.allowMic);
  await page.click('#nextq');
  await allow();
  await page.waitForFunction(() => window.mics.length === 2);
  assert.equal(await listening(page), false);
  assert.equal(await page.locator('#recbtn.recording').count(), 0);
  later.answer('');
  await page.waitForSelector('#recnote:has-text("No speech heard")');
});

pageTest('text typed while a recording is transcribed is kept', { hash:'#/interview/case-1', save:allDone(KEY), before:withMic([]) }, async page => {
  const later = heldSpeech(page);
  await later.route;
  await recordAnd(page, '#recbtn');
  await page.fill('#transcript', 'typed meanwhile');
  later.answer('what I said');
  await transcriptIs(page, 'typed meanwhile\nwhat I said');
});

pageTest('recording stops the question being read aloud', { hash:'#/interview/case-1', save:allDone(KEY), before:async page => {
  await withMic([])(page);
  await page.addInitScript(() => {
    window.said = [];
    speechSynthesis.speak = () => window.said.push('speak');
    speechSynthesis.cancel = () => window.said.push('cancel');
  });
} }, async page => {
  assert.equal(await page.evaluate(() => window.said.at(-1)), 'speak');
  await page.click('#recbtn');
  await page.waitForSelector('#recbtn.recording');
  assert.equal(await page.evaluate(() => window.said.at(-1)), 'cancel');
});
