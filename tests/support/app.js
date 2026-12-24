'use strict';
/* Loads the app's scripts outside a browser, and builds saves to test with.
   Set DDIA_APP_DIR to test another copy of the app. */
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.resolve(process.env.DDIA_APP_DIR || path.join(__dirname, '..', '..'));
const STORE_KEY = 'ddia-quiz-app-v1';

/* The scripts are classic browser scripts, so each load gets its own stand-in for the global object. */
function loadScript(file){
  const target = {};
  const source = fs.readFileSync(path.join(APP_DIR, file), 'utf8');
  new Function('window', 'globalThis', 'localStorage', 'document', source)(undefined, target, undefined, undefined);
  return target;
}
const loadApp = () => loadScript('app.js').DDIA;
const loadVillage = () => loadScript('village.js').DDIAVillage;
const readJson = file => JSON.parse(fs.readFileSync(path.join(APP_DIR, 'content', file), 'utf8'));
const readChapter = n => readJson('ch' + String(n).padStart(2, '0') + '.json');

function rightAnswers(chapter){
  return Object.fromEntries(chapter.questions.map(q => [q.id, q.answer.slice()]));
}
/* A save whose chapters are given as { number: saved chapter }. */
function save(chapters, extra){
  return { chapters: chapters || {}, capstone:{ attempts:[] }, settings:{ apiKey:'', transcription:'whisper' }, ...extra };
}
const doneChapter = () => ({ answers:{}, checked:false, best:100, attempts:1 });
/* A save with chapters 1 to n done. */
function doneUpTo(n, more, extra){
  const chapters = {};
  for(let i = 1; i <= n; i++) chapters[i] = doneChapter();
  return save({ ...chapters, ...more }, extra);
}

module.exports = { APP_DIR, STORE_KEY, loadApp, loadVillage, readJson, readChapter, rightAnswers, save, doneChapter, doneUpTo };
