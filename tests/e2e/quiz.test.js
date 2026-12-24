'use strict';
const { useBrowser, pageTest, go, readSave, answer, wrongOption, windowsOnScreen, assert } = require('../support/browser.js');
const { readChapter, rightAnswers, save, doneChapter, doneUpTo } = require('../support/app.js');
useBrowser();

const chapter1 = readChapter(1);
const singles = chapter1.questions.filter(q => q.type === 'single');
const multis = chapter1.questions.filter(q => q.type === 'multi');
const panel = (page, q) => page.locator('.q', { has:page.locator('[id="t_' + q.id + '"]') });
const row = (page, n) => page.locator('.chapter-row').nth(n - 1);

async function assertHouse(page, n, lit){
  const houses = (await windowsOnScreen(page)).filter(h => h.name === 'the chapter ' + n + ' house');
  assert.ok(houses.length > 0);
  for(const h of houses) assert.deepEqual([h.told, h.shining, h.dark], [lit, lit, 4 - lit]);
}

pageTest('a perfect attempt lights the house, opens the next chapter and survives a reload', { hash:'#/chapter/1' }, async page => {
  await answer(page, 1);
  await page.click('#check');
  const result = page.locator('#result');
  assert.match(await result.innerText(), /100%\s+12 of 12 right/);
  assert.equal(await page.locator('.q.correct').count(), 12);
  for(const q of chapter1.questions) assert.ok((await panel(page, q).innerText()).includes(q.explanation), q.id);
  await assertHouse(page, 1, 4);
  // "Next chapter" is the main button, the retake is the quiet one.
  assert.equal(await result.locator('.btn:not(.ghost)').innerText(), 'Next chapter');
  await result.getByText('Next chapter').click();
  await page.waitForSelector('h1:has-text("2. ")');
  assert.equal(await page.locator('.q').count(), 12);

  for(const reload of [false, true]){
    if(reload) await page.reload(); else await go(page, '#/');
    await page.waitForSelector('.hero');
    assert.match(await page.innerText('.count'), /1 of 12 houses fully lit/);
    assert.equal(await page.textContent('.ring text'), '1/12');
    assert.match(await page.innerText('#footcount'), /1 of 12 houses fully lit/);
    await assertHouse(page, 1, 4);
    assert.equal(await page.locator('.street [data-name="the chapter 1 house"] .smoke').count(), 1);
    assert.equal(await page.locator('.smoke').count(), 2, 'only chapter 1 has smoke, in the street and in its row');
    assert.equal(await row(page, 2).getAttribute('href'), '#/chapter/2');
    assert.equal(await row(page, 3).getAttribute('href'), null);
  }
});

pageTest('91.7% keeps the next chapter closed, with "Try again" as the main button', { hash:'#/chapter/1' }, async page => {
  await answer(page, 1, { [singles[0].id]:[wrongOption(singles[0])] });
  await page.click('#check');
  assert.match(await page.innerText('#result'), /91\.7%\s+11 of 12 right[^]*It takes 100% in one attempt/);
  assert.equal(await page.locator('#result .btn:not(.ghost)').innerText(), 'Try again');
  assert.equal(await page.getByText('Next chapter').count(), 0);
  assert.equal(await page.locator('main a[href="#/chapter/2"]').count(), 0);
  await assertHouse(page, 1, 3);
  for(const reload of [false, true]){
    if(reload) await page.reload(); else await go(page, '#/');
    await page.waitForSelector('.hero');
    assert.match(await page.innerText('.count'), /0 of 12 houses fully lit/);
    assert.equal(await page.locator('.smoke').count(), 0);
    assert.equal(await row(page, 2).getAttribute('href'), null);
    assert.match(await row(page, 2).innerText(), /Opens after chapter 1/);
    assert.match(await row(page, 1).innerText(), /Best 91\.7%/);
  }
});

