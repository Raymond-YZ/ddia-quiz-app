'use strict';
const { useBrowser, pageTest, go, rawSave, readSave, assert } = require('../support/browser.js');
const { doneUpTo, save } = require('../support/app.js');
useBrowser();

const attempt = { caseId:'case-1', rating:3, feedback:'ok', missedConcepts:[], method:'self', transcripts:[], date:'2026-10-09T10:00:00.000Z' };
const inPage = (page, text) => page.evaluate(t => document.documentElement.outerHTML.includes(t) ||
  Array.from(document.querySelectorAll('input')).some(i => i.value.includes(t)), text);

pageTest('an API key can be saved, replaced and removed, and is never shown again', { hash:'#/settings' }, async page => {
  await page.click('#savkey');
  assert.match(await page.innerText('#keymsg'), /unchanged/);
  for(const key of ['sk-first', 'sk-second']){
    await page.fill('#apikey', '  ' + key + ' ');
    await page.click('#savkey');
    await page.waitForSelector('.saved');
    assert.equal((await readSave(page)).settings.apiKey, key);
    assert.equal(await inPage(page, key), false);
  }
  await page.reload();
  await page.waitForSelector('.saved');
  assert.equal(await inPage(page, 'sk-second'), false);
  await page.click('#rmkey');
  await page.waitForSelector('.saved', { state:'detached' });
  assert.equal((await readSave(page)).settings.apiKey, '');
});

const tested = [];
pageTest('testing the key says whether it works', { hash:'#/settings', allow:/status of 401/,
  before:page => page.route('https://api.openai.com/**', route => {
    tested.push(route.request().headers().authorization);
    return route.fulfill({ status:tested.length === 1 ? 200 : 401, body:'{}', headers:{ 'Access-Control-Allow-Origin':'*' } });
  }) }, async page => {
  await page.click('#testkey');
  assert.match(await page.innerText('#keymsg'), /Enter a key/);
  assert.equal(tested.length, 0);
  await page.fill('#apikey', 'sk-try');
  await page.click('#testkey');
  await page.waitForSelector('#keymsg:has-text("Key works")');
  await page.click('#testkey');
  await page.waitForSelector('#keymsg:has-text("401")');
  assert.deepEqual(tested, ['Bearer sk-try', 'Bearer sk-try']);
});

pageTest('the transcription choice is kept', { hash:'#/settings' }, async page => {
  await page.click('[data-t=browser]');
  await page.reload();
  await page.waitForSelector('#trseg');
  assert.equal(await page.locator('#trseg [aria-pressed=true]').innerText(), 'Browser speech');
  assert.equal((await readSave(page)).settings.transcription, 'browser');
});

const full = doneUpTo(12, {}, { capstone:{ attempts:[attempt] }, settings:{ apiKey:'sk-old', transcription:'browser' } });
pageTest('clearing progress asks first, then removes everything', { hash:'#/settings', save:full }, async page => {
  const before = await rawSave(page);
  page.once('dialog', d => d.dismiss());
  await page.click('#wipe');
  assert.equal(await rawSave(page), before);
  page.once('dialog', d => d.accept());
  await page.click('#wipe');
  await page.waitForSelector('.saved', { state:'detached' });
  assert.deepEqual(await readSave(page), save());
  await go(page, '#/');
  assert.match(await page.innerText('.count'), /0 of 12 houses fully lit/);
  assert.equal(await page.locator('a.chapter-row').count(), 1);
  await go(page, '#/capstone');
  assert.equal(await page.locator('a.case, .attempt').count(), 0);
});
