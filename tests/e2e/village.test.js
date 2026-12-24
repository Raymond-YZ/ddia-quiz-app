'use strict';
const { useBrowser, pageTest, go, rawSave, windowsOnScreen, settle, assert } = require('../support/browser.js');
const { save, doneChapter, doneUpTo } = require('../support/app.js');
useBrowser();

/* Chapter 1 fully lit, chapter 2 with 3 of 4, chapter 3 with 1, the rest dark. */
const mixed = save({ 1:doneChapter(), 2:{ answers:{ 'ch2-q01':[1] }, checked:false, best:91.7, attempts:2 }, 3:{ answers:{}, checked:false, best:33.3, attempts:1 } });
const EXPECTED = { 'the chapter 1 house':4, 'the chapter 2 house':3, 'the chapter 3 house':1 };
const message = page => page.innerText('#toast');
const clearMessage = page => page.evaluate(() => { document.getElementById('toast').textContent = ''; });
const waitForMessage = (page, text) => page.waitForFunction(t => document.getElementById('toast').textContent.includes(t), text);

async function assertWindowsTrue(page){
  const houses = await windowsOnScreen(page);
  assert.ok(houses.length > 0);
  for(const h of houses){
    const lit = EXPECTED[h.name] || 0;
    assert.deepEqual([h.told, h.shining, h.dark], [lit, lit, 4 - lit], h.name);
  }
}
/* A point on the drawing itself: the empty corners around it do not count as a hit. */
async function pointOn(page, selector){
  await page.locator(selector).first().evaluate(e => e.scrollIntoView({ block:'center' }));
  const point = await page.evaluate(s => {
    const item = document.querySelector(s), b = item.getBoundingClientRect();
    for(let down = 0.9; down > 0.1; down -= 0.05) for(let across = 0.3; across < 0.8; across += 0.05){
      const x = b.left + b.width * across, y = b.top + b.height * down, under = document.elementFromPoint(x, y);
      if(under && under.closest('[data-scenery]') === item) return { x, y };
    }
    return null;
  }, selector);
  assert.ok(point, selector + ' can be hit');
  return point;
}
const openSnow = page => page.evaluate(() => {
  for(let y = innerHeight - 20; y > 0; y -= 20) for(let x = 10; x < innerWidth - 10; x += 20){
    const under = document.elementFromPoint(x, y);
    if(under && under.closest('#app') && !under.closest('.panel, [data-scenery], a, button') && under.children.length) return { x, y };
  }
  return null;
});

for(const [name, selector, says] of [
  ['a lit house', '.street [data-name="the chapter 1 house"]', 'chapter 1 house. Windows lit: 4 of 4'],
  ['a partly lit house', '.street [data-name="the chapter 2 house"]', 'chapter 2 house. Windows lit: 3 of 4'],
  ['a dark house', '.street [data-name="the chapter 5 house"]', 'chapter 5 house. Windows lit: 0 of 4'],
  ['a fir', '.street [data-scenery=tree]', 'Snow falls off a fir'],
  ['the chapel', '.ridge [data-scenery=chapel]', 'Its windows are dark']
]) pageTest('a snowball on ' + name + ' changes no progress and leaves the windows as they were', { save:mixed }, async page => {
  const before = await rawSave(page);
  const { x, y } = await pointOn(page, selector);
  await page.mouse.click(x, y);
  await page.waitForSelector('.snowball', { state:'attached' });
  await waitForMessage(page, says);
  if(name !== 'a fir') assert.ok(await page.evaluate(s => Array.from(document.querySelectorAll(s + ' .light')).some(l => l.getAnimations().length), selector), 'the windows flicker');
  assert.ok(await page.evaluate(s => Array.from(document.querySelectorAll(s + ' [data-falling-snow]')).some(l => l.getAnimations().length), selector), 'snow falls');
  await settle(page);
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
  await page.reload();
  await page.waitForSelector('.hero');
  await assertWindowsTrue(page);
});

pageTest('hitting the same house over and over still ends in its true state', { save:mixed }, async page => {
  const before = await rawSave(page);
  const { x, y } = await pointOn(page, '.street [data-name="the chapter 2 house"]');
  for(let i = 0; i < 6; i++) await page.mouse.click(x, y);
  await page.waitForFunction(() => !document.querySelector('.snowball') && document.querySelector('.snow-bit'));
  await settle(page);
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
});