/* Checks that a missed question shows its right answers, what was picked, the explanation and the section to reread. */
async function assertAnswered(page, q, picks){
  const shown = await panel(page, q).innerText();
  assert.match(shown, /Missed\./, q.id);
  assert.ok(shown.includes(q.explanation), q.id + ' explanation');
  assert.ok(shown.includes('Reread in the book: ' + q.bookRef), q.id + ' book section');
  const marks = await panel(page, q).locator('.opt').evaluateAll(list => list.map(o => o.querySelector('.mark')?.textContent.trim() || ''));
  assert.deepEqual(marks, q.options.map((_, i) => picks.includes(i)
    ? (q.answer.includes(i) ? 'Your answer, correct' : 'Your answer, not correct')
    : (q.answer.includes(i) ? 'Correct answer' : '')), q.id);
}

pageTest('a failed attempt shows the right answers, and which book section to reread for each miss', { hash:'#/chapter/1' }, async page => {
  const instead = {
    [singles[0].id]:[wrongOption(singles[0])],
    [singles[1].id]:[],
    [multis[0].id]:[multis[0].answer[0], wrongOption(multis[0])], // one right, one wrong
    [multis[1].id]:multis[1].answer.slice(1),                     // one short
    [multis[2].id]:[0, 1, 2, 3],                                  // everything
    [multis[3].id]:[]
  };
  const missed = chapter1.questions.filter(q => instead[q.id]), right = chapter1.questions.filter(q => !instead[q.id]);
  await answer(page, 1, instead);
  await page.click('#check');
  for(const reload of [false, true]){
    if(reload){ await page.reload(); await page.waitForSelector('#result'); }
    assert.equal(await page.locator('.q.wrong').count(), missed.length);
    for(const q of missed) await assertAnswered(page, q, instead[q.id]);
    for(const q of right){
      const shown = await panel(page, q).innerText();
      assert.ok(shown.includes(q.explanation) && shown.includes('Find it in the book: ' + q.bookRef), q.id);
    }
  }
  await page.click('#retake');
  await page.waitForSelector('#check');
  assert.equal(await page.locator('.explain, .mark').count(), 0, 'a new try starts without the answers');
});

pageTest('a worse retake after 100% changes nothing that was earned',
  { hash:'#/chapter/1', save:save({ 1:{ answers:rightAnswers(chapter1), checked:true, best:100, attempts:1 } }) }, async page => {
    await page.click('#retake');
    assert.equal(await page.locator('.q input:checked').count(), 0);
    await answer(page, 1, { [multis[0].id]:[wrongOption(multis[0])] });
    await page.click('#check');
    assert.match(await page.innerText('#result'), /91\.7%[^]*already finished this chapter[^]*Best score 100%\. Attempts: 2/);
    assert.doesNotMatch(await page.innerText('#result'), /It takes 100%/);
    assert.equal(await page.locator('#result .btn:not(.ghost)').innerText(), 'Try again');
    assert.equal(await page.locator('#result a.btn.ghost').innerText(), 'Next chapter');
    assert.equal(await page.locator('#result a.btn.ghost').getAttribute('href'), '#/chapter/2');
    await assertAnswered(page, multis[0], [wrongOption(multis[0])]);
    await assertHouse(page, 1, 4);
    const saved = (await readSave(page)).chapters[1];
    assert.deepEqual([saved.best, saved.attempts], [100, 2]);
    await go(page, '#/');
    assert.equal(await row(page, 2).getAttribute('href'), '#/chapter/2');
  });

pageTest('every question numbers its options 1 to 4, before and after checking', { hash:'#/chapter/1' }, async page => {
  for(const checked of [false, true]){
    if(checked){ await page.click('#check'); await page.waitForSelector('#result'); }
    for(const q of chapter1.questions) assert.deepEqual(
      await panel(page, q).locator('.opt').evaluateAll(l => l.map(o => o.querySelector('.opt-num').textContent + ' ' + o.querySelector('.opt-text').textContent)),
      q.options.map((o, i) => (i + 1) + '. ' + o), q.id);
  }
  const first = singles[0];
  await page.click('#retake');
  await page.getByRole('radio', { name:'2. ' + first.options[1], exact:true }).check();
  assert.deepEqual((await readSave(page)).chapters[1].answers[first.id], [1], 'number 2 is still saved as index 1');
});

