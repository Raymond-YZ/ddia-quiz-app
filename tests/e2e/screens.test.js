'use strict';
/* Every screen at three widths: fits the window, is readable, and logs no errors. */
const { useBrowser, pageTest, go, settle, assert } = require('../support/browser.js');
const { readChapter, readJson, rightAnswers, save, doneUpTo } = require('../support/app.js');
const look = require('../support/look.js');
useBrowser();

const right = rightAnswers(readChapter(2)), wrong = { ...right };
readChapter(2).questions.forEach((q, i) => { if(i % 2) wrong[q.id] = [(q.answer[0] + 1) % 4]; });
const attempts = [5, 1, 3].map(rating => ({ caseId:'case-1', rating, method:'self', date:'2026-10-09T10:00:00.000Z' }));
const key = { apiKey:'sk-test', transcription:'browser' };

const VISITS = [
  { name:'nothing done', save:save(), screens:{ '#/':'.hero', '#/chapter/1':'#check', '#/chapter/2':'h1:has-text("closed")', '#/chapter/99':'.err',
    '#/capstone':'.lock', '#/interview/case-1':'h1:has-text("locked")', '#/interview/nope':'.err', '#/settings':'#apikey' } },
  { name:'under way', save:doneUpTo(1, { 2:{ answers:wrong, checked:true, best:91.7, attempts:12 } }), screens:{ '#/':'.hero', '#/chapter/2':'#result' } },
  { name:'all done', save:doneUpTo(12, { 2:{ answers:right, checked:true, best:100, attempts:3 } }, { capstone:{ attempts }, settings:key }),
    screens:{ '#/':'.hero', '#/chapter/2':'#result.warm', '#/capstone':'a.case .attempt', '#/interview/case-1':'#transcript', '#/settings':'.saved' } }
];

async function assertLooksRight(page, where){
  await settle(page);
  const { texts, found } = await page.evaluate(look);
  assert.ok(texts > 5, where + ' has text');
  assert.deepEqual(found, [], where);
}

for(const width of [1280, 390, 360, 320]){
  for(const visit of VISITS) pageTest('at ' + width + ', ' + visit.name + ': every screen fits and is readable', { width, save:visit.save }, async page => {
    for(const [hash, landmark] of Object.entries(visit.screens)){
      await go(page, hash);
      await page.waitForSelector(landmark);
      await assertLooksRight(page, hash);
      await page.evaluate(() => scrollTo(500, 1e6));
      assert.equal(await page.evaluate(() => scrollX), 0, hash + ' does not scroll sideways');
    }
  });

  let calls = 0;
  pageTest('at ' + width + ': the interview results, self-grading and a failed grading fit and are readable', {
    width, hash:'#/interview/case-2', save:doneUpTo(12), allow:/status of 429/,
    before:page => page.route('https://api.openai.com/**', route => { calls++; return route.fulfill({ status:429, body:'x'.repeat(300), headers:{ 'Access-Control-Allow-Origin':'*' } }); })
  }, async page => {
    const finish = async () => { for(let i = 0; i < 5; i++){ await page.fill('#transcript', 'an answer'); await page.click('#nextq'); } };
    assert.equal(readJson('capstone.json').cases[1].id, 'case-2');
    await finish();
    await page.waitForSelector('#sgsave');
    await assertLooksRight(page, 'self-grading');
    await page.click('#sgsave');
    await page.waitForSelector('.score');
    await assertLooksRight(page, 'result');
    await go(page, '#/settings');
    await page.fill('#apikey', 'sk-test');
    await page.click('#savkey');
    await go(page, '#/interview/case-2');
    await finish();
    await page.waitForSelector('#gstage .err');
    assert.equal(calls, 1);
    await assertLooksRight(page, 'failed grading');
  });
}

pageTest('the page uses the Newsreader font it carries', {}, async page => {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => Array.from(document.fonts).some(f => f.family.includes('Newsreader') && f.status === 'loaded')));
  assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /^"?Newsreader/);
});

pageTest('at 320, every checked chapter keeps its marks and explanations inside their boxes', { width:320, save:doneUpTo(12) }, async page => {
  for(let n = 1; n <= 12; n++){
    await go(page, '#/chapter/' + n);
    await page.waitForSelector('.opt');
    if(await page.locator('#retake').count()) await page.click('#retake');
    for(const q of await page.locator('.q').all()) for(const i of [0, 3]) await q.locator('.opt input').nth(i).check();
    await page.click('#check');
    await page.waitForSelector('#result');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.opt, .explain')].flatMap(box => {
      const s = getComputedStyle(box), edge = box.getBoundingClientRect().right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
      return [...box.children].filter(c => c.getBoundingClientRect().right > edge + 1).map(c => c.textContent.slice(0, 40));
    })), [], 'chapter ' + n);
  }
});
