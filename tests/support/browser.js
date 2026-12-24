'use strict';
/* Browser tests: each test file gets its own server on a free port and its own browser,
   and each test a clean browser context. Nothing ever reaches the internet. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { APP_DIR, STORE_KEY, readChapter } = require('./app.js');

const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.woff2':'font/woff2' };
let server, browser, base;

/* Call once at the top of a browser test file. */
function useBrowser(options){
  before(async () => {
    server = http.createServer((request, response) => {
      const name = decodeURIComponent(request.url.split('?')[0]);
      const file = path.join(APP_DIR, name === '/' ? 'index.html' : name);
      if(!file.startsWith(APP_DIR + path.sep)) return response.writeHead(403).end();
      fs.readFile(file, (error, data) => {
        if(error) return response.writeHead(404).end();
        response.writeHead(200, { 'Content-Type':TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch(options);
  });
  after(async () => {
    if(browser) await browser.close();
    if(server){ server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  });
}

/* A test on the app's page. Options: save, hash, width, height, reducedMotion, before(page, context),
   and allow, a pattern for console errors the test causes on purpose.
   The test also fails on any console error, uncaught error, or request that leaves the machine. */
function pageTest(name, options, run){
  test(name, { timeout:45000 }, async () => {
    const saved = options.save === undefined ? [] : [{ name:STORE_KEY, value:typeof options.save === 'string' ? options.save : JSON.stringify(options.save) }];
    const context = await browser.newContext({
      viewport:{ width:options.width || 1280, height:options.height || 800 },
      reducedMotion:options.reducedMotion ? 'reduce' : 'no-preference',
      storageState:{ cookies:[], origins:[{ origin:base, localStorage:saved }] }
    });
    context.setDefaultTimeout(6000);
    try{
      const problems = [];
      await context.route(url => url.origin !== base, route => {
        problems.push('request to ' + route.request().url());
        return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => problems.push('uncaught: ' + error.message));
      page.on('console', message => {
        if(message.type() === 'error' && !(options.allow && options.allow.test(message.text()))) problems.push('console: ' + message.text());
      });
      if(options.before) await options.before(page, context);
      await page.goto(base + '/' + (options.hash || ''));
      await page.waitForSelector('#app > .stage');
      await run(page, context);
      assert.deepEqual(problems, [], 'errors on the page');
    }finally{ await context.close(); }
  });
}

/* Goes to an address inside the app and waits until its screen has replaced the old one. */
async function go(page, hash){
  if(await page.evaluate(h => location.hash === h, hash)) return;
  await page.evaluate(h => { document.querySelector('.stage').dataset.old = '1'; location.hash = h; }, hash);
  await page.waitForSelector('.stage:not([data-old])');
}
const rawSave = page => page.evaluate(key => localStorage.getItem(key), STORE_KEY);
const readSave = async page => JSON.parse(await rawSave(page));

/* Ticks an answer for every question. `instead` gives other choices for some of them, by question id. */
async function answer(page, n, instead){
  for(const q of readChapter(n).questions){
    for(const i of (instead && instead[q.id]) || q.answer) await page.check('input[name="q_' + q.id + '"][value="' + i + '"]');
  }
}
const wrongOption = q => [0, 1, 2, 3].find(i => !q.answer.includes(i));

/* The lights as they are really drawn, checked against data-lit, for every house on the page. */
function windowsOnScreen(page){
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-scenery]:not([data-scenery=tree])'), house => ({
    name:house.dataset.name, told:Number(house.dataset.lit),
    shining:Array.from(house.querySelectorAll('.light')).filter(l => getComputedStyle(l).opacity === '1').length,
    dark:Array.from(house.querySelectorAll('.light')).filter(l => getComputedStyle(l).opacity === '0').length
  })));
}
/* Jumps every running effect to its end, so tests do not wait for snow to fall. A ball that lands
   starts new effects, so this goes on until nothing moves. */
const settle = page => page.waitForFunction(() => {
  const moving = document.getAnimations().filter(a => a.playState !== 'finished');
  moving.forEach(a => a.finish());
  return !moving.length && !document.querySelector('.snowball');
});

module.exports = { useBrowser, pageTest, go, rawSave, readSave, answer, wrongOption, windowsOnScreen, settle, assert };