pageTest('answers given so far are still there after a reload', { hash:'#/chapter/1' }, async page => {
  await page.check('input[name="q_' + singles[0].id + '"][value="2"]');
  await page.check('input[name="q_' + multis[0].id + '"][value="0"]');
  await page.check('input[name="q_' + multis[0].id + '"][value="3"]');
  assert.match(await page.innerText('#answered'), /2 of 12 answered/);
  await page.reload();
  await page.waitForSelector('#answered');
  assert.match(await page.innerText('#answered'), /2 of 12 answered/);
  assert.deepEqual(await page.locator('.q input:checked').evaluateAll(l => l.map(i => i.name + i.value).sort()),
    ['q_' + singles[0].id + '2', 'q_' + multis[0].id + '0', 'q_' + multis[0].id + '3'].sort());
});

pageTest('a closed chapter opened by its address shows only the way to the chapter to finish', { hash:'#/chapter/5', save:doneUpTo(2) }, async page => {
  assert.equal(await page.locator('.q, #check, .summary').count(), 0);
  assert.match(await page.innerText('main h1'), /Chapter 5 is still closed/);
  assert.equal(await page.locator('main .btn:not(.ghost)').getAttribute('href'), '#/chapter/3');
  await go(page, '#/chapter/4');
  assert.equal(await page.locator('.q').count(), 0);
  assert.equal(await page.locator('main .btn:not(.ghost)').getAttribute('href'), '#/chapter/3');
  await page.click('main .btn:not(.ghost)');
  await page.waitForSelector('.q');
  assert.equal(await page.locator('.q').count(), 12);
});

pageTest('looking at a closed chapter does not open it', { hash:'#/chapter/5' }, async page => {
  await go(page, '#/');
  assert.equal(await row(page, 5).getAttribute('href'), null);
  await go(page, '#/chapter/5');
  assert.equal(await page.locator('.q').count(), 0);
});

pageTest('a chapter begun in an older save stays open', { save:save({ 1:doneChapter(), 6:{ answers:{ 'ch6-q01':[1] }, checked:false, best:0, attempts:0 } }) }, async page => {
  const links = await page.locator('a.chapter-row').evaluateAll(l => l.map(a => a.getAttribute('href')));
  assert.deepEqual(links, ['#/chapter/1', '#/chapter/2', '#/chapter/6']);
  await go(page, '#/chapter/6');
  assert.equal(await page.locator('.q').count(), 12);
});

pageTest('a corrupt save still starts the app', { save:'garbage{{{' }, async page => {
  assert.match(await page.innerText('.count'), /0 of 12 houses fully lit/);
  assert.equal(await page.locator('a.chapter-row').count(), 1);
});

pageTest('focus follows Check to the result and Try again to the first question', { hash:'#/chapter/1' }, async page => {
  await page.check('input[name="q_' + singles[0].id + '"][value="0"]');
  await page.focus('#check');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#result');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'result');
  await page.waitForFunction(() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
  await page.focus('#retake');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#check');
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.q')), true);
  await page.waitForFunction(() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= -1 && b.top < innerHeight / 2; });
  assert.equal(await page.locator('.q input:checked').count(), 0);
  assert.deepEqual((await readSave(page)).chapters[1].answers, {});
});

pageTest('going to another screen moves focus to it and marks its tab', {}, async page => {
  await page.click('[data-tab=settings]');
  await page.waitForSelector('#apikey');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'app');
  assert.equal(await page.locator('[aria-current=page]').innerText(), 'Settings');
});

pageTest('a missing chapter file is reported and the rest still works',
  { allow:/404/, before:page => page.route('**/content/ch03.json', route => route.fulfill({ status:404 })) }, async page => {
    assert.match(await page.innerText('[role=alert]'), /content\/ch03\.json/);
    assert.equal(await page.locator('.chapter-row').count(), 11);
    await go(page, '#/chapter/3');
    assert.match(await page.innerText('[role=alert]'), /Chapter 3 is missing/);
    await go(page, '#/chapter/1');
    assert.equal(await page.locator('.q').count(), 12);
  });
