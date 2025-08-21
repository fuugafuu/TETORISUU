// Tetris core with mobile-friendly controls & simple SRS, WebAudio beeps
const W = 10, H = 20, HIDDEN = 2; // hidden rows top
const canvas = document.getElementById('board');
const nextCanvas = document.getElementById('next');
const holdCanvas = document.getElementById('hold');
const ctx = canvas.getContext('2d');
const nctx = nextCanvas.getContext('2d');
const hctx = holdCanvas.getContext('2d');

const scoreEl = document.getElementById('score');
const levelEl = document.getElementById('level');
const linesEl = document.getElementById('lines');
const msg = document.getElementById('msg');

let gridSize = Math.floor(Math.min(canvas.width/10, canvas.height/20));
let boardOffsetX = Math.floor((canvas.width - gridSize*W)/2);
let boardOffsetY = Math.floor((canvas.height - gridSize*H)/2);

function resizeCanvas(){
  // Maintain aspect ratio; scale for DPR
  const dpr = window.devicePixelRatio || 1;
  const parent = canvas.parentElement.getBoundingClientRect();
  const targetW = Math.min(420, parent.width);
  const targetH = targetW*2;
  canvas.style.width = targetW+'px';
  canvas.style.height = targetH+'px';
  canvas.width = Math.floor(targetW*dpr);
  canvas.height = Math.floor(targetH*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);

  gridSize = Math.floor(Math.min(canvas.width/dpr/10, canvas.height/dpr/20));
  boardOffsetX = Math.floor((canvas.width/dpr - gridSize*W)/2);
  boardOffsetY = Math.floor((canvas.height/dpr - gridSize*H)/2);
  draw();
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Colors for 7 Tetrominoes (I,O,T,S,Z,J,L)
const COLORS = {
  I:'#35c2ff', O:'#ffd72e', T:'#c586ff', S:'#2ecc71', Z:'#ff6b6b', J:'#3da5ff', L:'#ff9f43'
};

// Shapes (relative coordinates for rotation state 0)
const SHAPES = {
  I:[[0,1],[1,1],[2,1],[3,1]],
  O:[[1,0],[2,0],[1,1],[2,1]],
  T:[[1,0],[0,1],[1,1],[2,1]],
  S:[[1,1],[2,1],[0,2],[1,2]],
  Z:[[0,1],[1,1],[1,2],[2,2]],
  J:[[0,0],[0,1],[1,1],[2,1]],
  L:[[2,0],[0,1],[1,1],[2,1]],
};
const ORDER = Object.keys(SHAPES);

// Simple SRS kicks (only for wall kicks around boundaries/blocks)
const KICKS = [
  [0,0], [1,0], [-1,0], [0,-1], [2,0], [-2,0]
];

function createBoard(){
  const b = [];
  for(let y=0;y<H+HIDDEN;y++){
    b[y] = new Array(W).fill(null);
  }
  return b;
}

let board = createBoard();
let bag = [];
let queue = [];
let held = null;
let holdUsed = false;

let piece = null;
let score = 0, lines = 0, level = 1;
let dropInterval = 800; // ms
let dropAcc = 0;
let last = performance.now();
let running = true;
let gameOver = false;

const Storage = {
  save(){
    localStorage.setItem('tetris.save', JSON.stringify({
      board, bag, queue, held, holdUsed, piece, score, lines, level, dropInterval, gameOver
    }));
  },
  load(){
    try{
      const d = JSON.parse(localStorage.getItem('tetris.save'));
      if(d){
        board = d.board; bag = d.bag; queue = d.queue; held = d.held;
        holdUsed = d.holdUsed; piece = d.piece; score = d.score;
        lines = d.lines; level = d.level; dropInterval = d.dropInterval;
        gameOver = d.gameOver;
        return true;
      }
    }catch(e){}
    return false;
  },
  clear(){ localStorage.removeItem('tetris.save'); }
};

function notify(text){
  msg.textContent = text;
  msg.style.opacity = 1;
  setTimeout(()=>msg.style.opacity=0, 900);
}

function shuffledBag(){
  const a = ORDER.slice();
  for(let i=a.length-1;i>0;i--){
    const j = (Math.random()* (i+1))|0;
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function refillQueue(){
  while(queue.length < 5){
    if(bag.length===0) bag = shuffledBag();
    queue.push(bag.shift());
  }
}

function spawn(){
  refillQueue();
  const type = queue.shift();
  const shape = SHAPES[type];
  let rotation = 0;
  let x = 3, y = -HIDDEN; // spawn at top hidden rows
  piece = {type, shape, x, y, rotation};
  holdUsed = false;
  if(collides(piece,0,0,0)){
    running = false; gameOver = true; showPause('ゲームオーバー');
    notify('ゲームオーバー');
  }
}

function rotateShape(shape, r){
  // rotate 90deg r times
  let pts = shape;
  for(let k=0;k<((r%4+4)%4);k++){
    pts = pts.map(([x,y]) => [y, 3 - x]); // within 4x4 box
  }
  return pts;
}

function getCells(p){
  const base = rotateShape(p.shape, p.rotation);
  return base.map(([x,y])=>[x + p.x, y + p.y]);
}

function collides(p, dx, dy, drot){
  const test = { ...p, x:p.x+dx, y:p.y+dy, rotation:(p.rotation+drot+4)%4 };
  const cells = getCells(test);
  for(const [x,y] of cells){
    if(x<0 || x>=W || y>=H) return true;
    if(y>=0 && board[y+HIDDEN][x]) return true;
  }
  return false;
}

function lockPiece(){
  for(const [x,y] of getCells(piece)){
    if(y>=0){
      board[y+HIDDEN][x] = piece.type;
    }else{
      // locked above visible -> game over
      running=false; gameOver=true; showPause('ゲームオーバー'); return;
    }
  }
  const cleared = sweep();
  if(cleared>0){
    const table = [0,40,100,300,1200]; // Tetris scoring
    score += table[cleared] * level;
    lines += cleared;
    if(lines >= level*10){
      level++; dropInterval = Math.max(80, dropInterval - 60);
      notify(`レベル ${level}`);
    }
  }
  spawn();
  Storage.save();
}

function sweep(){
  let count = 0;
  for(let y=HIDDEN;y<H+HIDDEN;y++){
    if(board[y].every(c=>!!c)){
      board.splice(y,1);
      board.unshift(new Array(W).fill(null));
      count++; y--;
    }
  }
  return count;
}

function move(dx){
  if(!piece || !running) return;
  if(!collides(piece,dx,0,0)){
    piece.x += dx;
    draw();
  }
}

function softDrop(){
  if(!piece || !running) return;
  if(!collides(piece,0,1,0)){
    piece.y += 1; score += 1;
  }else{
    lockPiece(); beep(220,0.03);
  }
  draw();
}

function hardDrop(){
  if(!piece || !running) return;
  let d=0;
  while(!collides(piece,0,1,0)){ piece.y++; d++; }
  score += d*2;
  lockPiece(); beep(300,0.05);
  draw();
}

function rotate(dir){
  if(!piece || !running) return;
  const drot = (dir>0)?1:3;
  for(const [kx,ky] of KICKS){
    if(!collides(piece,kx,ky,drot)){
      piece.rotation = (piece.rotation + drot) % 4;
      piece.x += kx; piece.y += ky;
      beep(600,0.02);
      draw();
      return;
    }
  }
}

function hold(){
  if(holdUsed || !piece) return;
  beep(500,0.02);
  if(held==null){
    held = piece.type;
    spawn();
  }else{
    const t = held; held = piece.type;
    const shape = SHAPES[t];
    piece = {type:t, shape, x:3, y:-HIDDEN, rotation:0};
  }
  holdUsed = true;
  draw();
}

function update(dt){
  if(!running) return;
  dropAcc += dt;
  if(dropAcc >= dropInterval){
    dropAcc = 0;
    if(collides(piece,0,1,0)){
      lockPiece();
    }else{
      piece.y += 1;
    }
  }
}

function loop(t){
  const dt = t - last; last = t;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

function drawCell(gx,gy,color){
  const x = boardOffsetX + gx*gridSize;
  const y = boardOffsetY + gy*gridSize;
  ctx.fillStyle = color;
  ctx.fillRect(x+1,y+1,gridSize-2,gridSize-2);
  // subtle highlight
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(x+1,y+1,gridSize-2,Math.max(2, (gridSize-2)/6));
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.fillRect(x+1,y+gridSize-4,gridSize-2,3);
}

function drawGhost(){
  // draw ghost piece
  if(!piece) return;
  let gy = piece.y;
  while(!collides(piece,0,1,0)){ piece.y++; }
  const bottom = piece.y;
  piece.y = gy;
  const cells = getCells({...piece, y:bottom});
  ctx.globalAlpha = 0.25;
  for(const [x,y] of cells){
    if(y>=0) drawCell(x,y, COLORS[piece.type]);
  }
  ctx.globalAlpha = 1;
}

function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  // grid background
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--grid');
  for(let y=0;y<H;y++){
    for(let x=0;x<W;x++){
      const gx = boardOffsetX + x*gridSize;
      const gy = boardOffsetY + y*gridSize;
      ctx.fillRect(gx+1,gy+1,gridSize-2,gridSize-2);
    }
  }
  // board cells
  for(let y=HIDDEN;y<H+HIDDEN;y++){
    for(let x=0;x<W;x++){
      const t = board[y][x];
      if(t){
        drawCell(x,y-HIDDEN,COLORS[t]);
      }
    }
  }
  drawGhost();
  if(piece){
    for(const [x,y] of getCells(piece)){
      if(y>=0) drawCell(x,y, COLORS[piece.type]);
    }
  }
  // HUD
  scoreEl.textContent = score;
  levelEl.textContent = level;
  linesEl.textContent = lines;
  drawNext();
  drawHold();
}

function drawMini(ctx2, type){
  ctx2.clearRect(0,0,ctx2.canvas.width,ctx2.canvas.height);
  if(!type) return;
  const s = 20;
  const shape = SHAPES[type];
  // find bounds
  let minx=99,miny=99,maxx=-99,maxy=-99;
  for(const [x,y] of shape){ minx=Math.min(minx,x); miny=Math.min(miny,y); maxx=Math.max(maxx,x); maxy=Math.max(maxy,y);}
  const w = (maxx-minx+1)*s, h=(maxy-miny+1)*s;
  const ox=(ctx2.canvas.width-w)/2, oy=(ctx2.canvas.height-h)/2;
  ctx2.fillStyle = COLORS[type];
  for(const [x,y] of shape){
    ctx2.fillRect(ox+(x-minx)*s+1, oy+(y-miny)*s+1, s-2, s-2);
  }
}

function drawNext(){
  // next first three
  nctx.clearRect(0,0,nextCanvas.width,nextCanvas.height);
  const copy = queue.slice(0,3);
  for(let i=0;i<copy.length;i++){
    const ctx2 = nctx;
    const type = copy[i];
    const offY = i*70;
    // draw each mini at offset
    const temp = document.createElement('canvas');
    temp.width = nextCanvas.width;
    temp.height = 70;
    const tctx = temp.getContext('2d');
    drawMini(tctx, type);
    nctx.drawImage(temp,0,offY);
  }
}

function drawHold(){
  drawMini(hctx, held);
}

// Input (keyboard)
const keys = new Set();
document.addEventListener('keydown', (e)=>{
  if(e.repeat) e.preventDefault();
  switch(e.code){
    case 'ArrowLeft': e.preventDefault(); press('left'); break;
    case 'ArrowRight': e.preventDefault(); press('right'); break;
    case 'ArrowDown': e.preventDefault(); press('soft'); break;
    case 'ArrowUp': e.preventDefault(); press('rotR'); break;
    case 'KeyZ': press('rotL'); break;
    case 'KeyX': press('rotR'); break;
    case 'Space': e.preventDefault(); press('hard'); break;
    case 'ShiftLeft': press('hold'); break;
    case 'KeyP': togglePause(); break;
  }
});
document.addEventListener('keyup', (e)=>{
  switch(e.code){
    case 'ArrowLeft': release('left'); break;
    case 'ArrowRight': release('right'); break;
    case 'ArrowDown': release('soft'); break;
  }
});

// On-screen buttons
let timers = {};
function press(action){
  if(action==='left'){ startRepeat('left', ()=>move(-1)); }
  else if(action==='right'){ startRepeat('right', ()=>move(1)); }
  else if(action==='soft'){ startRepeat('soft', softDrop, 40, 100); }
  else if(action==='hard'){ hardDrop(); }
  else if(action==='rotL'){ rotate(-1); }
  else if(action==='rotR'){ rotate(1); }
  else if(action==='hold'){ hold(); }
}
function release(action){
  stopRepeat(action);
}
function startRepeat(name, fn, period=100, delay=160){
  if(timers[name]) return;
  fn();
  timers[name] = setTimeout(function rep(){
    fn();
    timers[name] = setInterval(fn, period);
  }, delay);
}
function stopRepeat(name){
  const t = timers[name];
  if(!t) return;
  clearTimeout(t);
  clearInterval(t);
  delete timers[name];
}

document.querySelectorAll('[data-action]').forEach(btn=>{
  const action = btn.dataset.action;
  btn.addEventListener('touchstart', (e)=>{ e.preventDefault(); press(action);}, {passive:false});
  btn.addEventListener('touchend', ()=> release(action));
  btn.addEventListener('mousedown', ()=> press(action));
  btn.addEventListener('mouseup', ()=> release(action));
  btn.addEventListener('mouseleave', ()=> release(action));
});

// Swipe gestures
let touchStart = null;
canvas.addEventListener('touchstart', (e)=>{
  if(e.touches.length===1) touchStart = {x:e.touches[0].clientX, y:e.touches[0].clientY, t:performance.now()};
},{passive:true});
canvas.addEventListener('touchend', (e)=>{
  if(!touchStart) return;
  const dx = (e.changedTouches[0].clientX - touchStart.x);
  const dy = (e.changedTouches[0].clientY - touchStart.y);
  const adx = Math.abs(dx), ady = Math.abs(dy);
  const dt = performance.now() - touchStart.t;
  if(adx < 15 && ady < 15){
    // tap -> rotate
    rotate(1);
  }else if(adx > ady){
    if(dx>0) move(1); else move(-1);
  }else{
    if(dy>0){
      if(dt<180) hardDrop(); else softDrop();
    }else{
      rotate(1);
    }
  }
  touchStart = null;
},{passive:true});

// Pause & UI buttons
const pauseOverlay = document.getElementById('pauseOverlay');
const btnPause = document.getElementById('btnPause');
const btnSound = document.getElementById('btnSound');
const btnReset = document.getElementById('btnReset');
const resumeBtn = document.getElementById('resume');
const restartBtn = document.getElementById('restart');
const muteBtn = document.getElementById('mute');
const installBtn = document.getElementById('installPWA');
const sheetScore = document.getElementById('sheetScore');
const sheetLevel = document.getElementById('sheetLevel');
const sheetLines = document.getElementById('sheetLines');
const sheetTitle = document.getElementById('sheetTitle');

btnPause.addEventListener('click', togglePause);
resumeBtn.addEventListener('click', ()=>{ running=true; pauseOverlay.style.display='none'; });
restartBtn.addEventListener('click', ()=>{ resetGame(); running=true; pauseOverlay.style.display='none'; });
btnReset.addEventListener('click', ()=>{ resetGame(); notify('リセット完了'); });
muteBtn.addEventListener('click', ()=>{ audio.muted = !audio.muted; notify(audio.muted?'ミュート':'サウンドON'); });
btnSound.addEventListener('click', ()=>{ audio.muted = !audio.muted; notify(audio.muted?'ミュート':'サウンドON'); });

function showPause(title='一時停止'){
  sheetTitle.textContent = title;
  sheetScore.textContent = score;
  sheetLevel.textContent = level;
  sheetLines.textContent = lines;
  pauseOverlay.style.display='flex';
}
function togglePause(){
  running = !running;
  if(!running){ showPause('一時停止'); } else { pauseOverlay.style.display='none'; }
}

function resetGame(){
  board = createBoard();
  bag = []; queue = []; held = null; holdUsed=false;
  piece=null; score=0; lines=0; level=1; dropInterval=800; dropAcc=0; gameOver=false;
  spawn(); draw(); Storage.clear(); Storage.save();
}

// Audio (WebAudio bleeps)
const audio = {
  ctx: null,
  muted: false
};
function ensureAudio(){
  if(audio.ctx) return;
  const AC = window.AudioContext||window.webkitAudioContext;
  audio.ctx = AC? new AC(): null;
}
function beep(freq=440, dur=0.02){
  if(audio.muted) return;
  ensureAudio();
  if(!audio.ctx) return;
  const ctx = audio.ctx;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = freq;
  osc.type = 'square';
  gain.gain.value = 0.05;
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur);
}

// Install prompt
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault();
  deferredPrompt = e;
  installBtn.style.display = 'block';
});
installBtn.addEventListener('click', async ()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  installBtn.style.display = 'none';
  deferredPrompt = null;
});

// Load or start
if(!Storage.load()){
  resetGame();
}else{
  // resume from save
  running = true;
  draw();
}

// Main loop
requestAnimationFrame(loop);

// Convenience: long-press top-left corner of canvas to HOLD
let holdTouchTimer=null;
canvas.addEventListener('touchstart', (e)=>{
  const r = canvas.getBoundingClientRect();
  const x = e.touches[0].clientX - r.left;
  const y = e.touches[0].clientY - r.top;
  if(x<r.width*0.33 && y<r.height*0.33){
    holdTouchTimer = setTimeout(()=> hold(), 350);
  }
},{passive:true});
canvas.addEventListener('touchend', ()=>{
  if(holdTouchTimer){ clearTimeout(holdTouchTimer); holdTouchTimer=null; }
},{passive:true});