pageTest('a snowball on open snow leaves a splat that melts', { save:mixed }, async page => {
  const before = await rawSave(page);
  const { x, y } = await openSnow(page);
  await page.mouse.click(x, y);
  await waitForMessage(page, 'open snow');
  assert.equal(await page.locator('.snow-splat').count(), 1);
  await settle(page);
  assert.equal(await page.locator('.snow-splat, .snowball, .snow-bit').count(), 0);
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
});

pageTest('a click on a panel throws nothing', { save:mixed }, async page => {
  const before = await rawSave(page);
  const box = await page.locator('.panel.count').boundingBox();
  await page.mouse.click(box.x + 6, box.y + 6);
  await page.locator('.list-head h2').first().click();
  assert.equal(await page.locator('.snowball').count(), 0);
  assert.equal(await message(page), '');
  assert.equal(await rawSave(page), before);
});

pageTest('the button throws from the keyboard, at a house on screen', { save:mixed }, async page => {
  const before = await rawSave(page);
  await page.locator('.street [data-name="the chapter 2 house"]').evaluate(e => e.scrollIntoView({ block:'center' }));
  await page.evaluate(() => document.querySelector('.count [data-throw]').focus({ preventScroll:true }));
  for(const key of ['Enter', 'Space']){
    await clearMessage(page);
    await page.keyboard.press(key);
    await waitForMessage(page, 'Snow slides off the chapter');
  }
  await settle(page);
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
});

pageTest('snowballs on a quiz page change no answers', { hash:'#/chapter/2', save:mixed }, async page => {
  const before = await rawSave(page);
  const { x, y } = await pointOn(page, '.street [data-name="the chapter 1 house"]');
  await page.mouse.click(x, y);
  await waitForMessage(page, 'chapter 1 house');
  await page.evaluate(() => document.querySelector('.panel.bar [data-throw]').click());
  await settle(page);
  await assertWindowsTrue(page);
  assert.deepEqual(await page.locator('.q input:checked').evaluateAll(l => l.map(i => i.name + i.value)), ['q_ch2-q011']);
  assert.equal(await rawSave(page), before);
});

pageTest('on a phone, tapping a house in a closed row throws, and in an open row opens the chapter', { save:mixed, width:390, height:844 }, async page => {
  const before = await rawSave(page);
  let at = await pointOn(page, 'div.chapter-row [data-name="the chapter 5 house"]');
  await page.mouse.click(at.x, at.y);
  await waitForMessage(page, 'chapter 5 house');
  await settle(page);
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
  at = await pointOn(page, 'a.chapter-row [data-name="the chapter 2 house"]');
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector('.q');
  assert.equal(await page.evaluate(() => location.hash), '#/chapter/2');
});

const sky = page => page.evaluate(() => {
  const root = document.getElementById('app');
  return { dusk:Number(getComputedStyle(root, '::before').opacity), night:Number(getComputedStyle(root, '::after').opacity) };
});
const scroll = (page, y) => page.evaluate(top => {
  scrollTo({ top, behavior:'instant' });
  return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}, y);
const BOTTOM = 1e6;

for(const [width, height] of [[1280, 800], [390, 844]]){
  pageTest('at ' + width + ' night falls on the home page as it scrolls, and lifts again', { width, height }, async page => {
    assert.deepEqual(await sky(page), { dusk:0, night:0 });
    // The hero text leaves before the ground changes color.
    const lede = await page.evaluate(() => document.querySelector('.lede').getBoundingClientRect().bottom);
    await scroll(page, lede - 45);
    assert.deepEqual(await sky(page), { dusk:0, night:0 });
    const seen = [], end = await page.evaluate(() => document.body.scrollHeight - innerHeight);
    for(let i = 0; i <= 20; i++){ await scroll(page, end * i / 20); seen.push(await sky(page)); }
    assert.ok(seen.some(s => s.dusk > 0.3 && s.night === 0), 'dusk comes before night');
    assert.ok(seen.every((s, i) => !i || s.night >= seen[i - 1].night), 'it never gets lighter on the way down');
    assert.equal(seen[20].night, 1);
    assert.equal(await page.locator('.ridge .at-night, .grove .at-night').last().evaluate(e => getComputedStyle(e).opacity), '1');
    await scroll(page, 0);
    assert.deepEqual(await sky(page), { dusk:0, night:0 });
  });
}

