/* =============================================================
   SKY BOY — script.js
   Full arcade flight game engine
   ============================================================= */

'use strict';

/* ============================================================
   1. CANVAS & CONTEXT SETUP
   ============================================================ */
const canvas  = document.getElementById('gameCanvas');
const ctx     = canvas.getContext('2d');

// Virtual resolution — we'll scale to fit the window
const V_W = 800;   // virtual width
const V_H = 500;   // virtual height

let scale    = 1;  // canvas-to-screen scale factor
let offsetX  = 0;  // letterbox horizontal offset
let offsetY  = 0;  // letterbox vertical offset

/** Resize canvas to fill window while keeping 16:10 ratio */
function resizeCanvas() {
  const ww = window.innerWidth;
  const wh = window.innerHeight;
  const ratio = V_W / V_H;
  let w = ww, h = ww / ratio;
  if (h > wh) { h = wh; w = wh * ratio; }

  scale   = w / V_W;
  offsetX = (ww - w) / 2;
  offsetY = (wh - h) / 2;

  canvas.style.width  = w + 'px';
  canvas.style.height = h + 'px';
  canvas.style.left   = offsetX + 'px';
  canvas.style.top    = offsetY + 'px';
  canvas.style.position = 'absolute';

  canvas.width  = V_W;
  canvas.height = V_H;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();


/* ============================================================
   2. GAME STATE
   ============================================================ */
const STATE = { START: 'start', PLAYING: 'playing', PAUSED: 'paused', OVER: 'over' };
let gameState = STATE.START;

let score      = 0;
let highScore  = parseInt(localStorage.getItem('skyblitz_best') || '0', 10);
let level      = 1;
let frameCount = 0;   // total frames elapsed during a run
let lastTime   = 0;   // for delta-time calculation

/* ============================================================
   3. INPUT
   ============================================================ */
const keys = {};   // tracks which keys are currently held

document.addEventListener('keydown', e => {
  keys[e.code] = true;

  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'Space') {
    e.preventDefault();
    if (gameState === STATE.PLAYING) shootBullet();
  }
});
document.addEventListener('keyup',  e => { keys[e.code] = false; });


/* ============================================================
   4. SOUND ENGINE  (Web Audio API — no files needed)
   ============================================================ */
let audioCtx = null;

/** Lazy-init audio context on first user gesture */
function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
}

/**
 * Play a synthesised sound.
 * @param {string} type  'shoot' | 'explosion' | 'hit' | 'coin'
 */
function playSound(type) {
  if (!audioCtx) return;
  const osc  = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);

  const t = audioCtx.currentTime;

  switch (type) {
    case 'shoot':
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.1);
      gain.gain.setValueAtTime(0.15, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.start(t); osc.stop(t + 0.12);
      break;

    case 'explosion':
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(200, t);
      osc.frequency.exponentialRampToValueAtTime(30, t + 0.5);
      gain.gain.setValueAtTime(0.35, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.start(t); osc.stop(t + 0.5);
      break;

    case 'hit':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.2);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.start(t); osc.stop(t + 0.2);
      break;

    case 'coin':
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, t);
      osc.frequency.setValueAtTime(880, t + 0.08);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.start(t); osc.stop(t + 0.2);
      break;

    case 'levelup':
      osc.type = 'triangle';
      [523, 659, 784, 1047].forEach((freq, i) => {
        osc.frequency.setValueAtTime(freq, t + i * 0.08);
      });
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.start(t); osc.stop(t + 0.4);
      break;
  }
}


/* ============================================================
   5. VISUAL HELPERS
   ============================================================ */

/** Draw a glowing neon text line */
function neonText(text, x, y, size, color, glowColor) {
  ctx.save();
  ctx.font      = `bold ${size}px "Courier New", monospace`;
  ctx.fillStyle = color;
  ctx.shadowColor = glowColor || color;
  ctx.shadowBlur  = 18;
  ctx.textAlign   = 'center';
  ctx.fillText(text, x, y);
  ctx.restore();
}


/* ============================================================
   6. CLOUDS (parallax background layers)
   ============================================================ */
const cloudLayers = [
  { clouds: [], speed: 0.4, alpha: 0.12, size: 1.8 },   // far
  { clouds: [], speed: 0.9, alpha: 0.18, size: 1.2 },   // mid
  { clouds: [], speed: 1.8, alpha: 0.25, size: 0.8 },   // near
];

