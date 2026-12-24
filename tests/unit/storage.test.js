'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, STORE_KEY, save } = require('../support/app.js');
const app = loadApp();

function backend(raw){
  const data = raw === undefined ? {} : { [STORE_KEY]:raw };
  return { data, getItem:key => key in data ? data[key] : null, setItem:(key, value) => { data[key] = String(value); } };
}
const load = value => app.loadState(backend(typeof value === 'string' ? value : JSON.stringify(value)));
const EMPTY = { chapters:{}, capstone:{ attempts:[] }, settings:{ apiKey:'', transcription:'whisper' } };

/* What the version on main writes: opening its home page saves an entry for all 12 chapters. */
function oldSave(){
  const chapters = {};
  for(let n = 1; n <= 12; n++) chapters[n] = { answers:{}, checked:false, best:0, attempts:0 };
  chapters[1] = { answers:{ 'ch1-q01':[1], 'ch1-q08':[0, 2] }, checked:true, best:100, attempts:2 };
  chapters[2] = { answers:{ 'ch2-q01':[0] }, checked:true, best:91.7, attempts:1 };
  chapters[6] = { answers:{ 'ch6-q01':[3] }, checked:false, best:0, attempts:0 };
  return { chapters, capstone:{ attempts:[{ caseId:'case-1', rating:4, feedback:'ok', missedConcepts:[], method:'self', transcripts:['a'], date:'2026-10-09T10:00:00.000Z' }] },
    settings:{ apiKey:'sk-old', transcription:'browser' } };
}

test('nothing saved gives an empty start', () => {
  assert.deepEqual(app.loadState(backend()), EMPTY);
  assert.deepEqual(app.defaultState(), EMPTY);
});

test('a save survives being written and read again, under the same key', () => {
  const store = backend();
  const state = oldSave();
  app.saveState(state, store);
  assert.deepEqual(Object.keys(store.data), [STORE_KEY]);
  assert.deepEqual(app.loadState(store), state);
});

test('a save from the older version keeps its scores, answers, history and settings', () => {
  const state = load(oldSave());
  assert.deepEqual(state, oldSave());
  assert.equal(app.chapterDone(state, 1), true);
  assert.equal(app.windowsLit(state, 2), 3);
  const open = [];
  for(let n = 1; n <= 12; n++) if(app.chapterOpen(state, n)) open.push(n);
  assert.deepEqual(open, [1, 2, 6], 'done, next, and one already begun');
});

test('a corrupt save gives an empty start instead of an error', () => {
  for(const raw of ['garbage{{{', '', '{', 'null', '42', '"text"', '[]', '[1,2]', 'true']) assert.deepEqual(load(raw), EMPTY, raw);
});

test('broken parts are repaired and the good parts are kept', () => {
  assert.deepEqual(load({}), EMPTY);
  assert.deepEqual(load({ chapters:[1], capstone:'x', settings:null }), EMPTY);
  assert.deepEqual(load({ chapters:null, capstone:{ attempts:'oops' }, settings:{ apiKey:42, transcription:'other' } }), EMPTY);
  const kept = load({ chapters:{ 1:{ best:100 } }, capstone:null, settings:{ apiKey:'sk-1' } });
  assert.equal(app.chapterDone(kept, 1), true);
  assert.equal(kept.settings.apiKey, 'sk-1');
});

test('blocked storage does not stop the app', () => {
  const blocked = { getItem(){ throw new Error('blocked'); }, setItem(){ throw new Error('full'); } };
  assert.deepEqual(app.loadState(blocked), EMPTY);
  assert.doesNotThrow(() => app.saveState(save(), blocked));
});
