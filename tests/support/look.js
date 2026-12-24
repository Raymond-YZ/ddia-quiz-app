'use strict';
/* Runs in the page. Finds text that is cut off or outside the window, and text that is hard to read. */
module.exports = function look(){
  const found = [];
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently:true });
  function rgba(color){
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  }
  const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]));
  function luminance(color){
    const [r, g, b] = color.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b){ const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
  /* The color behind an element. Text straight on the map is measured on the darkest thing it can sit on by day. */
  function behind(element){
    const layers = [];
    for(let e = element; e; e = e.parentElement){
      const c = rgba(getComputedStyle(e).backgroundColor);
      if(e.id === 'app'){ layers.push([194, 208, 205, 1]); break; }
      if(c[3]) layers.push(c);
      if(c[3] === 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
  }
  function check(element, color, words){
    const ground = behind(element);
    let faded = rgba(color);
    for(let e = element; e; e = e.parentElement) faded = [...faded.slice(0, 3), faded[3] * Number(getComputedStyle(e).opacity)];
    const ratio = contrast(over(faded, ground), ground);
    if(ratio < 4.5) found.push('contrast ' + ratio.toFixed(2) + ': ' + words);
  }
  const width = document.documentElement.clientWidth;
  if(document.documentElement.scrollWidth > width || document.body.scrollWidth > width) found.push('the page is ' + Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) + ' wide in ' + width);
  let texts = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const words = walker.currentNode.textContent.trim(), element = walker.currentNode.parentElement;
    if(!words || element.closest('script, style, #toast')) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const boxes = Array.from(range.getClientRects()).filter(b => b.width && b.height);
    if(!boxes.length) continue;
    texts++;
    if(boxes.some(b => b.left < -0.5 || b.right > width + 0.5)) found.push('outside the window: ' + words.slice(0, 50));
    const panel = element.closest('.panel');
    if(panel && boxes.some(b => b.right > panel.getBoundingClientRect().right + 0.5)) found.push('sticks out of its panel: ' + words.slice(0, 50));
    if(element.closest(':disabled')) continue;
    const style = getComputedStyle(element);
    check(element, element.closest('svg') ? style.fill : style.color, words.slice(0, 50));
  }
  document.querySelectorAll('button, a, input, textarea, canvas, .panel').forEach(e => {
    const b = e.getBoundingClientRect();
    if(b.width && (b.left < -0.5 || b.right > width + 0.5)) found.push('outside the window: ' + e.outerHTML.slice(0, 80));
  });
  document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach(e => check(e, getComputedStyle(e, '::placeholder').color, 'placeholder of #' + e.id));
  return { texts, found };
};
