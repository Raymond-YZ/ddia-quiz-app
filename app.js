/* DDIA Study: static app shell. No framework, hash routing. */
(function(){
'use strict';

/* ---------------- constants ---------------- */
var STORE_KEY = 'ddia-quiz-app-v1';
var TOTAL = 12;
/* After an attempt below 100%, keep the right answers and their explanations out of missed questions. */
var HIDE_ANSWERS = true;
var QUESTIONS_PER_CHAPTER = 12;
var WINDOWS = 4;
var PARTS = [
  { name:'Part I. Foundations of data systems', from:1, to:4 },
  { name:'Part II. Distributed data', from:5, to:9 },
  { name:'Part III. Derived data', from:10, to:12 }
];
var RATING_LABELS = {5:'exceptional', 4:'pass', 3:'maybe', 2:'needs work', 1:'fail'};
var GRADE_MODEL = 'gpt-4o-mini';

/* ---------------- storage (backend injectable for tests) ---------------- */
function memBackend(){ var m={}; return {getItem:function(k){return (k in m)?m[k]:null;}, setItem:function(k,v){m[k]=String(v);}, removeItem:function(k){delete m[k];}}; }
function browserBackend(){
  try{ localStorage.setItem('__ddia_t','1'); localStorage.removeItem('__ddia_t'); return localStorage; }
  catch(e){ return memBackend(); }
}
var _backend = (typeof localStorage !== 'undefined') ? browserBackend() : memBackend();

function defaultState(){
  return { chapters:{}, capstone:{ attempts:[] }, settings:{ apiKey:'', transcription:'whisper' } };
}
function isRecord(x){ return !!x && typeof x === 'object' && !Array.isArray(x); }
function loadState(backend){
  backend = backend || _backend;
  try{
    var raw = backend.getItem(STORE_KEY);
    if(!raw) return defaultState();
    var s = JSON.parse(raw);
    if(!isRecord(s)) return defaultState();
    if(!isRecord(s.chapters)) s.chapters = {};
    if(!isRecord(s.capstone)) s.capstone = { attempts:[] };
    if(!Array.isArray(s.capstone.attempts)) s.capstone.attempts = [];
    if(!isRecord(s.settings)) s.settings = {};
    if(typeof s.settings.apiKey !== 'string') s.settings.apiKey = '';
    if(s.settings.transcription !== 'browser') s.settings.transcription = 'whisper';
    return s;
  }catch(e){ return defaultState(); }
}
function saveState(s, backend){
  backend = backend || _backend;
  try{ backend.setItem(STORE_KEY, JSON.stringify(s)); }catch(e){ /* private mode etc. */ }
}

/* ---------------- pure quiz logic (unit-tested) ---------------- */
function normIdx(a){
  return (Array.isArray(a) ? a : []).map(Number).sort(function(x,y){return x-y;}).join(',');
}
/* selected: array of option indices. exact set match required. */
function scoreQuestion(q, selected){
  return normIdx(q.answer) === normIdx(selected);
}
function gradeChapter(chapter, answers){
  var correct = 0;
  chapter.questions.forEach(function(q){ if(scoreQuestion(q, (answers||{})[q.id])) correct++; });
  var total = chapter.questions.length;
  return { correct:correct, total:total, pct: total ? Math.round(correct/total*1000)/10 : 0 };
}
/* Progress is worked out from the saved best score and attempts, never from a flag. */
function savedChapter(state, n){
  var c = isRecord(state.chapters) ? state.chapters[String(n)] : null;
  return isRecord(c) ? c : {};
}
function savedNumber(v){
  var x = (typeof v === 'number' || typeof v === 'string') ? Number(v) : 0;
  return isFinite(x) ? Math.max(0, x) : 0;
}
function bestScore(state, n){ return Math.min(100, savedNumber(savedChapter(state, n).best)); }
function attemptCount(state, n){ return Math.floor(savedNumber(savedChapter(state, n).attempts)); }
function answeredCount(state, n){
  var a = savedChapter(state, n).answers;
  if(!isRecord(a)) return 0;
  return Object.keys(a).filter(function(id){ return Array.isArray(a[id]) && a[id].length > 0; }).length;
}
function chapterDone(state, n){ return bestScore(state, n) === 100; }
function chapterTried(state, n){ return attemptCount(state, n) > 0 || bestScore(state, n) > 0; }
function chapterBegun(state, n){ return chapterTried(state, n) || answeredCount(state, n) > 0; }
/* Work already begun is never closed off. */
function chapterOpen(state, n){ return n === 1 || chapterDone(state, n-1) || chapterBegun(state, n); }
/* One window for every three right answers at the best score; the last one only when the chapter is done. */
function windowsLit(state, n){
  if(chapterDone(state, n)) return WINDOWS;
  var right = Math.round(bestScore(state, n) / 100 * QUESTIONS_PER_CHAPTER);
  return Math.min(WINDOWS - 1, Math.floor(right * WINDOWS / QUESTIONS_PER_CHAPTER));
}
function doneCount(state, from, to){
  var done = 0;
  for(var n=(from||1);n<=(to||TOTAL);n++) if(chapterDone(state, n)) done++;
  return done;
}
/* The chapter to work on next, or null when all are done. */
function nextChapter(state){
  for(var n=1;n<=TOTAL;n++) if(!chapterDone(state, n)) return n;
  return null;
}
function allChaptersDone(state){ return nextChapter(state) === null; }
function missingChapters(state, chapters){
  return chapters.filter(function(ch){ return !chapterDone(state, ch.chapter); });
}
/* self-grade rating suggestion from fraction of rubric points hit */
function suggestSelfRating(hit, total){
  var f = total ? hit/total : 0;
  if(f >= 0.9) return 5;
  if(f >= 0.7) return 4;
  if(f >= 0.5) return 3;
  if(f >= 0.3) return 2;
  return 1;
}

/* ---------------- grading / transcription request builders ---------------- */
function buildGradingMessages(caseData, qa){
  var rubricBlock = qa.map(function(x, i){
    var r = x.rubric;
    var pts = r.keyPoints.map(function(k){
      return '- ' + k.point + ' (DDIA ch. ' + k.chapters.join(', ') + ')';
    }).join('\n');
    return 'Question ' + (i+1) + ': ' + x.question +
      '\nKey points a strong answer hits:\n' + pts +
      '\nWhat an exceptional answer looks like: ' + r.strongAnswer +
      '\nCommon mistakes: ' + r.commonMistakes.join('; ');
  }).join('\n\n');
  var transcripts = qa.map(function(x, i){
    return 'Answer ' + (i+1) + ' transcript:\n' + (x.transcript || '(no answer recorded)');
  }).join('\n\n');
  var system = 'You are a strict but fair distributed-systems interviewer grading a spoken interview ' +
    'for someone studying "Designing Data-Intensive Applications" (Kleppmann). ' +
    'Judge ONLY what is in the transcripts against the rubric key points. ' +
    'Spoken answers are informal: ignore filler words and imperfect grammar, but do not give credit for concepts never mentioned. ' +
    'Return JSON only: {"rating": <integer 1-5>, "feedback": "<2-4 sentences: what was strong, what was missed>", ' +
    '"missedConcepts": ["<short labels of key concepts never addressed>"]}. ' +
    'Rating scale: 5 = exceptional, 4 = pass, 3 = maybe passing, 2 = needs improvement, 1 = fail.';
  var user = 'Case: ' + caseData.title + '\n' + caseData.description +
    '\n\nRubric:\n' + rubricBlock +
    '\n\nCandidate\'s transcribed answers:\n' + transcripts;
  return [{role:'system', content:system}, {role:'user', content:user}];
}
function gradingRequest(caseData, qa, apiKey){
  return {
    url:'https://api.openai.com/v1/chat/completions',
    headers:{'Content-Type':'application/json', 'Authorization':'Bearer ' + apiKey},
    body: JSON.stringify({
      model: GRADE_MODEL,
      response_format: {type:'json_object'},
      temperature: 0.2,
      messages: buildGradingMessages(caseData, qa)
    })
  };
}
/* The grade is text inside the chat reply's first choice. */
function gradeText(reply){
  var o, text;
  try{ o = JSON.parse(reply); text = o.choices[0].message.content; }catch(e){}
  if(typeof text !== 'string') throw new Error('Grader returned no grade');
  return text;
}
function parseGradingResult(text){
  var o;
  try{ o = JSON.parse(text); }
  catch(e){ throw new Error('Grader returned invalid JSON'); }
  var r = parseInt(o && o.rating, 10);
  if(isNaN(r)) throw new Error('Grader returned no rating');
  r = Math.max(1, Math.min(5, r));
  return {
    rating: r,
    feedback: String(o.feedback || 'No feedback returned.'),
    missedConcepts: Array.isArray(o.missedConcepts) ? o.missedConcepts.map(String) : []
  };
}
function whisperRequest(blob, apiKey){
  var fd = new FormData();
  fd.append('file', blob, 'answer.webm');
  fd.append('model', 'whisper-1');
  return {
    url:'https://api.openai.com/v1/audio/transcriptions',
    headers:{'Authorization':'Bearer ' + apiKey},
    body: fd
  };
}

/* ---------------- app state ---------------- */
var state = loadState();
var CONTENT = { chapters:[], capstone:null, missing:[], loaded:false };

function chapterState(n){
  var k = String(n);
  if(!isRecord(state.chapters[k])) state.chapters[k] = { answers:{}, checked:false, best:0, attempts:0 };
  var c = state.chapters[k];
  if(!isRecord(c.answers)) c.answers = {};
  c.best = bestScore(state, n);
  c.attempts = attemptCount(state, n);
  return c;
}
function persist(){ saveState(state); }

function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function toast(msg){
  var t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(function(){ t.classList.remove('show'); }, 2600);
}

async function loadContent(){
  var chapters = [], missing = [];
  for(var n=1;n<=TOTAL;n++){
    var id = 'ch' + String(n).padStart(2,'0');
    try{
      var r = await fetch('content/' + id + '.json');
      if(!r.ok) throw new Error('http ' + r.status);
      chapters.push(await r.json());
    }catch(e){ missing.push('content/' + id + '.json'); }
  }
  var capstone = null;
  try{
    var rc = await fetch('content/capstone.json');
    if(!rc.ok) throw new Error('http ' + rc.status);
    capstone = await rc.json();
  }catch(e){ missing.push('content/capstone.json'); }
  chapters.sort(function(a,b){ return a.chapter - b.chapter; });
  return { chapters:chapters, capstone:capstone, missing:missing, loaded:true };
}
function getChapter(n){
  for(var i=0;i<CONTENT.chapters.length;i++) if(CONTENT.chapters[i].chapter === n) return CONTENT.chapters[i];
  return null;
}
function getCase(id){
  if(!CONTENT.capstone) return null;
  for(var i=0;i<CONTENT.capstone.cases.length;i++) if(CONTENT.capstone.cases[i].id === id) return CONTENT.capstone.cases[i];
  return null;
}
function missingBanner(){
  if(!CONTENT.missing.length) return '';
  return '<div class="solo">' + errorPanel('Missing content files',
    '<p>' + CONTENT.missing.map(function(f){ return '<code>' + esc(f) + '</code>'; }).join(' ') + '</p>' +
    '<p>Those sections will not work until the files are present.</p>') + '</div>';
}
function errorPanel(title, body){
  return '<div class="panel err" role="alert"><p class="err-title">' + CROSS + '<strong>' + esc(title) + '</strong></p>' + body + '</div>';
}

/* ---------------- icons ---------------- */
var TICK = '<svg class="icon" viewBox="0 0 22 22" aria-hidden="true"><path d="M4 11.5 9 17 18.5 5" fill="none" stroke="#2b6a43" stroke-width="3"/></svg>';
var CROSS = '<svg class="icon" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 5 17 17M17 5 5 17" fill="none" stroke="#a5392b" stroke-width="3"/></svg>';
function windowIcon(lit){
  return '<svg class="icon" viewBox="0 0 22 22" aria-hidden="true">' +
    '<path d="M2 1h18v20H2z" fill="' + (lit ? '#ffd05f' : '#33434b') + '" stroke="' + (lit ? '#8a6a3c' : '#33434b') + '" stroke-width="2"/>' +
    '<path d="M11 1v20M2 11h18" fill="none" stroke="' + (lit ? '#8a6a3c' : '#93abb3') + '" stroke-width="1.8"/></svg>';
}
function windowRow(lit){
  var icons = '';
  for(var i=0;i<WINDOWS;i++) icons += windowIcon(i < lit);
  return '<span class="windows" role="img" aria-label="' + lit + ' of ' + WINDOWS + ' windows lit">' + icons + '</span>';
}
function ring(done, total, size){
  var r = (size-11)/2, c = 2*Math.PI*r, off = c * (1 - done/total), mid = size/2;
  function circle(cls){ return '<circle class="' + cls + '" cx="' + mid + '" cy="' + mid + '" r="' + r + '"'; }
  return '<svg class="ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' +
    done + ' of ' + total + ' chapters done">' + circle('ring-track') + '/>' +
    (done ? circle('ring-done') + ' stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 ' + mid + ' ' + mid + ')"/>' : '') +
    '<text x="' + mid + '" y="' + (mid + size*0.09) + '" text-anchor="middle">' + done + '/' + total + '</text></svg>';
}

/* ---------------- scenery placement ---------------- */
/* Positions are for the 392px side street of a 1280px page and are written as percentages, so the street
   narrows with the window. Heights are measured from the top of the panel the street runs beside. */
var STREET = 392;
/* chapter: [kind, x, y, width] */
var CHAPTER_HOUSES = {
  1:['cabin',206,93,112], 2:['cottage',81,205,102], 3:['cabin',208,294,120], 4:['cottage',141,416,98],
  5:['cottage',228,89,116], 6:['cabin',97,202,106], 7:['cottage',174,291,124], 8:['cabin',54,415,100], 9:['cabin',227,510,110],
  10:['cottage',117,88,118], 11:['cabin',238,203,104], 12:['cottage',63,299,114]
};
/* One list of firs for each book part: [x, y, width] */
var PART_FIRS = [
  [[37,44,66], [25,219,78], [314,196,56], [66,426,60], [315,390,70]],
  [[80,31,80], [31,107,58], [268,178,72], [46,287,64], [203,413,58], [292,340,76], [109,504,82], [62,560,60]],
  [[25,61,74], [291,37,58], [151,198,66], [210,279,80], [288,332,60]]
];
/* Firs beside the quiz questions, repeating down the page. */
var QUIZ_FIRS = [[[55,30,82], [130,95,60]], [[283,120,70]], [[38,60,64]], [[220,40,84], [293,115,58]], [], [[74,60,72]]];

function percent(part, whole){ return (part / whole * 100).toFixed(2) + '%'; }
function scenery(kind, style, attrs){ return '<div data-scenery="' + kind + '" style="' + style + '"' + (attrs || '') + '></div>'; }
function beside(kind, x, y, width, attrs, edge){
  return scenery(kind, 'left:' + percent(x, STREET) + ';' + (edge || 'top') + ':' + y + 'px;--size:' + percent(width, STREET), attrs);
}
function standing(kind, left, width, attrs){ return scenery(kind, 'left:' + left + '%;bottom:0;--size:' + width + 'px', attrs); }
/* The same, for wide pages: the width is for a 1280px page and narrows with it. */
function onRidge(kind, left, width, attrs){ return scenery(kind, 'left:' + left + '%;bottom:0;--size:' + percent(width, 1280), attrs); }
function houseAttrs(n){ return ' data-lit="' + windowsLit(state, n) + '" data-name="the chapter ' + n + ' house"'; }
function chapelAttrs(){ return ' data-lit="' + (allChaptersDone(state) ? WINDOWS : 0) + '" data-name="the chapel"'; }
function street(items){ return '<div class="street">' + items + '</div>'; }
function firs(list, edge){
  return list.map(function(f){ return beside('tree', f[0], f[1], f[2], '', edge); }).join('');
}
function part(items, panels){ return '<section class="part">' + street(items) + '<div class="column">' + panels + '</div></section>'; }
/* Phones have no side street, so the scenery stands in a strip of its own. */
function grove(items){ return '<div class="grove">' + items + '</div>'; }

/* ---------------- drawing a screen ---------------- */
var village = null;

/* Every screen goes through here, so the village on the old one is always taken down first. */
function show(app, html){
  if(village) village.destroy();
  app.innerHTML = '<div class="stage">' + html + '</div>';
  village = globalThis.DDIAVillage.mount(app, { onHit:toast });
  document.getElementById('footcount').textContent = 'DDIA Study. ' + litHouses();
}
function litHouses(){ return doneCount(state) + ' of ' + TOTAL + ' houses fully lit.'; }
function focusOn(el){
  if(!el) return;
  if(!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll:true });
}

/* ---------------- router ---------------- */
var IV = null; // active interview session (in-memory only)

function stopInterviewMedia(){
  if(!IV) return;
  try{ if(IV.mr){ IV.mr.onstop = null; if(IV.mr.state !== 'inactive') IV.mr.stop(); } }catch(e){}
  try{ if(IV.recog) IV.recog.abort(); }catch(e){}
  endRecording();
  try{ if(typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }catch(e){}
  IV = null;
}

function setTab(name){
  var tabs = document.querySelectorAll('[data-tab]');
  for(var i=0;i<tabs.length;i++){
    var active = tabs[i].getAttribute('data-tab') === name;
    tabs[i].classList.toggle('active', active);
    if(active) tabs[i].setAttribute('aria-current', 'page'); else tabs[i].removeAttribute('aria-current');
  }
}
function router(e){
  stopInterviewMedia();
  var h = location.hash || '#/';
  var app = document.getElementById('app');
  if(h.indexOf('#/chapter/') === 0){ setTab('chapters'); renderChapter(app, parseInt(h.split('/')[2], 10) || 1); }
  else if(h.indexOf('#/interview/') === 0){ setTab('capstone'); renderInterview(app, h.split('/')[2]); }
  else if(h.indexOf('#/capstone') === 0){ setTab('capstone'); renderCapstone(app); }
  else if(h.indexOf('#/settings') === 0){ setTab('settings'); renderSettings(app); }
  else { setTab('chapters'); renderHome(app); }
  window.scrollTo(0,0);
  if(e) focusOn(app);
}

/* ---------------- home ---------------- */
function plural(n, word){ return n + ' ' + word + (n === 1 ? '' : 's'); }
function chaptersToGo(){ return plural(TOTAL - doneCount(state), 'chapter') + ' to go'; }
function scoreLine(n){
  if(chapterDone(state, n)) return 'Done · best 100%';
  if(chapterTried(state, n)) return 'Best ' + bestScore(state, n) + '%';
  return answeredCount(state, n) > 0 ? 'Started' : 'Not started';
}
function chapterLabel(n){
  var ch = getChapter(n);
  return n + '. ' + (ch ? ch.title : 'Chapter ' + n);
}

function chapterRow(ch, i, next){
  var n = ch.chapter, open = chapterOpen(state, n);
  var fresh = !chapterBegun(state, n);
  var status = open && n === next && fresh
    ? '<span class="pill">Start chapter</span>'
    : windowRow(windowsLit(state, n)) + '<span>' + (open ? scoreLine(n) : 'Opens after chapter ' + (n-1)) + '</span>';
  var tag = open ? 'a' : 'div';
  // The entrance cascade replays on every home render.
  return '<' + tag + ' class="chapter-row enter' + (open ? '' : ' closed') + '" style="animation-delay:' + (i * 40) + 'ms"' +
    (open ? ' href="#/chapter/' + n + '"' : '') + '>' +
    '<span class="row-house">' + scenery(CHAPTER_HOUSES[n][0], '--size:100%', houseAttrs(n)) + '</span>' +
    '<span class="num">' + n + '</span>' +
    '<span class="meta"><span class="title">' + esc(ch.title) + '</span>' +
    '<span class="sub">' + ch.questions.length + ' questions · ' + ch.summary.sections.length + ' sections</span></span>' +
    '<span class="status">' + status + '</span></' + tag + '>';
}

function renderHome(app){
  var done = doneCount(state), next = nextChapter(state), row = 0;
  var parts = PARTS.map(function(p, pi){
    var chapters = CONTENT.chapters.filter(function(ch){ return ch.chapter >= p.from && ch.chapter <= p.to; });
    var items = firs(PART_FIRS[pi]);
    for(var n=p.from;n<=p.to;n++){
      var h = CHAPTER_HOUSES[n];
      items += beside(h[0], h[1], h[2], h[3], houseAttrs(n));
    }
    return part(items, '<div class="panel list"><div class="list-head"><h2>' + p.name + '</h2><span class="hint">' +
      doneCount(state, p.from, p.to) + ' of ' + (p.to - p.from + 1) + ' done</span></div>' +
      chapters.map(function(ch){ return chapterRow(ch, row++, next); }).join('') + '</div>');
  }).join('');
  var begun = next && (next > 1 || chapterBegun(state, next));
  var go = next
    ? '<a class="btn" href="#/chapter/' + next + '">' + (begun ? 'Continue: ' : 'Start: ') + esc(chapterLabel(next)) + '</a>'
    : '<a class="btn" href="#/capstone">Go to the capstone</a>';
  show(app, missingBanner() +
    '<section class="hero"><div class="hero-text">' +
    '<h1>Designing <br>Data-Intensive <br>Applications</h1>' +
    '<p class="lede" data-day-ends>Chapter summaries plus a quiz per chapter. Every question points back to the section of the book it came from. ' +
    'Score 100% to open the next chapter, and finish all 12 to open the capstone interviews.</p></div>' +
    '<div class="panel count"><div class="count-top">' + ring(done, TOTAL, 104) +
    '<div><span class="count-main">' + done + ' of ' + TOTAL + ' houses fully lit</span>' +
    '<span class="hint">' + (next ? (TOTAL - done) + ' left before capstone' : 'The capstone is open') + '</span></div></div>' +
    go + '<button class="btn ghost" type="button" data-throw>Throw a snowball</button></div>' +
    '<div class="hero-firs">' + onRidge('tree', 61.8, 58) + onRidge('tree', 81.3, 62) + onRidge('tree', 85, 84) + onRidge('tree', 90.7, 70) + '</div>' +
    grove(standing('tree', 6, 60) + standing('tree', 62, 78) + standing('tree', 82, 58)) + '</section>' +
    parts + capstoneTeaser());
}
function capstoneTeaser(){
  var open = allChaptersDone(state);
  var cases = CONTENT.capstone ? CONTENT.capstone.cases : [];
  return '<div class="ridge">' + onRidge('tree', 31.2, 62) + onRidge('tree', 34.9, 82) + onRidge('tree', 67.4, 74) +
    onRidge('chapel', 73, 150, chapelAttrs()) + onRidge('tree', 84.4, 84) + onRidge('tree', 89.6, 58) + '</div>' +
    grove(standing('tree', 3, 62) + standing('chapel', 30, 104, chapelAttrs()) + standing('tree', 60, 74) + standing('tree', 80, 54)) +
    part(firs([[96,2,72], [163,7,85], [31,44,82], [250,85,64], [115,87,85], [62,192,60], [188,169,80], [289,227,58]]),
      '<div class="panel warm" data-night-by><div class="list-head"><h2 class="big-head">Capstone interviews</h2><span>' +
      (open ? 'Open' : 'Locked, ' + chaptersToGo()) + '</span></div>' +
      '<p>Five spoken questions per case, like a real interview. ' +
      (open ? 'All 12 houses are lit, and so is the chapel.' : 'The chapel lights when all 12 houses do, and the interviews open.') + '</p>' +
      '<ol class="cases">' + cases.map(function(c){ return '<li>' + esc(c.title) + '</li>'; }).join('') + '</ol>' +
      (open ? '<p><a class="btn" href="#/capstone">Go to the capstone</a></p>' : '') + '</div>');
}

/* ---------------- chapter view ---------------- */
function chapterHouse(n, x, y, width, edge){ return beside(CHAPTER_HOUSES[n][0], x, y, width, houseAttrs(n), edge); }
function chapterGrove(n){
  return grove(standing('tree', 2, 52) + standing(CHAPTER_HOUSES[n][0], 19, 104, houseAttrs(n)) + standing('tree', 48, 62) +
    (n < TOTAL ? standing(CHAPTER_HOUSES[n+1][0], 66, 84, houseAttrs(n+1)) : standing('chapel', 68, 84, chapelAttrs())));
}
function renderClosedChapter(app, n){
  var finish = chapterOpen(state, n-1) ? n-1 : nextChapter(state);
  show(app, part(chapterHouse(n, 170, 40, 132) + firs([[60,20,70], [298,75,64]]),
    '<div class="panel"><h1>Chapter ' + n + ' is still closed</h1>' +
    '<p>It opens when you score 100% on chapter ' + (n-1) + '.' +
    (finish === n-1 ? '' : ' The next one to finish is chapter ' + finish + '.') + '</p>' +
    '<div class="row"><a class="btn" href="#/chapter/' + finish + '">Go to chapter ' + finish + '</a>' +
    '<a class="btn ghost" href="#/">All chapters</a></div></div>') + chapterGrove(n));
}

/* Marks an option after a check. With `reveal` off, nothing here may say which options are right. */
function optionMark(q, picked, right, ok, reveal){
  if(ok || reveal){
    if(picked) return right ? { cls:' right', icon:TICK, text:'Your answer, correct' } : { cls:' miss', icon:CROSS, text:'Your answer, not correct' };
    return right ? { cls:' right', icon:TICK, text:'Correct answer' } : null;
  }
  if(!picked) return null;
  return q.type === 'multi' ? { cls:' picked', icon:'', text:'Your answer' } : { cls:' miss', icon:CROSS, text:'Your answer, not correct' };
}
function questionPanel(q, qi, total, sel, marked, perfect){
  var ok = marked && scoreQuestion(q, sel);
  var reveal = perfect || !HIDE_ANSWERS;
  var multi = q.type === 'multi';
  var opts = q.options.map(function(opt, oi){
    var picked = sel.indexOf(oi) >= 0;
    var mark = marked ? optionMark(q, picked, q.answer.indexOf(oi) >= 0, ok, reveal) : null;
    return '<label class="opt' + (marked ? ' fixed' : '') + (mark ? mark.cls : '') + '"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="q_' + esc(q.id) + '" value="' + oi + '"' +
      (picked ? ' checked' : '') + (marked ? ' disabled' : '') + '><span class="opt-text">' + esc(opt) + '</span>' +
      (mark ? '<span class="mark">' + mark.icon + mark.text + '</span>' : '') + '</label>';
  }).join('');
  var explain = '';
  if(marked){
    var missed = !sel.length ? 'You left this one empty.' : multi ? 'At least one choice is wrong or missing.' : '';
    explain = '<div class="explain">' + windowIcon(ok) + '<div><p><strong>' + (ok ? 'Correct.' : 'Missed.') + '</strong> ' +
      (ok || reveal ? esc(q.explanation) : missed) + '</p>' +
      '<p class="hint">' + (ok || reveal ? 'Find it in the book: ' : 'Reread in the book: ') + '<strong>' + esc(q.bookRef) + '</strong></p></div></div>';
  }
  return '<div class="panel q' + (marked ? (ok ? ' correct' : ' wrong') : '') + '" role="group" aria-labelledby="t_' + esc(q.id) + '">' +
    '<p class="qmeta">Question ' + (qi+1) + ' of ' + total + ', ' + (multi ? 'select all that apply' : 'select one') + '</p>' +
    '<h2 class="question" id="t_' + esc(q.id) + '">' + esc(q.question) + '</h2>' +
    '<div class="opts">' + opts + '</div>' + explain + '</div>';
}
function answeredLine(ch, n){
  var best = chapterTried(state, n) ? ' Best so far ' + bestScore(state, n) + '%.' : '';
  return answeredCount(state, n) + ' of ' + ch.questions.length + ' answered.' + best;
}
function afterPerfect(n){
  if(n < TOTAL) return { href:'#/chapter/' + (n+1), text:'Next chapter' };
  var next = nextChapter(state);
  return next ? { href:'#/chapter/' + next, text:'Go to chapter ' + next } : { href:'#/capstone', text:'Go to the capstone' };
}
function resultPanel(n, g){
  var perfect = g.pct === 100, finished = chapterDone(state, n), next = afterPerfect(n);
  return '<div class="panel result' + (perfect ? ' warm' : '') + '" id="result"><div>' +
    '<p class="score"><span class="big">' + g.pct + '%</span> ' + g.correct + ' of ' + g.total + ' right</p>' +
    '<p>' + (perfect ? 'Every window is lit.' : finished ? 'You already finished this chapter, and it stays finished.' : 'It takes 100% in one attempt to finish the chapter.') + '</p>' +
    '<p class="hint">' + windowRow(windowsLit(state, n)) + 'Best score ' + bestScore(state, n) + '%. Attempts: ' + attemptCount(state, n) + '.</p></div>' +
    '<div class="row"><button class="btn ghost" type="button" data-throw>Throw a snowball</button>' +
    (perfect
      ? '<button class="btn ghost" id="retake">Retake quiz</button><a class="btn" href="' + next.href + '">' + next.text + '</a>'
      : (finished ? '<a class="btn ghost" href="' + next.href + '">' + next.text + '</a>' : '') +
        '<button class="btn" id="retake">Try again</button>') + '</div></div>';
}

function renderChapter(app, n){
  if(n < 1 || n > TOTAL){
    show(app, part('', errorPanel('There is no chapter ' + n, '<p><a class="btn" href="#/">All chapters</a></p>')));
    return;
  }
  var ch = getChapter(n);
  if(!ch){
    show(app, part('', errorPanel('Chapter ' + n + ' is missing', '<p>The file <code>content/ch' +
      String(n).padStart(2,'0') + '.json</code> could not be loaded.</p><p><a class="btn" href="#/">All chapters</a></p>')));
    return;
  }
  if(!chapterOpen(state, n)){ renderClosedChapter(app, n); return; }
  var cs = chapterState(n);
  var g = gradeChapter(ch, cs.answers), marked = !!cs.checked;

  var summary = '<div class="panel bar"><a class="back" href="#/">All chapters</a><span class="status">' +
    windowRow(windowsLit(state, n)) + '<span>' + scoreLine(n) + '</span></span></div>' +
    '<div class="panel"><h1>' + ch.chapter + '. ' + esc(ch.title) + '</h1>' +
    '<p>' + esc(ch.summary.overview) + '</p>' +
    ch.summary.sections.map(function(s){
      return '<div class="summary"><h2>' + esc(s.heading) + '</h2><ul class="takeaways">' +
        s.takeaways.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>';
  var quiz = ch.questions.map(function(q, qi){
    var sel = Array.isArray(cs.answers[q.id]) ? cs.answers[q.id] : [];
    return part(firs(QUIZ_FIRS[qi % QUIZ_FIRS.length]), questionPanel(q, qi, ch.questions.length, sel, marked, g.pct === 100));
  }).join('');
  var controls = marked ? resultPanel(n, g)
    : '<div class="panel bar"><span id="answered">' + answeredLine(ch, n) + '</span><div class="row">' +
      '<button class="btn ghost" type="button" data-throw>Throw a snowball</button>' +
      '<button class="btn" id="check">Check answers</button></div></div>';
  var start = chapterHouse(n, 170, 248, 132) + (n > 1 ? chapterHouse(n-1, 63, 366, 98) : '') +
    firs([[41,223,58], [298,283,64], [149,392,54], [55,684,82], [130,748,60], [283,854,70]]);
  var end = (n < TOTAL ? chapterHouse(n+1, 174, 66, 116, 'bottom') : beside('chapel', 174, 46, 116, chapelAttrs(), 'bottom')) +
    firs([[68,46,84], [296,17,68], [32,29,56]], 'bottom');

  show(app, part(start, summary) + quiz + part(end, controls) + chapterGrove(n));

  if(!marked){
    app.querySelectorAll('input[name^="q_"]').forEach(function(inp){
      inp.addEventListener('change', function(){
        var id = inp.name.slice(2);
        var vals = [];
        app.querySelectorAll('input[name="q_' + id + '"]:checked').forEach(function(c){ vals.push(parseInt(c.value,10)); });
        chapterState(n).answers[id] = vals;
        persist();
        document.getElementById('answered').textContent = answeredLine(ch, n);
      });
    });
    document.getElementById('check').addEventListener('click', function(){
      var cst = chapterState(n);
      var g = gradeChapter(ch, cst.answers);
      cst.checked = true;
      cst.attempts++;
      if(g.pct > cst.best) cst.best = g.pct;
      persist();
      renderChapter(app, n);
      // The page above has grown, so follow the button to the result that took its place.
      var result = document.getElementById('result');
      result.scrollIntoView({ block:'center' });
      focusOn(result);
      toast('Score saved: ' + g.pct + '%');
    });
  }else{
    document.getElementById('retake').addEventListener('click', function(){
      var cst = chapterState(n);
      cst.answers = {}; cst.checked = false;
      persist();
      renderChapter(app, n);
      var first = app.querySelector('.q');
      first.scrollIntoView({ block:'start' });
      focusOn(first);
    });
  }
}

/* ---------------- capstone list ---------------- */
function capstonePart(panels){
  return part(beside('chapel', 150, 60, 150, chapelAttrs()) + firs([[72,130,78], [310,155,68], [30,220,56], [250,420,82], [70,520,66], [320,500,58]]), panels) +
    grove(standing('tree', 8, 58) + standing('chapel', 34, 96, chapelAttrs()) + standing('tree', 66, 70));
}
function savedAttempts(caseId){
  return state.capstone.attempts.filter(function(a){ return isRecord(a) && a.caseId === caseId; });
}
function renderCapstone(app){
  if(!CONTENT.capstone){
    show(app, capstonePart(errorPanel('Capstone content is missing',
      '<p>The file <code>content/capstone.json</code> could not be loaded.</p><p><a class="btn" href="#/">All chapters</a></p>')));
    return;
  }
  var locked = !allChaptersDone(state);
  var html = '<div class="panel warm"><h1>Capstone interviews</h1>' +
    '<p>Five spoken questions per case, like a real interview. Each question is read aloud and you answer by voice. When you finish, your answers are graded 1 to 5 against a rubric.</p>' +
    (locked
      ? '<p class="lock"><strong>Locked, ' + chaptersToGo() + '.</strong> The chapel lights and the interviews open when all 12 chapters are done.</p>' +
        '<p class="hint">Still to do: ' + missingChapters(state, CONTENT.chapters).map(function(ch){ return ch.chapter + '. ' + esc(ch.title); }).join(' · ') + '</p>'
      : '') + '</div>';
  html += '<div class="panel list">' + CONTENT.capstone.cases.map(function(c, i){
    var attempts = savedAttempts(c.id);
    var hist = attempts.slice(-3).reverse().map(function(a){
      return '<span class="attempt"><strong>' + savedNumber(a.rating) + '/5 ' + esc(RATING_LABELS[a.rating]||'') + '</strong> · ' +
        esc(String(a.date || '').slice(0,10)) + (a.method === 'self' ? ' · self-graded' : '') + '</span>';
    }).join('');
    var best = Math.max.apply(null, attempts.map(function(a){ return savedNumber(a.rating); }));
    var status = locked ? '<span>Locked</span>' : attempts.length ? '<span>Best ' + best + '/5</span>' : '<span class="pill">Start</span>';
    var tag = locked ? 'div' : 'a';
    return '<' + tag + ' class="chapter-row case' + (locked ? ' closed' : '') + '"' + (locked ? '' : ' href="#/interview/' + c.id + '"') + '>' +
      '<span class="num">' + (i+1) + '</span>' +
      '<span class="meta"><span class="title">' + esc(c.title) + '</span>' +
      '<span class="sub">' + esc(c.description) + '</span>' + hist + '</span>' +
      '<span class="status">' + status + '</span></' + tag + '>';
  }).join('') + '</div>';
  show(app, capstonePart(html));
}

/* ---------------- interview ---------------- */
function speak(text){
  try{
    if(typeof speechSynthesis === 'undefined') return false;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    speechSynthesis.speak(u);
    return true;
  }catch(e){ return false; }
}

function renderInterview(app, caseId){
  var c = getCase(caseId);
  if(!c){
    show(app, capstonePart(errorPanel('Unknown case', '<p><a class="btn" href="#/capstone">Back to capstone</a></p>')));
    return;
  }
  if(!allChaptersDone(state)){
    show(app, capstonePart('<div class="panel warm"><h1>The capstone is locked</h1><p>It opens when all 12 chapters are done. ' +
      chaptersToGo() + '.</p><p><a class="btn" href="#/chapter/' + nextChapter(state) + '">Go to chapter ' + nextChapter(state) + '</a></p></div>'));
    return;
  }
  IV = { caseId:caseId, qi:0, transcripts:c.questions.map(function(){ return ''; }),
         recording:false, mr:null, pending:[], finishing:false, stream:null, recog:null,
         actx:null, an:null, timerH:null, rafH:null, t0:0 };

  show(app, capstonePart(
    '<div class="panel bar"><a class="back" href="#/capstone">All cases</a></div>' +
    '<div class="panel warm"><h1>' + esc(c.title) + '</h1>' +
    '<p><strong>Interviewer:</strong> ' + esc(c.scenario) + '</p></div>' +
    '<div id="istage" class="column"></div>'));
  renderQStage(app, c);
}

function renderQStage(app, c){
  var st = document.getElementById('istage');
  var i = IV.qi, q = c.questions[i];
  var canSpeak = (typeof speechSynthesis !== 'undefined');
  st.innerHTML =
    '<div class="panel"><p class="qmeta">Question ' + (i+1) + ' of ' + c.questions.length + '</p>' +
    '<h2 class="question" id="iquestion">' + esc(q.question) + '</h2>' +
    (canSpeak ? '<div class="row"><button class="btn ghost" id="listen">Listen</button></div>' : '') +
    '</div>' +
    '<div class="panel"><h2>Your answer</h2>' +
    '<canvas id="wave"></canvas>' +
    '<div class="rec-controls">' +
    '<button class="rec-btn" id="recbtn">Record</button>' +
    '<span class="timer" id="timer">00:00</span>' +
    '<span class="hint" id="recnote" role="status">Tap Record and answer out loud.</span>' +
    '</div>' +
    '<div class="field"><label for="transcript">Transcript (edit if needed)</label>' +
    '<textarea class="transcript" id="transcript" placeholder="Your transcribed answer will appear here. You can also type your answer instead of recording."></textarea></div>' +
    '<div class="row"><span class="spacer"></span>' +
    (i > 0 ? '<button class="btn ghost" id="backq">Back</button>' : '') +
    '<button class="btn" id="nextq" disabled>' + (i === c.questions.length-1 ? 'Finish and grade' : 'Next question') + '</button></div>' +
    '</div>';

  var listenBtn = document.getElementById('listen');
  if(listenBtn) listenBtn.addEventListener('click', function(){ speak(q.question); });
  if(canSpeak) speak(q.question); // auto-ask aloud like an interviewer

  var ta = document.getElementById('transcript');
  if(IV.transcripts[i]) ta.value = IV.transcripts[i];
  ta.addEventListener('input', function(){
    IV.transcripts[i] = ta.value;
    document.getElementById('nextq').disabled = !ta.value.trim();
  });
  if(ta.value.trim()) document.getElementById('nextq').disabled = false;

  document.getElementById('recbtn').addEventListener('click', function(){
    if(IV.recording) stopRecording();
    else startRecording();
  });
  var back = document.getElementById('backq');
  if(back) back.addEventListener('click', function(){
    stopRecording();
    IV.transcripts[i] = ta.value; IV.qi--; renderQStage(app, c); showQuestion();
  });
  document.getElementById('nextq').addEventListener('click', async function(){
    stopRecording();
    IV.transcripts[i] = ta.value;
    if(i === c.questions.length-1){
      if(await transcriptsReady(this)) renderGradeStage(app, c);
    }else { IV.qi++; renderQStage(app, c); showQuestion(); }
  });
}

function showQuestion(){
  var q = document.getElementById('iquestion');
  q.parentNode.scrollIntoView({ block:'start' });
  focusOn(q);
}

function pickMime(){
  if(typeof MediaRecorder === 'undefined') return '';
  var cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for(var i=0;i<cands.length;i++){
    try{ if(MediaRecorder.isTypeSupported(cands[i])) return cands[i]; }catch(e){}
  }
  return '';
}

async function startRecording(){
  var iv = IV, i = iv.qi;
  var note = document.getElementById('recnote');
  var btn = document.getElementById('recbtn');
  var ta = document.getElementById('transcript');
  if(btn._asking || iv.finishing) return;
  btn._asking = true;
  try{
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-mic-api');
    var stream = await navigator.mediaDevices.getUserMedia({ audio:true });
    if(!btn.isConnected || iv.finishing){ // the question was left while the browser asked for the microphone
      stream.getTracks().forEach(function(t){ t.stop(); });
      return;
    }
    iv.stream = stream;
    var mime = pickMime();
    var mr = new MediaRecorder(stream, mime ? { mimeType:mime } : undefined);
    var chunks = [], live = { text:'' };
    iv.mr = mr; iv.recog = null;
    mr.ondataavailable = function(e){ if(e.data && e.data.size) chunks.push(e.data); };
    // live transcription fallback path
    if(state.settings.transcription === 'browser'){
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if(SR){
        try{
          var recog = new SR();
          recog.continuous = true; recog.interimResults = true;
          recog.onresult = function(e){
            var t = '';
            for(var i=0;i<e.results.length;i++) t += e.results[i][0].transcript;
            live.text = t;
          };
          recog.start(); iv.recog = recog;
        }catch(e){ /* fall through to whisper/manual */ }
      }
    }
    if(typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); // don't record the question being read aloud
    mr.start();
    var done = new Promise(function(resolve){
      mr.onstop = function(){
        if(iv.mr === mr) endRecording();
        resolve(onRecordingDone(iv, i, ta, new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), live));
      };
    });
    iv.pending.push(done);
    done.then(function(){ iv.pending = iv.pending.filter(function(p){ return p !== done; }); });
    iv.recording = true; iv.t0 = Date.now(); startTimer(); startWave();
    btn.textContent = 'Stop'; btn.classList.add('recording');
    if(note) note.textContent = 'Recording… tap Stop when you are done.';
  }catch(e){
    if(!btn.isConnected) return;
    endRecording();
    if(note) note.textContent = 'Microphone unavailable (' + (e && e.name ? e.name : 'error') + '). You can type your answer below instead.';
    toast('Mic unavailable. Type your answer instead.');
  }finally{ btn._asking = false; }
}

/* The microphone goes off here, at once; the text follows in onRecordingDone. */
function stopRecording(){
  if(!IV.recording) return;
  try{ if(IV.recog) IV.recog.stop(); }catch(e){}
  try{ if(IV.mr.state !== 'inactive') IV.mr.stop(); }
  catch(e){ IV.pending = []; } // no recording will come
  endRecording();
}
function endRecording(){
  IV.recording = false;
  stopTimer(); stopWave();
  if(IV.stream) IV.stream.getTracks().forEach(function(t){ t.stop(); });
  var btn = document.getElementById('recbtn');
  if(btn){ btn.textContent = 'Record'; btn.classList.remove('recording'); }
}

/* Waits for recordings still being transcribed. False if one failed, so it can be typed instead,
   or if the interview was left meanwhile. */
async function transcriptsReady(btn){
  var iv = IV, back = document.getElementById('backq'), rec = document.getElementById('recbtn');
  if(!iv.pending.length) return true;
  btn.disabled = back.disabled = rec.disabled = iv.finishing = true;
  document.getElementById('recnote').textContent = 'Transcribing your answer…';
  var results = await Promise.all(iv.pending);
  iv.finishing = false;
  if(!btn.isConnected) return false;
  btn.disabled = back.disabled = rec.disabled = false;
  return results.every(Boolean);
}

/* Files the text under question i, where it was recorded, even if the reader has moved on.
   ta is the box it was recorded from. */
async function onRecordingDone(iv, i, ta, blob, live){
  var text, failure;
  try{
    text = (await transcribe(blob, live)).trim();
    if(!text) throw new Error('No speech heard');
  }catch(err){ failure = err; }
  if(IV !== iv) return false;
  var where = ta.isConnected ? '' : ' for question ' + (i+1);
  var note = document.getElementById('recnote');
  if(failure){
    if(note && !iv.recording) note.textContent = 'Transcription failed' + where + ': ' + failure.message + '. You can type your answer instead.';
    toast('Transcription failed' + where);
    return false;
  }
  text = [iv.transcripts[i], text].filter(Boolean).join('\n');
  if(!ta.isConnected) ta = iv.qi === i ? document.getElementById('transcript') : null;
  iv.transcripts[i] = text;
  if(ta){
    ta.value = text; ta.dispatchEvent(new Event('input', {bubbles:true}));
    if(note && !iv.recording) note.textContent = 'Transcription ready. Edit it if needed, then continue.';
  }
  toast('Transcription ready' + where);
  return true;
}

async function transcribe(blob, live){
  if(state.settings.transcription === 'browser'){
    if(live.text) return live.text;
    throw new Error('browser speech recognition produced no text');
  }
  var key = (state.settings.apiKey || '').trim();
  if(!key){
    var err = new Error('No API key set. Add one in Settings, switch to browser speech recognition, or type your answer.');
    err.code = 'no-key';
    throw err;
  }
  var req = whisperRequest(blob, key);
  var res = await fetch(req.url, { method:'POST', headers:req.headers, body:req.body });
  if(!res.ok){
    var t = '';
    try{ t = await res.text(); }catch(e){}
    throw new Error('Whisper API error ' + res.status + ': ' + t.slice(0, 200));
  }
  var j = await res.json();
  return j.text || '';
}

/* waveform: analyser-driven, with animated fallback */
function waveCanvas(){
  var cv = document.getElementById('wave');
  if(!cv) return null;
  var dpr = window.devicePixelRatio || 1;
  cv.width = cv.clientWidth * dpr; cv.height = 64 * dpr;
  return { cv:cv, ctx:cv.getContext('2d'), dpr:dpr };
}
function drawBars(w, vals){
  var ctx = w.ctx, W = w.cv.width, H = w.cv.height;
  ctx.clearRect(0, 0, W, H);
  var n = vals.length, bw = W / n;
  ctx.fillStyle = '#1f5673';
  for(var i=0;i<n;i++){
    var h = Math.max(2, vals[i] * H);
    ctx.fillRect(i*bw + 1, (H-h)/2, bw - 2, h);
  }
}
function startWave(){
  var w = waveCanvas(); if(!w) return;
  try{
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC || !IV.stream) throw new Error('no-ctx');
    IV.actx = new AC();
    var src = IV.actx.createMediaStreamSource(IV.stream);
    IV.an = IV.actx.createAnalyser(); IV.an.fftSize = 256;
    src.connect(IV.an);
    var data = new Uint8Array(IV.an.frequencyBinCount);
    var tick = function(){
      if(!IV || !IV.recording) return;
      IV.an.getByteFrequencyData(data);
      var vals = [];
      for(var i=0;i<48;i++) vals.push(data[Math.floor(i*data.length/48)]/255);
      drawBars(w, vals);
      IV.rafH = requestAnimationFrame(tick);
    };
    tick();
  }catch(e){ fakeWave(w); }
}
function fakeWave(w){
  var t = 0;
  var tick = function(){
    if(!IV || !IV.recording) return;
    t += 0.25;
    var vals = [];
    for(var i=0;i<48;i++) vals.push(0.15 + 0.5*Math.abs(Math.sin(t + i*0.45)) * Math.random());
    drawBars(w, vals);
    IV.rafH = requestAnimationFrame(tick);
  };
  tick();
}
function stopWave(){ if(IV && IV.rafH) cancelAnimationFrame(IV.rafH); try{ if(IV && IV.actx) IV.actx.close(); }catch(e){} if(IV) IV.actx = null; }
function startTimer(){
  stopTimerEl();
  IV.t0 = Date.now();
  IV.timerH = setInterval(function(){
    var el = document.getElementById('timer'); if(!el) return;
    var s = Math.floor((Date.now() - IV.t0)/1000);
    el.textContent = String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
  }, 500);
}
function stopTimer(){ stopTimerEl(); }
function stopTimerEl(){ if(IV && IV.timerH){ clearInterval(IV.timerH); IV.timerH = null; } }

/* ---------------- grading stage ---------------- */
function copyText(t){
  if(navigator.clipboard && navigator.clipboard.writeText){
    return navigator.clipboard.writeText(t);
  }
  return new Promise(function(res, rej){
    try{
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if(ok) res(); else rej(new Error('copy failed'));
    }catch(e){ rej(e); }
  });
}

function renderGradeStage(app, c){
  var key = (state.settings.apiKey || '').trim();
  var qa = c.questions.map(function(q, i){
    return { question:q.question, rubric:q.rubric, transcript:(IV.transcripts[i]||'').trim() };
  });
  var answered = qa.filter(function(x){ return x.transcript.length > 0; }).length;

  show(app, capstonePart(
    '<div class="panel bar"><a class="back" href="#/capstone">All cases</a></div>' +
    '<div class="panel"><h1 id="ghead">' + esc(c.title) + ': results</h1>' +
    '<p>' + answered + ' of ' + qa.length + ' questions answered.</p>' +
    '<div class="row"><button class="btn ghost" id="exportqa">Copy answers for Hiro to grade</button>' +
    '<span id="expmsg" class="hint" role="status"></span></div></div>' +
    '<div id="gstage" class="column"></div>'));
  window.scrollTo(0,0);
  focusOn(document.getElementById('ghead'));
  var st = document.getElementById('gstage');

  document.getElementById('exportqa').addEventListener('click', function(){
    var msg = document.getElementById('expmsg');
    var text = 'DDIA capstone — please grade my answers\nCase: ' + c.title + ' (' + c.id + ')\n\n' +
      qa.map(function(x, i){
        return 'Q' + (i+1) + '. ' + x.question + '\nMy answer: ' + (x.transcript || '(no answer recorded)') + '\n';
      }).join('\n') +
      '\nGrade the whole case 1-5 against the case rubric (5 exceptional, 4 pass, 3 maybe, 2 needs work, 1 fail), with written feedback and concepts I missed.';
    copyText(text).then(function(){
      msg.textContent = 'Copied. Paste it into your chat with Hiro.';
      toast('Answers copied');
    }, function(){
      msg.textContent = 'Sorry, copying failed in this browser.';
      toast('Copy failed');
    });
  });

  if(key){
    st.innerHTML = '<div class="panel"><p role="status">Grading with the AI interviewer against the case rubric…</p></div>';
    (async function(){
      try{
        var req = gradingRequest(c, qa, key);
        var res = await fetch(req.url, { method:'POST', headers:req.headers, body:req.body });
        if(!res.ok){
          var t = ''; try{ t = await res.text(); }catch(e){}
          throw new Error('Grading API error ' + res.status + ': ' + t.slice(0, 200));
        }
        var g = parseGradingResult(gradeText(await res.text()));
        saveAttempt(c.id, {
          rating:g.rating, feedback:g.feedback, missedConcepts:g.missedConcepts,
          method:'ai', transcripts:qa.map(function(x){ return x.transcript; })
        });
        st.innerHTML = resultCard(g, null);
        toast('Graded: ' + g.rating + '/5');
      }catch(err){
        st.innerHTML = errorPanel('Grading failed', '<p>' + esc(err.message) + '</p>' +
          '<div class="row"><button class="btn ghost" id="retrygrade">Retry</button>' +
          '<button class="btn" id="selfgrade">Grade myself instead</button></div>');
        st.querySelector('#retrygrade').addEventListener('click', function(){ renderGradeStage(app, c); });
        st.querySelector('#selfgrade').addEventListener('click', function(){ renderSelfGrade(st, c, qa); });
      }
    })();
  }else{
    st.innerHTML = '<div class="panel warm"><p><strong>No API key set.</strong> ' +
      'Add one in <a href="#/settings">Settings</a> for AI grading, or grade yourself against the rubric below.</p></div>' +
      '<div id="selfwrap" class="column"></div>';
    renderSelfGrade(document.getElementById('selfwrap'), c, qa);
  }
}

function saveAttempt(caseId, attempt){
  attempt.caseId = caseId;
  attempt.date = new Date().toISOString();
  state.capstone.attempts.push(attempt);
  persist();
}

function resultCard(g, selfNote){
  var missed = (g.missedConcepts && g.missedConcepts.length)
    ? '<h2>Concepts to revisit</h2><ul class="takeaways">' +
      g.missedConcepts.map(function(m){ return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>'
    : '';
  return '<div class="panel warm"><p class="score"><span class="big">' + g.rating + '/5</span> ' + esc(RATING_LABELS[g.rating] || '') + '</p>' +
    '<p class="hint">5 exceptional · 4 pass · 3 maybe · 2 needs work · 1 fail' +
    (selfNote ? ' · ' + esc(selfNote) : '') + '</p></div>' +
    '<div class="panel"><h2>Feedback</h2><p>' + esc(g.feedback) + '</p>' + missed + '</div>' +
    '<div class="panel bar"><a class="btn ghost" href="#/capstone">Back to cases</a>' +
    '<button class="btn" data-retry>Retry this case</button></div>';
}

function renderSelfGrade(mount, c, qa){
  var all = [];
  qa.forEach(function(x, qi){
    x.rubric.keyPoints.forEach(function(kp, ki){
      all.push({ qi:qi, ki:ki, point:kp.point, chapters:kp.chapters });
    });
  });
  mount.innerHTML = '<div class="panel"><h2>Self-grade checklist</h2>' +
    '<p>Tick every rubric point your spoken answer actually hit. The app suggests a rating and you make the final call.</p>' +
    '<div id="sglist">' + all.map(function(p, i){
      return '<label class="checkline"><input type="checkbox" data-sg="' + i + '"><span>' +
        '<strong>Q' + (p.qi+1) + '.</strong> ' + esc(p.point) +
        ' <span class="hint">(ch. ' + p.chapters.join(', ') + ')</span></span></label>';
    }).join('') + '</div>' +
    '<p><strong>Suggested rating: <span id="sgsuggest">1/5</span></strong> <span class="hint">(based on points hit)</span></p>' +
    '<div class="field"><span class="label" id="sgratinghead">Your final rating</span><div class="seg" id="sgrating" role="group" aria-labelledby="sgratinghead">' +
    [1,2,3,4,5].map(function(r){ return '<button data-r="' + r + '"' + pressed(r === 1) + '>' + r + '</button>'; }).join('') +
    '</div> <span class="hint" id="sgratinglbl">fail</span></div>' +
    '<div class="field"><label for="sgfeedback">Notes to yourself (optional)</label>' +
    '<textarea class="transcript" id="sgfeedback" placeholder="What will you do differently next time?"></textarea></div>' +
    '<button class="btn" id="sgsave">Save self-grade</button></div>';

  var boxes = mount.querySelectorAll('[data-sg]');
  var chosen = 1;
  function refresh(){
    var hit = 0;
    boxes.forEach(function(b){ if(b.checked) hit++; });
    var s = suggestSelfRating(hit, all.length);
    document.getElementById('sgsuggest').textContent = s + '/5 ' + RATING_LABELS[s];
    return hit;
  }
  boxes.forEach(function(b){ b.addEventListener('change', refresh); });
  mount.querySelectorAll('#sgrating button').forEach(function(b){
    b.addEventListener('click', function(){
      press(mount.querySelectorAll('#sgrating button'), b);
      chosen = parseInt(b.getAttribute('data-r'), 10);
      document.getElementById('sgratinglbl').textContent = RATING_LABELS[chosen];
    });
  });
  refresh();
  document.getElementById('sgsave').addEventListener('click', function(){
    var hitPts = [], missPts = [];
    boxes.forEach(function(b, i){
      (b.checked ? hitPts : missPts).push(all[i].point);
    });
    var fb = document.getElementById('sgfeedback').value.trim() ||
      'Self-graded: hit ' + hitPts.length + ' of ' + all.length + ' rubric points.';
    saveAttempt(c.id, {
      rating:chosen, feedback:fb, missedConcepts:missPts,
      method:'self', transcripts:qa.map(function(x){ return x.transcript; })
    });
    mount.innerHTML = resultCard({ rating:chosen, feedback:fb, missedConcepts:missPts }, 'self-graded');
    mount.scrollIntoView({ block:'start' });
    focusOn(mount);
    toast('Attempt saved');
  });
}

/* one-of-many button groups */
function pressed(on){ return on ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'; }
function press(buttons, chosen){
  buttons.forEach(function(b){
    b.classList.toggle('on', b === chosen);
    b.setAttribute('aria-pressed', String(b === chosen));
  });
}

/* ---------------- settings ---------------- */
function renderSettings(app){
  var s = state.settings;
  show(app, part(firs([[70,60,84], [160,130,64], [285,30,70], [40,330,60], [240,400,82], [310,470,58]]),
    '<div class="panel"><h1>Settings</h1>' +
    '<div class="field"><label for="apikey">OpenAI API key</label>' +
    '<input type="password" id="apikey" value="" placeholder="' + (s.apiKey ? 'Type a new key to replace the saved one' : 'sk-…') + '" autocomplete="off">' +
    (s.apiKey ? '<p class="saved">' + TICK + 'A key is saved in this browser. It is never shown again.</p>' : '') +
    '<p class="hint">Stored <strong>only</strong> in this browser\'s local storage. It is sent only to <code>api.openai.com</code> for Whisper transcription and answer grading. Nothing else ever sees it. One key covers both jobs.</p></div>' +
    '<div class="row"><button class="btn" id="savkey">Save key</button>' +
    '<button class="btn ghost" id="testkey">Test connection</button>' +
    (s.apiKey ? '<button class="btn ghost" id="rmkey">Remove key</button>' : '') +
    '<span id="keymsg" class="hint" role="status"></span></div></div>' +
    '<div class="panel"><h2 id="trhead">Transcription method</h2>' +
    '<div class="seg" id="trseg" role="group" aria-labelledby="trhead">' +
    '<button data-t="whisper"' + pressed(s.transcription === 'whisper') + '>Whisper API</button>' +
    '<button data-t="browser"' + pressed(s.transcription === 'browser') + '>Browser speech</button></div>' +
    '<p class="hint">Whisper needs the API key above. It is the most accurate and works in every browser, including Safari on iPhone. ' +
    'Browser speech is free and needs no key, but is less accurate and unreliable on Safari and iOS. ' +
    'With no key and no working browser speech, you can always type your answers and use the self-grade checklist.</p></div>' +
    '<div class="panel"><h2>Progress</h2>' +
    '<div class="row"><button class="btn ghost" id="wipe">Clear all progress</button></div>' +
    '<p class="hint">Removes quiz answers, scores, capstone attempts and the saved API key from this browser. Content files are untouched.</p></div>') +
    grove(standing('tree', 12, 62) + standing('tree', 34, 48) + standing('tree', 74, 70)));

  document.getElementById('savkey').addEventListener('click', function(){
    var typed = document.getElementById('apikey').value.trim();
    if(typed){ state.settings.apiKey = typed; persist(); renderSettings(app); focusOn(document.getElementById('savkey')); }
    document.getElementById('keymsg').textContent = typed ? 'Saved in this browser only.' : 'Key unchanged. Type a new key to replace it.';
    toast(typed ? 'API key saved' : 'Key unchanged');
  });
  var rmkey = document.getElementById('rmkey');
  if(rmkey) rmkey.addEventListener('click', function(){
    state.settings.apiKey = ''; persist(); renderSettings(app);
    focusOn(document.getElementById('apikey'));
    toast('API key removed');
  });
  document.getElementById('testkey').addEventListener('click', async function(){
    var key = document.getElementById('apikey').value.trim() || state.settings.apiKey;
    var msg = document.getElementById('keymsg');
    if(!key){ msg.textContent = 'Enter a key first.'; return; }
    msg.textContent = 'Testing…';
    try{
      var r = await fetch('https://api.openai.com/v1/models', { headers:{'Authorization':'Bearer ' + key} });
      msg.textContent = r.ok ? 'Key works.' : 'Key rejected (HTTP ' + r.status + ').';
    }catch(e){ msg.textContent = 'Network error: ' + e.message; }
  });
  document.querySelectorAll('#trseg button').forEach(function(b){
    b.addEventListener('click', function(){
      press(document.querySelectorAll('#trseg button'), b);
      state.settings.transcription = b.getAttribute('data-t');
      persist();
      toast('Transcription: ' + state.settings.transcription);
    });
  });
  document.getElementById('wipe').addEventListener('click', function(){
    if(confirm('Clear all quiz progress and capstone attempts?')){
      state = defaultState(); persist(); toast('Progress cleared'); renderSettings(app);
      focusOn(document.getElementById('wipe'));
    }
  });
}

/* ---------------- init ---------------- */
async function init(){
  CONTENT = await loadContent();
  window.addEventListener('hashchange', router);
  document.addEventListener('click', function(e){
    if(village && e.target.closest('[data-throw]')) village.throwSnowball();
    if(e.target.closest('[data-retry]')) router(e); // the address stays the same, so start over here
  });
  router();
}
if(typeof document !== 'undefined' && typeof window !== 'undefined' && document.getElementById){
  init();
}

/* test + reuse exports */
var _root = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : {});
_root.DDIA = {
  scoreQuestion:scoreQuestion, gradeChapter:gradeChapter,
  chapterDone:chapterDone, chapterOpen:chapterOpen, chapterBegun:chapterBegun, windowsLit:windowsLit,
  bestScore:bestScore, attemptCount:attemptCount, answeredCount:answeredCount,
  doneCount:doneCount, nextChapter:nextChapter, allChaptersDone:allChaptersDone, missingChapters:missingChapters,
  suggestSelfRating:suggestSelfRating,
  buildGradingMessages:buildGradingMessages, gradingRequest:gradingRequest,
  gradeText:gradeText, parseGradingResult:parseGradingResult, whisperRequest:whisperRequest,
  loadState:loadState, saveState:saveState, defaultState:defaultState,
  HIDE_ANSWERS:HIDE_ANSWERS, WINDOWS:WINDOWS, PARTS:PARTS,
  STORE_KEY:STORE_KEY, RATING_LABELS:RATING_LABELS, GRADE_MODEL:GRADE_MODEL
};
})();