pageTest('every other page stays in daylight, also when left from the night', { save:doneUpTo(11, { 12:{ answers:{}, best:50, attempts:1 } }) }, async page => {
  for(const hash of ['#/chapter/1', '#/chapter/12', '#/capstone', '#/interview/case-1', '#/settings']){
    await go(page, '#/');
    await scroll(page, BOTTOM);
    assert.equal((await sky(page)).night, 1);
    await go(page, hash);
    assert.deepEqual(await sky(page), { dusk:0, night:0 }, hash);
    await scroll(page, BOTTOM);
    assert.deepEqual(await sky(page), { dusk:0, night:0 }, hash + ' at the bottom');
  }
});

pageTest('with reduced motion nothing flies, moves or darkens, and snowballs still answer', { save:mixed, reducedMotion:true }, async page => {
  const before = await rawSave(page);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'the rows come in at once');
  await page.evaluate(() => {
    window.thrown = 0;
    new MutationObserver(l => l.forEach(m => { window.thrown += m.addedNodes.length; })).observe(document.querySelector('.snow-layer'), { childList:true });
  });
  const { x, y } = await pointOn(page, '.street [data-name="the chapter 2 house"]');
  await page.mouse.click(x, y);
  await waitForMessage(page, 'chapter 2 house. Windows lit: 3 of 4');
  assert.equal(await page.evaluate(() => window.thrown), 0);
  assert.equal(await page.evaluate(() => document.querySelector('#app').getAnimations({ subtree:true }).length), 0);
  await scroll(page, BOTTOM);
  assert.deepEqual(await sky(page), { dusk:0, night:0 });
  await assertWindowsTrue(page);
  assert.equal(await rawSave(page), before);
});

pageTest('the chapter rows come in one after another on every home visit', {}, async page => {
  const cascade = () => page.locator('.chapter-row').evaluateAll(l => l.map(r => { const s = getComputedStyle(r); return [s.animationName, s.animationDuration, s.animationDelay]; }));
  const wanted = Array.from({ length:12 }, (_, i) => ['row-in', '0.1s', i * 0.04]);
  for(let visit = 0; visit < 2; visit++){
    assert.deepEqual((await cascade()).map(([a, b, c]) => [a, b, parseFloat(c)]), wanted);
    await go(page, '#/settings');
    await go(page, '#/');
  }
});

pageTest('changing screens mid-throw leaves nothing behind', { save:mixed }, async page => {
  const before = JSON.parse(await rawSave(page));
  for(const hash of ['#/chapter/1', '#/', '#/chapter/2', '#/capstone', '#/', '#/chapter/9', '#/settings', '#/', '#/chapter/99', '#/']){
    await page.evaluate(() => { for(let i = 0; i < 3; i++) document.querySelector('.footer [data-throw]').click(); });
    await go(page, hash);
    assert.equal(await page.locator('.snowball, .snow-splat, .snow-bit').count(), 0, 'on arriving at ' + hash);
    assert.equal(await page.locator('.snow-layer').count(), 1);
  }
  // Without waiting for a screen at all.
  await page.evaluate(() => { for(const h of ['#/settings', '#/', '#/chapter/1', '#/capstone', '#/']){ document.querySelector('.footer [data-throw]').click(); location.hash = h; } });
  await page.waitForFunction(() => location.hash === '#/' && document.querySelector('.hero') && document.querySelectorAll('.snow-layer').length === 1);
  await settle(page);
  await assertWindowsTrue(page);
  // One click is still one snowball, so no old screen is still listening.
  const { x, y } = await pointOn(page, '.street [data-name="the chapter 1 house"]');
  await page.evaluate(() => {
    // Counts throws anywhere, also ones into a screen that is already gone.
    window.balls = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(...args){ if(this.className === 'snowball') window.balls++; return animate.apply(this, args); };
  });
  await clearMessage(page);
  await page.mouse.click(x, y);
  await waitForMessage(page, 'chapter 1 house');
  assert.equal(await page.evaluate(() => window.balls), 1);
  const now = JSON.parse(await rawSave(page));
  for(const n of [1, 2, 3]) assert.deepEqual([now.chapters[n].best, now.chapters[n].attempts], [before.chapters[n].best, before.chapters[n].attempts]);
});