function initClouds() {
  cloudLayers.forEach(layer => {
    layer.clouds = [];
    for (let i = 0; i < 5; i++) {
      layer.clouds.push(createCloud(layer, true));
    }
  });
}

function createCloud(layer, randomX = false) {
  return {
    x: randomX ? Math.random() * V_W : V_W + 120,
    y: Math.random() * V_H,
    w: (80 + Math.random() * 100) * layer.size,
    h: (30 + Math.random() * 40)  * layer.size,
  };
}

function updateClouds(dt) {
  cloudLayers.forEach(layer => {
    layer.clouds.forEach(c => { c.x -= layer.speed * dt * 60; });
    // Remove off-screen clouds and spawn new ones
    layer.clouds = layer.clouds.filter(c => c.x + c.w > -20);
    while (layer.clouds.length < 5) layer.clouds.push(createCloud(layer));
  });
}

function drawClouds() {
  cloudLayers.forEach(layer => {
    ctx.save();
    ctx.globalAlpha = layer.alpha;
    layer.clouds.forEach(c => {
      ctx.fillStyle = '#a0c0ff';
      // Draw a fluffy cloud from overlapping ellipses
      ctx.beginPath();
      ctx.ellipse(c.x,          c.y,          c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + c.w*0.25, c.y - c.h*0.2, c.w * 0.35, c.h * 0.45, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - c.w*0.25, c.y - c.h*0.1, c.w * 0.3,  c.h * 0.4,  0, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  });
}


/* ============================================================
   7. STARS (distant twinkling)
   ============================================================ */
const stars = [];
function initStars() {
  stars.length = 0;
  for (let i = 0; i < 80; i++) {
    stars.push({
      x:    Math.random() * V_W,
      y:    Math.random() * V_H * 0.6,
      r:    Math.random() * 1.2 + 0.3,
      twinkle: Math.random() * Math.PI * 2,
    });
  }
}
function drawStars(dt) {
  stars.forEach(s => {
    s.twinkle += dt * 2;
    const a = 0.4 + Math.sin(s.twinkle) * 0.3;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#c8d8ff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}


/* ============================================================
   8. PLAYER PLANE
   ============================================================ */
const player = {
  x: 80, y: V_H / 2,
  w: 52, h: 28,
  speed: 3.8,
  vx: 0, vy: 0,          // velocity (for smooth movement)
  accel: 0.32,
  friction: 0.80,
  invincible: 0,          // frames of invincibility after hit
  trail: [],              // exhaust trail particles
};

/** Draw the player's airplane using canvas shapes */
function drawPlayer() {
  const { x, y, w, h, invincible } = player;

  // Flash when invincible
  if (invincible > 0 && Math.floor(invincible / 4) % 2 === 0) return;

  ctx.save();
  ctx.translate(x, y);

  // === Exhaust flame ===
  const flameLen = 18 + Math.random() * 10;
  const grad = ctx.createLinearGradient(-w / 2 - flameLen, 0, -w / 2, 0);
  grad.addColorStop(0, 'rgba(255,80,0,0)');
  grad.addColorStop(0.5, 'rgba(255,160,0,0.7)');
  grad.addColorStop(1,   'rgba(255,240,80,0.9)');
  ctx.beginPath();
  ctx.moveTo(-w / 2, -6);
  ctx.lineTo(-w / 2 - flameLen, 0);
  ctx.lineTo(-w / 2, 6);
  ctx.fillStyle = grad;
  ctx.fill();

  // === Main fuselage ===
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);                        // nose tip
  ctx.lineTo(w / 2 - 10, -h / 2);             // top nose
  ctx.lineTo(-w / 2 + 6,  -h / 2 + 4);        // top rear
  ctx.lineTo(-w / 2,       0);                 // tail
  ctx.lineTo(-w / 2 + 6,   h / 2 - 4);        // bottom rear
  ctx.lineTo(w / 2 - 10,   h / 2);             // bottom nose
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(0, -h/2, 0, h/2);
  bodyGrad.addColorStop(0,   '#3af');
  bodyGrad.addColorStop(0.5, '#0af');
  bodyGrad.addColorStop(1,   '#079');
  ctx.fillStyle = bodyGrad;
  ctx.shadowColor = '#00f5ff';
  ctx.shadowBlur  = 10;
  ctx.fill();

  // === Main wing ===
  ctx.beginPath();
  ctx.moveTo(0,   -h / 2 + 2);
  ctx.lineTo(-14,  -h / 2 - 14);
  ctx.lineTo(-26,  -h / 2 - 14);
  ctx.lineTo(-28,  0);
  ctx.lineTo(4,   h / 2 - 4);
  ctx.closePath();
  const wingGrad = ctx.createLinearGradient(-28, 0, 4, 0);
  wingGrad.addColorStop(0, '#057');
  wingGrad.addColorStop(1, '#0af');
  ctx.fillStyle = wingGrad;
  ctx.fill();
  ctx.beginPath();    // mirror wing (below)
  ctx.moveTo(0,   h / 2 - 2);
  ctx.lineTo(-14,  h / 2 + 14);
  ctx.lineTo(-26,  h / 2 + 14);
  ctx.lineTo(-28,  0);
  ctx.lineTo(4,  -h / 2 + 4);
  ctx.closePath();
  ctx.fill();

  // === Tail fin ===
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 4, -h / 2 + 2);
  ctx.lineTo(-w / 2 - 10, -h / 2 - 8);
  ctx.lineTo(-w / 2,  0);
  ctx.closePath();
  ctx.fillStyle = '#057';
  ctx.fill();

  // === Cockpit window ===
  ctx.beginPath();
  ctx.ellipse(w / 2 - 18, 0, 8, 5, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(180,240,255,0.85)';
  ctx.shadowBlur = 6;
  ctx.fill();

  ctx.restore();

  // Draw exhaust trail
  drawTrail();
}

function updatePlayer(dt) {
  // Acceleration based on input
  const spd = player.speed * dt * 60;

  if (keys['ArrowUp']    || keys['KeyW']) player.vy -= player.accel * spd;
  if (keys['ArrowDown']  || keys['KeyS']) player.vy += player.accel * spd;
  if (keys['ArrowLeft']  || keys['KeyA']) player.vx -= player.accel * spd;
  if (keys['ArrowRight'] || keys['KeyD']) player.vx += player.accel * spd;

  // Friction
  player.vx *= player.friction;
  player.vy *= player.friction;

  // Clamp velocity
  const maxV = player.speed * 1.6;
  player.vx = Math.max(-maxV, Math.min(maxV, player.vx));
  player.vy = Math.max(-maxV, Math.min(maxV, player.vy));

  // Move
  player.x += player.vx;
  player.y += player.vy;

  // Clamp to canvas bounds
  const hw = player.w / 2, hh = player.h / 2 + 14;
  player.x = Math.max(hw, Math.min(V_W - hw, player.x));
  player.y = Math.max(hh, Math.min(V_H - hh, player.y));

  // Invincibility countdown
  if (player.invincible > 0) player.invincible--;

  // Add trail particles
  if (frameCount % 2 === 0) {
    player.trail.push({
      x: player.x - player.w / 2 + 4,
      y: player.y + (Math.random() - 0.5) * 6,
      life: 1, size: 3 + Math.random() * 3,
    });
  }
}

function drawTrail() {
  player.trail.forEach(p => {
    ctx.save();
    ctx.globalAlpha = p.life * 0.5;
    ctx.fillStyle   = `hsl(${30 + p.life * 30}, 100%, 60%)`;
    ctx.beginPath();
    ctx.arc(p.x - player.x, p.y - player.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

function updateTrail(dt) {
  player.trail.forEach(p => { p.life -= 0.06 * dt * 60; p.x -= 1.5; });
  player.trail = player.trail.filter(p => p.life > 0);
}


/* ============================================================
   9. BULLETS (player shots)
   ============================================================ */
let bullets = [];
let lastShot = 0;   // frame of last shot

function shootBullet() {
  if (frameCount - lastShot < 12) return;  // fire rate limiter
  lastShot = frameCount;
  bullets.push({ x: player.x + player.w / 2, y: player.y, speed: 10, w: 14, h: 4 });
  playSound('shoot');
}

function updateBullets(dt) {
  bullets.forEach(b => { b.x += b.speed * dt * 60; });
  bullets = bullets.filter(b => b.x < V_W + 20);
}

function drawBullets() {
  bullets.forEach(b => {
    ctx.save();
    ctx.shadowColor = '#ff2d78';
    ctx.shadowBlur  = 10;
    // Bullet body
    const bGrad = ctx.createLinearGradient(b.x - b.w, b.y, b.x, b.y);
    bGrad.addColorStop(0, 'rgba(255,45,120,0)');
    bGrad.addColorStop(1, '#ff2d78');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.ellipse(b.x - b.w / 2, b.y, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}


/* ============================================================
   10. ENEMIES
   ============================================================ */
let enemies   = [];
let spawnTimer = 0;

/** Compute spawn interval (frames) based on current level */
function spawnInterval() {
  return Math.max(30, 90 - (level - 1) * 8);
}

function spawnEnemy() {
  const types = ['fighter', 'bomber', 'missile'];
  // Introduce missiles only from level 3
  const pool = level >= 3 ? types : types.slice(0, 2);
  const type = pool[Math.floor(Math.random() * pool.length)];

  const y = 40 + Math.random() * (V_H - 80);
  let e = { x: V_W + 60, y, type, hp: 1, w: 40, h: 22,
            vx: -1, vy: 0, angle: 0, frame: 0 };

  switch (type) {
    case 'fighter':
      e.speed = 2.0 + level * 0.15;
      e.hp    = 1;
      e.color = '#ff4444';
      break;
    case 'bomber':
      e.speed = 1.2 + level * 0.08;
      e.hp    = 2;
      e.w     = 56; e.h = 30;
      e.color = '#ff8800';
      break;
    case 'missile':
      e.speed  = 3.5 + level * 0.2;
      e.hp     = 1;
      e.w      = 30; e.h = 10;
      e.color  = '#ffee00';
      e.homing = true;   // tracks player
      break;
  }
  e.vx = -e.speed;
  enemies.push(e);
}

function updateEnemies(dt) {
  spawnTimer++;
  if (spawnTimer >= spawnInterval()) {
    spawnEnemy();
    spawnTimer = 0;
  }

  enemies.forEach(e => {
    // Homing missiles steer toward player
    if (e.homing) {
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const turnSpeed = 0.04 * dt * 60;
      e.vx += (dx / len * e.speed - e.vx) * turnSpeed;
      e.vy += (dy / len * e.speed - e.vy) * turnSpeed;
    }

    e.x += e.vx * dt * 60;
    e.y += e.vy * dt * 60;
    e.frame++;

    // Bombers wobble vertically
    if (e.type === 'bomber') {
      e.y += Math.sin(e.frame * 0.04) * 0.4;
    }
  });

  enemies = enemies.filter(e => e.x > -80 && e.y > -80 && e.y < V_H + 80);
}

function drawEnemies() {
  enemies.forEach(e => {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.scale(-1, 1);   // face left

    switch (e.type) {
      case 'fighter':  drawFighter(e);  break;
      case 'bomber':   drawBomber(e);   break;
      case 'missile':  drawMissile(e);  break;
    }
    // HP bar for bombers
    if (e.hp > 1) {
      ctx.scale(-1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(-e.w / 2, -e.h / 2 - 8, e.w, 5);
      ctx.fillStyle = '#f50';
      ctx.fillRect(-e.w / 2, -e.h / 2 - 8, e.w * (e.hp / 2), 5);
    }
    ctx.restore();
  });
}

function drawFighter(e) {
  ctx.shadowColor = e.color; ctx.shadowBlur = 8;
  // Body
  ctx.beginPath();
  ctx.moveTo(e.w / 2, 0);
  ctx.lineTo(e.w / 2 - 12, -e.h / 2);
  ctx.lineTo(-e.w / 2, 0);
  ctx.lineTo(e.w / 2 - 12,  e.h / 2);
  ctx.closePath();
  ctx.fillStyle = '#c00';
  ctx.fill();
  // Wing
  ctx.beginPath();
  ctx.moveTo(0, -e.h / 2);
  ctx.lineTo(-10, -e.h / 2 - 12);
  ctx.lineTo(-20, -e.h / 2 - 12);
  ctx.lineTo(-22, 0);
  ctx.lineTo(4, e.h / 2 - 4);
  ctx.closePath();
  ctx.fillStyle = '#900';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0,   e.h / 2);
  ctx.lineTo(-10,  e.h / 2 + 12);
  ctx.lineTo(-20,  e.h / 2 + 12);
  ctx.lineTo(-22, 0);
  ctx.lineTo(4, -e.h / 2 + 4);
  ctx.closePath();
  ctx.fill();
}

function drawBomber(e) {
  ctx.shadowColor = e.color; ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(e.w / 2,  0);
  ctx.lineTo(e.w / 2 - 10, -e.h / 2);
  ctx.lineTo(-e.w / 2 + 8, -e.h / 2 + 6);
  ctx.lineTo(-e.w / 2, 0);
  ctx.lineTo(-e.w / 2 + 8,  e.h / 2 - 6);
  ctx.lineTo(e.w / 2 - 10,  e.h / 2);
  ctx.closePath();
  const g = ctx.createLinearGradient(-e.w/2, 0, e.w/2, 0);
  g.addColorStop(0, '#a04000'); g.addColorStop(1, '#ff8800');
  ctx.fillStyle = g;
  ctx.fill();
  // Large wings
  ctx.beginPath();
  ctx.moveTo(4, -e.h / 2);
  ctx.lineTo(-8, -e.h / 2 - 20);
  ctx.lineTo(-30, -e.h / 2 - 20);
  ctx.lineTo(-34, 0);
  ctx.lineTo(6,  e.h / 2 - 6);
  ctx.closePath();
  ctx.fillStyle = '#a04000';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(4,  e.h / 2);
  ctx.lineTo(-8,  e.h / 2 + 20);
  ctx.lineTo(-30,  e.h / 2 + 20);
  ctx.lineTo(-34, 0);
  ctx.lineTo(6, -e.h / 2 + 6);
  ctx.closePath();
  ctx.fill();
}

function drawMissile(e) {
  ctx.shadowColor = e.color; ctx.shadowBlur = 14;
  const t = audioCtx ? audioCtx.currentTime : 0;
  // Body
  ctx.beginPath();
  ctx.ellipse(0, 0, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
  const g = ctx.createLinearGradient(-e.w/2, 0, e.w/2, 0);
  g.addColorStop(0, '#884400'); g.addColorStop(1, '#ffee00');
  ctx.fillStyle = g;
  ctx.fill();
  // Flame tail
  const fl = 8 + Math.random() * 6;
  const fg = ctx.createLinearGradient(-e.w/2 - fl, 0, -e.w/2, 0);
  fg.addColorStop(0, 'rgba(255,80,0,0)');
  fg.addColorStop(1, 'rgba(255,200,50,0.9)');
  ctx.beginPath();
  ctx.moveTo(-e.w / 2, -e.h / 2);
  ctx.lineTo(-e.w / 2 - fl, 0);
  ctx.lineTo(-e.w / 2,  e.h / 2);
  ctx.fillStyle = fg;
  ctx.fill();
}


/* ============================================================
   11. COINS / PICKUPS
   ============================================================ */
let coins = [];
let coinTimer = 0;

function spawnCoin() {
  coins.push({
    x: V_W + 20,
    y: 40 + Math.random() * (V_H - 80),
    r: 10,
    speed: 1.5 + Math.random() * 0.5,
    angle: 0,
    value: 100,
  });
}

function updateCoins(dt) {
  coinTimer++;
  if (coinTimer >= 90) { spawnCoin(); coinTimer = 0; }

  coins.forEach(c => {
    c.x -= c.speed * dt * 60;
    c.angle += 0.05 * dt * 60;
  });
  coins = coins.filter(c => c.x > -30);
}

function drawCoins() {
  coins.forEach(c => {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);

    // Glowing coin
    ctx.shadowColor = '#ffd700';
    ctx.shadowBlur  = 16;
    ctx.beginPath();
    ctx.arc(0, 0, c.r, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-2, -2, 1, 0, 0, c.r);
    g.addColorStop(0, '#fff0a0');
    g.addColorStop(0.5, '#ffd700');
    g.addColorStop(1,   '#b8860b');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  });
}


/* ============================================================
   12. PARTICLES (explosion + score pop)
   ============================================================ */
let particles = [];

/**
 * Spawn an explosion at (x, y)
 * @param {string} color  primary color string
 */
function explode(x, y, color = '#ff8800') {
  const count = 22 + Math.floor(Math.random() * 14);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1 + Math.random() * 4;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.02 + Math.random() * 0.025,
      size: 2 + Math.random() * 5,
      color,
      type: 'spark',
    });
  }
  // Shockwave ring
  particles.push({ x, y, life: 1, decay: 0.04, radius: 2, color, type: 'ring' });
}

/** Floating score text particle */
function scorePopup(x, y, text) {
  particles.push({ x, y, vy: -0.8, life: 1, decay: 0.018, text, type: 'text' });
}

function updateParticles(dt) {
  particles.forEach(p => {
    p.life -= p.decay * dt * 60;
    if (p.type === 'spark') {
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.vy += 0.05 * dt * 60;   // gravity
    }
    if (p.type === 'ring')  p.radius += 3 * dt * 60;
    if (p.type === 'text')  { p.y += p.vy * dt * 60; }
  });
  particles = particles.filter(p => p.life > 0);
}

function drawParticles() {
  particles.forEach(p => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);

    if (p.type === 'spark') {
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 8;
      ctx.fillStyle   = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }

    if (p.type === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth   = 2;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 12;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (p.type === 'text') {
      ctx.font      = 'bold 14px "Courier New", monospace';
      ctx.fillStyle = '#ffd700';
      ctx.shadowColor = '#ffd700';
      ctx.shadowBlur  = 8;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
    }

    ctx.restore();
  });
}


/* ============================================================
   13. BACKGROUND (sky gradient + grid)
   ============================================================ */
function drawBackground() {
  // Deep sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, V_H);
  sky.addColorStop(0,   '#050012');
  sky.addColorStop(0.4, '#0d0535');
  sky.addColorStop(1,   '#1a0a4a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, V_W, V_H);

  // Horizon glow
  const hGlow = ctx.createLinearGradient(0, V_H * 0.55, 0, V_H);
  hGlow.addColorStop(0, 'rgba(255,60,120,0)');
  hGlow.addColorStop(1, 'rgba(255,60,120,0.12)');
  ctx.fillStyle = hGlow;
  ctx.fillRect(0, V_H * 0.55, V_W, V_H * 0.45);

  // Perspective grid lines on "ground"
  ctx.save();
  ctx.strokeStyle = 'rgba(255,60,200,0.08)';
  ctx.lineWidth   = 1;
  const horizon   = V_H * 0.72;
  const vp        = { x: V_W / 2, y: horizon };
  // Radial lines
  for (let i = -12; i <= 12; i++) {
    ctx.beginPath();
    ctx.moveTo(vp.x, vp.y);
    ctx.lineTo(vp.x + i * 80, V_H + 10);
    ctx.stroke();
  }
  // Horizontal lines (perspective)
  for (let i = 0; i < 8; i++) {
    const t  = i / 7;
    const yy = horizon + (V_H - horizon) * t * t;
    ctx.beginPath();
    ctx.moveTo(0, yy); ctx.lineTo(V_W, yy);
    ctx.stroke();
  }
  ctx.restore();
}


/* ============================================================
   14. LEVEL PROGRESSION
   ============================================================ */
let levelUpTimer = 0;   // countdown for on-screen "LEVEL UP" message

function checkLevelUp() {
  const newLevel = 1 + Math.floor(score / 2000);
  if (newLevel > level) {
    level = newLevel;
    levelUpTimer = 120;   // show message for 2 s
    playSound('levelup');
    updateLevelDisplay();
  }
}

function drawLevelUpBanner() {
  if (levelUpTimer <= 0) return;
  levelUpTimer--;
  const a = Math.min(1, levelUpTimer / 30);
  ctx.save();
  ctx.globalAlpha = a;
  neonText(`LEVEL ${level}`, V_W / 2, V_H / 2 - 20, 32, '#ffd700', '#ffd700');
  neonText('SPEED INCREASED', V_W / 2, V_H / 2 + 14, 14, '#fff', '#fff');
  ctx.restore();
}


/* ============================================================
   15. COLLISION DETECTION
   ============================================================ */

/** Simple AABB (axis-aligned bounding box) overlap test */
function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax - aw / 2 < bx + bw / 2 &&
         ax + aw / 2 > bx - bw / 2 &&
         ay - ah / 2 < by + bh / 2 &&
         ay + ah / 2 > by - bh / 2;
}

function checkCollisions() {
  // Player vs enemies
  if (player.invincible === 0) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (aabb(player.x, player.y, player.w - 10, player.h - 6,
               e.x, e.y, e.w - 10, e.h - 6)) {
        triggerGameOver();
        return;
      }
    }
  }

  // Bullets vs enemies
  for (let bi = bullets.length - 1; bi >= 0; bi--) {
    const b = bullets[bi];
    for (let ei = enemies.length - 1; ei >= 0; ei--) {
      const e = enemies[ei];
      if (aabb(b.x, b.y, b.w, b.h, e.x, e.y, e.w, e.h)) {
        bullets.splice(bi, 1);
        e.hp--;
        if (e.hp <= 0) {
          explode(e.x, e.y, e.type === 'missile' ? '#ffee00' : e.color);
          playSound('explosion');
          const pts = e.type === 'bomber' ? 300 : e.type === 'missile' ? 200 : 100;
          score += pts;
          scorePopup(e.x, e.y - 20, `+${pts}`);
          enemies.splice(ei, 1);
          checkLevelUp();
        } else {
          playSound('hit');
        }
        break;
      }
    }
  }

  // Player vs coins
  for (let ci = coins.length - 1; ci >= 0; ci--) {
    const c = coins[ci];
    if (aabb(player.x, player.y, player.w, player.h, c.x, c.y, c.r * 2, c.r * 2)) {
      score += c.value;
      scorePopup(c.x, c.y - 14, `+${c.value}`);
      playSound('coin');
      explode(c.x, c.y, '#ffd700');
      coins.splice(ci, 1);
      checkLevelUp();
    }
  }
}


/* ============================================================
   16. SCORE & TIME BONUS
   ============================================================ */
let scoreTimer = 0;

function updateScoreDisplay() {
  document.getElementById('score-display').textContent =
    String(score).padStart(6, '0');
  document.getElementById('best-display').textContent =
    String(highScore).padStart(6, '0');
}

function updateLevelDisplay() {
  document.getElementById('level-display').textContent = `LEVEL ${level}`;
}

/** Every 30 frames add a small survival bonus */
function survivalBonus(dt) {
  scoreTimer += dt * 60;
  if (scoreTimer >= 30) {
    score += level;   // more points per tick at higher levels
    scoreTimer = 0;
    updateScoreDisplay();
    checkLevelUp();
  }
}


/* ============================================================
   17. GAME LIFECYCLE
   ============================================================ */

function startGame() {
  // Reset state
  score       = 0;
  level       = 1;
  frameCount  = 0;
  spawnTimer  = 0;
  coinTimer   = 0;
  scoreTimer  = 0;
  levelUpTimer = 0;

  enemies   = [];
  bullets   = [];
  coins     = [];
  particles = [];

  player.x  = 80;
  player.y  = V_H / 2;
  player.vx = 0;
  player.vy = 0;
  player.invincible = 60;
  player.trail = [];

  initClouds();
  initStars();

  updateScoreDisplay();
  updateLevelDisplay();
  document.getElementById('best-display').textContent =
    String(highScore).padStart(6, '0');

  showScreen(null);
  document.getElementById('hud').classList.remove('hidden');
  showTouchControls();

  gameState = STATE.PLAYING;
  lastTime  = performance.now();
  requestAnimationFrame(loop);
}

function triggerGameOver() {
  gameState = STATE.OVER;
  playSound('explosion');

  // Big player explosion
  explode(player.x, player.y, '#00f5ff');
  explode(player.x - 10, player.y + 5, '#ff2d78');

  // Update high score
  let isRecord = false;
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('skyblitz_best', highScore);
    isRecord = true;
  }

  // Show game over screen after a short delay (let explosion play)
  setTimeout(() => {
    document.getElementById('final-score').textContent = String(score).padStart(6, '0');
    document.getElementById('final-best').textContent  = String(highScore).padStart(6, '0');
    document.getElementById('new-record-badge').classList.toggle('hidden', !isRecord);
    document.getElementById('hud').classList.add('hidden');
    showScreen('gameover-screen');
  }, 900);
}

function togglePause() {
  if (gameState === STATE.PLAYING) {
    gameState = STATE.PAUSED;
    document.getElementById('hud').classList.add('hidden');
    showScreen('pause-screen');
  } else if (gameState === STATE.PAUSED) {
    gameState = STATE.PLAYING;
    document.getElementById('hud').classList.remove('hidden');
    showScreen(null);
    lastTime = performance.now();
    requestAnimationFrame(loop);
  }
}

function showScreen(id) {
  ['start-screen', 'pause-screen', 'gameover-screen'].forEach(s => {
    document.getElementById(s).classList.toggle('hidden', s !== id);
  });
}

function showTouchControls() {
  // Show D-pad on touch devices
  const isTouchDevice = ('ontouchstart' in window) ||
    (navigator.maxTouchPoints > 0);
  if (isTouchDevice) {
    document.getElementById('touch-controls').classList.remove('hidden');
  }
}


/* ============================================================
   18. MAIN GAME LOOP
   ============================================================ */
function loop(timestamp) {
  if (gameState !== STATE.PLAYING) return;

  // Delta time (seconds) — capped at 0.05 to avoid spiral of death
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime  = timestamp;
  frameCount++;

  // --- UPDATE ---
  updatePlayer(dt);
  updateTrail(dt);
  updateBullets(dt);
  updateEnemies(dt);
  updateCoins(dt);
  updateParticles(dt);
  checkCollisions();
  survivalBonus(dt);
  updateClouds(dt);
  updateScoreDisplay();

  // --- DRAW ---
  drawBackground();
  drawStars(dt);
  drawClouds();
  drawCoins();
  drawBullets();
  drawEnemies();
  drawPlayer();
  drawParticles();
  drawLevelUpBanner();

  requestAnimationFrame(loop);
}


/* ============================================================
   19. UI BUTTON BINDINGS
   ============================================================ */

// Start screen
document.getElementById('start-btn').addEventListener('click', () => {
  initAudio();
  startGame();
});

// Game over screen
document.getElementById('restart-btn').addEventListener('click', () => {
  initAudio();
  startGame();
});
document.getElementById('menu-btn').addEventListener('click', () => {
  gameState = STATE.START;
  document.getElementById('hud').classList.add('hidden');
  document.getElementById('touch-controls').classList.add('hidden');
  showScreen('start-screen');
  updateStartBest();
});

// Pause screen
document.getElementById('resume-btn').addEventListener('click', () => {
  togglePause();
});
document.getElementById('restart-from-pause-btn').addEventListener('click', () => {
  initAudio();
  startGame();
});

// Pause button in HUD
document.getElementById('pause-btn').addEventListener('click', () => {
  togglePause();
});

// Auto-fire on spacebar (handled in keydown)

/* ============================================================
   20. MOBILE TOUCH CONTROLS
   ============================================================ */
const touchMap = {
  'btn-up':    () => { keys['ArrowUp']    = true;  },
  'btn-down':  () => { keys['ArrowDown']  = true;  },
  'btn-left':  () => { keys['ArrowLeft']  = true;  },
  'btn-right': () => { keys['ArrowRight'] = true;  },
  'btn-fire':  () => { if (gameState === STATE.PLAYING) shootBullet(); },
};
const touchRelease = {
  'btn-up':    () => { keys['ArrowUp']    = false; },
  'btn-down':  () => { keys['ArrowDown']  = false; },
  'btn-left':  () => { keys['ArrowLeft']  = false; },
  'btn-right': () => { keys['ArrowRight'] = false; },
  'btn-fire':  () => {},
};

Object.keys(touchMap).forEach(id => {
  const btn = document.getElementById(id);
  btn.addEventListener('touchstart', e => { e.preventDefault(); touchMap[id](); btn.classList.add('pressed'); }, { passive: false });
  btn.addEventListener('touchend',   e => { e.preventDefault(); touchRelease[id](); btn.classList.remove('pressed'); }, { passive: false });
});


/* ============================================================
   21. INIT HIGH SCORE ON START SCREEN
   ============================================================ */
function updateStartBest() {
  document.getElementById('start-best').textContent =
    String(highScore).padStart(6, '0');
}
updateStartBest();


/* ============================================================
   22. IDLE LOOP (animate start screen canvas background)
   ============================================================ */
initClouds();
initStars();

function idleLoop(timestamp) {
  if (gameState !== STATE.START && gameState !== STATE.OVER) return;

  const dt = 1 / 60;
  updateClouds(dt);

  drawBackground();
  drawStars(dt);
  drawClouds();

  requestAnimationFrame(idleLoop);
}
requestAnimationFrame(idleLoop);

// Restart idle loop when returning to menu
const origShowScreen = showScreen;
// (already assigned above — idleLoop restarts automatically via gameState check)
