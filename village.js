/* DDIA Study: the snowy village. Draws the scenery, brings nightfall on scroll and throws snowballs.
   Knows nothing about progress: each house says how many of its windows are lit in data-lit. */
(function(){
'use strict';

/* ---------------- palettes ---------------- */
var TREE = {
  day:   { lit:'#7d9f90', shaded:'#557a6c', snow:'#fff', shadedSnow:'#cfdcde' },
  night: { lit:'#2f6460', shaded:'#1b4041', snow:'#dfe9e6', shadedSnow:'#9dbab8' }
};
var HOUSES = {
  cabin: {
    day:   { wall:'#c9a08b', shaded:'#a57f6c', roof:'#6d4c47', snow:'#fff', glass:'#3f4f57' },
    night: { wall:'#47706f', shaded:'#305456', roof:'#143133', snow:'#eef4f2', glass:'#0f2628' }
  },
  cottage: {
    day:   { wall:'#93abb3', shaded:'#738d97', roof:'#43545c', snow:'#fff', glass:'#33434b' },
    night: { wall:'#666a6e', shaded:'#494f55', roof:'#1c2c30', snow:'#eef4f2', glass:'#0f2628' }
  },
  chapel: {
    day:   { wall:'#d3bda6', shaded:'#b39b83', roof:'#6d4c47', snow:'#fff', glass:'#3f4f57' },
    night: { wall:'#567c7a', shaded:'#38605f', roof:'#143133', snow:'#eef4f2', glass:'#0f2628' }
  }
};
var GROUND = {
  day:   { land:'#e6ecea', field:'#d3dfda', contour:'#c2d0cd', track:'#f8faf9' },
  night: { land:'#19403f', field:'#1f494b', contour:'#2f6061', track:'#2a5a5b' }
};
var WINDOW_LIGHT = '#ffd05f';
var WINDOW_COUNT = 4;
var VIEW_BOX = { tree:'0 0 120 200', cabin:'0 0 150 130', cottage:'0 0 150 130', chapel:'0 -14 130 184' };
var FLIGHT_MS = 480;

/* ---------------- pure helpers (loadable in Node) ---------------- */
function clamp(v){ return Math.min(1, Math.max(0, v)); }

/* How far through nightfall a scroll position is, in 50 steps so the map isn't repainted on every pixel. */
function nightProgress(scrollY, start, end){
  return Math.round(clamp((scrollY - start) / Math.max(1, end - start)) * 50) / 50;
}
/* Opacity of the rose dusk and of the green night over the day picture. */
function skyAt(progress){
  var fade = clamp((progress - 0.36) / 0.36);
  return { dusk: Math.min(0.62, progress * 1.9), night: fade * fade * (3 - 2 * fade) };
}
function litCount(value){
  var n = Math.floor(Number(value));
  return n > 0 ? Math.min(WINDOW_COUNT, n) : 0;
}
/* hit: { kind, name, lit }, or null when nothing was in reach */
function hitMessage(hit){
  if(!hit) return 'Nothing in reach here. Try again near a house.';
  if(hit.kind === 'snow') return 'The snowball lands in open snow.';
  if(hit.kind === 'tree') return 'Snow falls off a fir.';
  if(hit.kind === 'chapel') return 'Snow slides off the chapel. Its windows are ' + (hit.lit ? 'lit.' : 'dark.');
  return 'Snow slides off ' + (hit.name || 'a house') + '. Windows lit: ' + hit.lit + ' of ' + WINDOW_COUNT + '.';
}

/* ---------------- drawing ---------------- */
function path(d, fill, extra){
  return '<path d="' + d + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>';
}
function fallingSnow(shapes){ return '<g data-falling-snow>' + shapes + '</g>'; }

/* A fir of five overlapping tiers, lit from the left, with snow on each tier. */
function drawTree(time){
  var c = TREE[time], tiers = 5, gap = 176 / (tiers + 1.1), height = gap * 1.95;
  var svg = path('M55 176h10v20H55z', '#5b4a40');
  for(var i=tiers-1;i>=0;i--) svg += drawTier(c, 6 + i * gap, 13 + (i + 1) * (40 / tiers), height);
  return svg;
}
function drawTier(c, top, half, height){
  var bottom = top + height;
  function at(across, down){ return (60 + across * half).toFixed(1) + ' ' + (top + down * height).toFixed(1); }
  function side(s){
    return 'M' + at(0, 0) + 'C' + at(s * 0.22, 0.5) + ' ' + at(s * 0.62, 0.82) + ' ' + at(s, 1) +
      'Q' + (60 + s * 0.45 * half).toFixed(1) + ' ' + (bottom + 5).toFixed(1) + ' 60 ' + (bottom + 1).toFixed(1) + 'z';
  }
  var peak = '60 ' + (top - 1).toFixed(1);
  return path(side(-1), c.lit) + path(side(1), c.shaded) + fallingSnow(
    path('M' + peak + 'C' + at(-0.22, 0.5) + ' ' + at(-0.62, 0.82) + ' ' + (59 - half).toFixed(1) + ' ' + (bottom + 0.5).toFixed(1) +
      'C' + at(-0.7, 0.92) + ' ' + at(-0.55, 0.9) + ' ' + at(-0.42, 0.74) + 'S' + at(-0.12, 0.62) + ' ' + at(0, 0.53) + 'z', c.snow) +
    path('M' + peak + 'C' + at(0.22, 0.5) + ' ' + at(0.5, 0.74) + ' ' + at(0.72, 0.86) +
      'C' + at(0.5, 0.86) + ' ' + at(0.35, 0.62) + ' ' + at(0, 0.53) + 'z', c.shadedSnow));
}

/* Windows light in this order: along the ground floor, then under the roof. */
var CABIN_WINDOWS = [
  { glass:'M28 84h13v18H28z', bars:'M34.5 84v18M28 93h13' },
  { glass:'M72 84h13v18H72z', bars:'M78.5 84v18M72 93h13' },
  { glass:'M103 82h18v20h-18z', bars:'M112 82v20M103 92h18' },
  { glass:'M48 50h16v16H48z', bars:'M56 50v16M48 58h16' }
];
var CHAPEL_WINDOWS = [
  { glass:'M26 104q6-12 12 0v18H26z' },
  { glass:'M60 112q6-11 12 0v26H60z' },
  { glass:'M82 112q6-11 12 0v26H82z' },
  { glass:'M102 112q6-11 12 0v26h-12z' }
];
function drawGlass(windows, c){
  return windows.map(function(w){
    return path(w.glass, c.glass) + (w.bars ? path(w.bars, 'none', 'stroke="' + c.wall + '" stroke-width="1.6"') : '');
  }).join('');
}
function drawCabin(c){
  return path('M84 0h13v30H84z', c.shaded) +
    path('M20 62h72v62H20z', c.wall) +
    path('M92 62h40v62H92z', c.shaded) +
    path('M56 22 92 66H20z', c.wall) +
    path('M56 20h46l38 46H94z', c.roof) +
    path('M56 20 14 70', 'none', 'stroke="' + c.roof + '" stroke-width="5"') +
    path('M48 92h17v32H48z', c.shaded) +
    drawGlass(CABIN_WINDOWS, c) +
    fallingSnow(path('M82-6h17v7H82z', c.snow) +
      path('M55 15h48q5 0 8 4l28 34q-6 8-13 2-8 7-15 0-9 6-15-2-6 2-9-3L58 23 17 70l-5-5z', c.snow));
}
function drawChapel(c){
  return path('M46 92h74v74H46z', c.shaded) +
    path('M46 92 58 66h50l14 28z', c.roof) +
    path('M14 74h36v92H14z', c.wall) +
    path('M32 6 52 76H12z', c.roof) +
    path('M32 2v-9', 'none', 'stroke="' + c.roof + '" stroke-width="2"') +
    '<circle cx="32" cy="-8" r="2.6" fill="' + c.snow + '"/>' +
    drawGlass(CHAPEL_WINDOWS, c) +
    path('M25 142h14v24H25z', c.shaded) +
    fallingSnow(path('M46 90 58 62h50l15 30q-6 5-12 0-7 5-13 0-7 5-13 0-7 5-13 0-6 4-12-1z', c.snow) +
      path('M32 2 42 40q-4 5-8 0-5 5-11-2z', c.snow));
}
/* One light per window. Smoke and light on the snow belong to a fully lit house only. */
function drawLights(kind, lit){
  var chapel = kind === 'chapel', full = lit === WINDOW_COUNT;
  var halo = 'stroke="' + WINDOW_LIGHT + '" stroke-width="9" stroke-linejoin="round" opacity=".3"';
  var svg = full ? '<ellipse class="snow-light" cx="70" cy="' + (chapel ? 166 : 126) + '" rx="76" ry="9" fill="#ffcf6b" opacity=".6"/>' : '';
  (chapel ? CHAPEL_WINDOWS : CABIN_WINDOWS).forEach(function(w, i){
    svg += '<g class="light' + (i < lit ? ' on' : '') + '">' + path(w.glass, WINDOW_LIGHT, halo) + path(w.glass, WINDOW_LIGHT) +
      (w.bars ? path(w.bars, 'none', 'stroke="#8a6a3c" stroke-width="1.6"') : '') + '</g>';
  });
  if(full && !chapel) svg += path('M91-12q-7-9 1-16t0-18', 'none',
    'class="smoke" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".75"');
  return svg;
}
function sceneryMarkup(kind, lit){
  function draw(time){
    if(kind === 'tree') return drawTree(time);
    return kind === 'chapel' ? drawChapel(HOUSES.chapel[time]) : drawCabin(HOUSES[kind][time]);
  }
  return '<svg viewBox="' + VIEW_BOX[kind] + '">' + draw('day') + '<g class="at-night">' + draw('night') + '</g>' +
    (kind === 'tree' ? '' : '<g class="glow">' + drawLights(kind, litCount(lit)) + '</g>') + '</svg>';
}

/* Snowfields, contour lines and ski tracks, as a tile that repeats every 1400 x 1500 px. */
function blob(cx, cy, rx, ry, phase){
  var points = [];
  for(var i=0;i<12;i++){
    var angle = (i / 12) * 2 * Math.PI;
    var wobble = 1 + 0.12 * Math.sin(3 * angle + phase) + 0.07 * Math.sin(5 * angle + 2 * phase);
    points.push([cx + Math.cos(angle) * rx * wobble, cy + Math.sin(angle) * ry * wobble]);
  }
  function middle(a, b){ return ((a[0] + b[0]) / 2).toFixed(0) + ' ' + ((a[1] + b[1]) / 2).toFixed(0); }
  return 'M' + middle(points[11], points[0]) + points.map(function(p, i){
    return 'Q' + p[0].toFixed(0) + ' ' + p[1].toFixed(0) + ' ' + middle(p, points[(i + 1) % 12]);
  }).join('') + 'z';
}
function asBackground(shapes){
  return 'url("data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1500">' + shapes + '</svg>') + '")';
}
/* Drawn once near the top of a page, so it never turns up under a house further down. */
function lakePicture(){
  return asBackground(path(blob(330, 330, 150, 78, 3), '#b9d1db') + path(blob(330, 330, 134, 64, 3), '#c8dce4'));
}
function groundPicture(c){
  var rings = [1.16, 1.34, 1.54].map(function(s){
    return blob(1120, 300, 215 * s, 125 * s, 1) + blob(250, 840, 200 * s, 95 * s, 4);
  }).join('');
  return asBackground(path('M0 0h1400v1500H0z', c.land) +
    path(blob(1120, 300, 215, 125, 1) + blob(250, 840, 200, 95, 4) + blob(1030, 1230, 170, 110, 2), c.field) +
    path(rings, 'none', 'stroke="' + c.contour + '" stroke-width="1.2"') +
    path('M0 620C300 520 520 760 800 660S1200 560 1400 620M0 1120C260 1210 480 1010 760 1090S1180 1190 1400 1120',
      'none', 'stroke="' + c.track + '" stroke-width="6"'));
}

/* ---------------- mounting ---------------- */
/* Inside root: [data-scenery="tree|cabin|cottage|chapel"], with data-lit (0 to 4) and data-name on houses.
   Night falls only where there is a [data-day-ends], on the last text that sits straight on the snow,
   and a [data-night-by], on the last panel. onHit gets a sentence saying what a snowball hit. */
function mount(root, options){
  var onHit = (options && options.onHit) || function(){};
  var stop = new AbortController();
  var running = new Set();
  var reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  var layer = document.createElement('div');
  layer.className = 'snow-layer';
  layer.setAttribute('aria-hidden', 'true');
  root.append(layer);
  /* Where text sits straight on the snow, leave out the lake and start the tile on open ground. */
  var dayEnds = root.querySelector('[data-day-ends]'), nightBy = root.querySelector('[data-night-by]');
  root.style.setProperty('--ground-day', groundPicture(GROUND.day));
  root.style.setProperty('--ground-night', groundPicture(GROUND.night));
  root.style.setProperty('--lake', dayEnds ? 'none' : lakePicture());
  root.style.setProperty('--ground-top', dayEnds ? '-1070px' : '0px');

  var scenery = Array.from(root.querySelectorAll('[data-scenery]'));
  scenery.forEach(function(item){
    item.classList.add('scenery');
    item.setAttribute('aria-hidden', 'true');
    item.innerHTML = sceneryMarkup(item.dataset.scenery, item.dataset.lit);
  });

  function animate(element, keyframes, timing, onFinish){
    var animation = element.animate(keyframes, timing);
    running.add(animation);
    animation.oncancel = function(){ running.delete(animation); };
    animation.onfinish = function(){ running.delete(animation); if(onFinish) onFinish(); };
  }
  function restart(element, keyframes, timing){
    element.getAnimations().forEach(function(a){ a.cancel(); });
    animate(element, keyframes, timing);
  }

  /* ---- day into night, finished between the two markers so no text sits on ground that is changing */
  var shown = -1, frame = 0;
  function updateNight(){
    frame = 0;
    var progress = 0;
    if(dayEnds && nightBy && !reducedMotion.matches){
      progress = nightProgress(scrollY, scrollY + dayEnds.getBoundingClientRect().bottom - 40,
        scrollY + nightBy.getBoundingClientRect().top - innerHeight * 0.8);
    }
    if(progress === shown) return;
    shown = progress;
    var sky = skyAt(progress);
    root.style.setProperty('--dusk', sky.dusk);
    root.style.setProperty('--night', sky.night);
  }
  function requestNight(){ if(!frame) frame = requestAnimationFrame(updateNight); }
  window.addEventListener('scroll', requestNight, { passive:true, signal:stop.signal });
  window.addEventListener('resize', requestNight, { signal:stop.signal });
  reducedMotion.addEventListener('change', requestNight, { signal:stop.signal });
  updateNight();

  /* ---- snowballs */
  function shake(item){
    var isHouse = item.dataset.scenery !== 'tree';
    restart(item.firstElementChild, isHouse
      ? [{ transform:'none' }, { transform:'translateY(3px) scaleY(.96)' }, { transform:'none' }]
      : [0, 5, -4, 2, 0].map(function(deg){ return { transform:'rotate(' + deg + 'deg)' }; }),
      { duration: isHouse ? 280 : 620 });
    item.querySelectorAll('[data-falling-snow]').forEach(function(snow, i){
      restart(snow, [
        { transform:'none', opacity:1 },
        { transform:'translateY(' + (34 + (i % 5) * 7) + 'px)', opacity:0, offset:0.12, easing:'step-end' },
        { transform:'none', opacity:0, offset:0.75 },
        { transform:'none', opacity:1 }
      ], { duration:5200, delay:(i % 5) * 50, easing:'ease-in' });
    });
    /* No fill, so every window ends in the state its class gives it. */
    item.querySelectorAll('.light').forEach(function(light, i){
      var on = light.classList.contains('on');
      restart(light, (on ? [1, 0.15, 1, 0.35, 1] : [0, 0.75, 0, 0.45, 0]).map(function(o){ return { opacity:o }; }),
        { duration:900, delay:i * 40 });
    });
  }
  function splash(x, y){
    for(var i=0;i<9;i++) flyBit(x, y, i);
  }
  function flyBit(x, y, i){
    var bit = document.createElement('i');
    bit.className = 'snow-bit';
    layer.append(bit);
    var angle = (i / 9) * 2 * Math.PI + 0.4, distance = 20 + ((i * 37) % 23), scale = 0.5 + ((i * 13) % 7) / 8;
    animate(bit, [
      { transform:'translate(' + x + 'px, ' + y + 'px) scale(' + scale + ')', opacity:1 },
      { transform:'translate(' + (x + Math.cos(angle) * distance) + 'px, ' + (y + Math.sin(angle) * distance * 0.8 + 14) + 'px) scale(' + scale * 0.3 + ')', opacity:0 }
    ], { duration:420 + i * 22, easing:'cubic-bezier(.1,.7,.4,1)' }, function(){ bit.remove(); });
  }
  function leaveSplat(x, y){
    var shape = 'M9 19q-6-5 1-8 1-8 9-6 6-6 12 0 9-1 8 7 8 4 2 10 0 9-9 7-7 6-13 1-10 2-10-11z';
    var splat = document.createElement('i');
    splat.className = 'snow-splat';
    splat.innerHTML = '<svg viewBox="0 0 46 38">' + path(shape, '#8fabb8', 'transform="translate(0 3)" opacity=".75"') + path(shape, '#fff') + '</svg>';
    splat.style.cssText = 'left:' + x + 'px;top:' + y + 'px;rotate:' + Math.random() * 360 + 'deg';
    splat.addEventListener('animationend', function(){ splat.remove(); }, { once:true });
    layer.append(splat);
  }
  function throwAt(clientX, clientY, item){
    var hit = item
      ? { kind:item.dataset.scenery, name:item.dataset.name, lit:litCount(item.dataset.lit) }
      : { kind:'snow' };
    if(reducedMotion.matches) return onHit(hitMessage(hit));
    /* Measured now, so the ball still lands in the right place if the page scrolls under it. */
    var box = layer.getBoundingClientRect();
    var x = clientX - box.left, y = clientY - box.top;
    var startX = box.width / 2 + (x - box.width / 2) * 0.35;
    var startY = innerHeight - box.top + 30;
    var peakY = Math.min(startY, y) - Math.max(60, innerHeight * 0.1);
    /* Two elements, so sideways movement stays even while the height speeds up and slows down. */
    var ball = document.createElement('i'), snow = document.createElement('b');
    ball.className = 'snowball';
    ball.append(snow);
    layer.append(ball);
    animate(ball, [{ transform:'translateX(' + startX + 'px)' }, { transform:'translateX(' + x + 'px)' }], { duration:FLIGHT_MS, fill:'forwards' });
    animate(snow, [
      { transform:'translateY(' + startY + 'px) scale(1.9)', easing:'cubic-bezier(.2,.6,.45,1)' },
      { transform:'translateY(' + peakY + 'px) scale(1.15)', offset:0.62, easing:'cubic-bezier(.55,0,.9,.6)' },
      { transform:'translateY(' + y + 'px) scale(.75)' }
    ], { duration:FLIGHT_MS, fill:'forwards' }, function(){
      ball.remove();
      if(item) shake(item); else leaveSplat(x, y);
      splash(x, y);
      onHit(hitMessage(hit));
    });
  }
  root.addEventListener('click', function(e){
    if(e.defaultPrevented || e.target.closest('a, button, input, select, textarea, label')) return;
    var item = e.target.closest('[data-scenery]');
    if(!item && e.target.closest('.panel')) return;
    if(String(getSelection()) !== '') return;
    throwAt(e.clientX, e.clientY, item);
  }, { signal:stop.signal });

  /* For a button, so snowballs also work from the keyboard. Picks a house on screen first, then a fir. */
  function throwSnowball(){
    var onScreen = [];
    scenery.forEach(function(item){
      var box = item.getBoundingClientRect();
      var x = box.left + box.width / 2, y = box.top + box.height * 0.6;
      var under = box.width > 0 && document.elementFromPoint(x, y);
      if(under && under.closest('[data-scenery]') === item) onScreen.push({ item:item, x:x, y:y });
    });
    var houses = onScreen.filter(function(o){ return o.item.dataset.scenery !== 'tree'; });
    var choices = houses.length ? houses : onScreen;
    var target = choices[Math.floor(Math.random() * choices.length)];
    if(target) throwAt(target.x, target.y, target.item);
    else onHit(hitMessage(null));
  }

  function destroy(){
    stop.abort();
    cancelAnimationFrame(frame);
    Array.from(running).forEach(function(a){ a.cancel(); });
    running.clear();
    layer.remove();
    ['--dusk', '--night', '--ground-day', '--ground-night', '--ground-top', '--lake'].forEach(function(p){ root.style.removeProperty(p); });
  }

  return { throwSnowball:throwSnowball, destroy:destroy };
}

globalThis.DDIAVillage = {
  mount:mount, sceneryMarkup:sceneryMarkup, hitMessage:hitMessage, litCount:litCount,
  nightProgress:nightProgress, skyAt:skyAt, groundPicture:groundPicture, WINDOW_COUNT:WINDOW_COUNT
};
})();
