// ─────────────────────────────────────────────
//  TYPING DEFENSE  —  game.js
// ─────────────────────────────────────────────

// ── Canvas / sizing ──────────────────────────
const canvas  = document.getElementById('gameCanvas');
const ctx     = canvas.getContext('2d');
canvas.width  = 800;
canvas.height = 600;

const W = canvas.width;
const H = canvas.height;

// ── DOM refs ──────────────────────────────────
const wordInput       = document.getElementById('word-input');
const healthDisplay   = document.getElementById('health-display');
const scoreDisplay    = document.getElementById('score-display');
const highscoreDisplay= document.getElementById('highscore-display');
const startScreen     = document.getElementById('start-screen');
const gameoverScreen  = document.getElementById('gameover-screen');
const startBtn        = document.getElementById('start-btn');
const restartBtn      = document.getElementById('restart-btn');
const menuBtn         = document.getElementById('menu-btn');
const finalScoreText  = document.getElementById('final-score-text');
const newHighscoreText= document.getElementById('new-highscore-text');
const startHighscore  = document.getElementById('start-highscore');

// ── Constants ─────────────────────────────────
const BASE_X       = W / 2;
const BASE_Y       = H - 60;
const BASE_RADIUS  = 32;
const SPAWN_MARGIN = 40;
const HEALTH_MAX   = 100;
const DAMAGE       = 20;           // damage per enemy reaching base

// Difficulty ramp: every 15 s speed multiplier grows
const DIFF_INTERVAL  = 15000;      // ms
const SPEED_INCREASE = 0.08;       // added to multiplier each interval
const MAX_SPEED_MULT = 3.0;

// Spawn interval shrinks over time (ms)
const SPAWN_INTERVAL_START = 2400;
const SPAWN_INTERVAL_MIN   = 700;

// Word pool tiers unlock by elapsed time (ms)
const TIER_MEDIUM  = 20000;
const TIER_HARD    = 45000;
const TIER_EXPERT  = 80000;

// ── State ─────────────────────────────────────
let gameState   = 'start';   // 'start' | 'play' | 'end'
let words       = { easy: [], medium: [], hard: [], expert: [] };
let enemies     = [];
let particles   = [];
let score       = 0;
let health      = HEALTH_MAX;
let highScore   = 0;
let elapsed     = 0;          // ms since game started
let lastTime    = 0;
let speedMult   = 1.0;
let nextDiff    = DIFF_INTERVAL;
let spawnTimer  = 0;
let spawnInterval = SPAWN_INTERVAL_START;
let frameId     = null;
let typedWord   = '';
let targetEnemy = null;       // enemy whose word starts with current input
let flashTimer  = 0;          // red-flash frames when base is hit

// ── Load words.json then show start screen ───
async function loadWords() {
  try {
    const res  = await fetch('words.json');
    words      = await res.json();
  } catch (e) {
    console.warn('Could not load words.json, using fallback list.');
    words = {
      easy:   ['cat','dog','run','jump','fire','ice','sky','tree','bird','fish'],
      medium: ['arrow','blade','storm','tower','flame','ghost','sword','shield','magic','power'],
      hard:   ['thunder','eclipse','phantom','warrior','crystal','gravity','voltage','silence'],
      expert: ['lightning','explosion','radiation','annihilate','apocalypse']
    };
  }
  highScore = parseInt(localStorage.getItem('typingDefenseHighScore') || '0', 10);
  highscoreDisplay.textContent = highScore;
  startHighscore.textContent   = highScore;
}

// ── Word helpers ──────────────────────────────
function pickWord() {
  let pool = [...words.easy];
  if (elapsed >= TIER_MEDIUM) pool = pool.concat(words.medium);
  if (elapsed >= TIER_HARD)   pool = pool.concat(words.hard);
  if (elapsed >= TIER_EXPERT) pool = pool.concat(words.expert);

  // Avoid duplicate active words (up to 3 retries)
  const activeWords = new Set(enemies.map(e => e.word));
  for (let i = 0; i < 3; i++) {
    const w = pool[Math.floor(Math.random() * pool.length)];
    if (!activeWords.has(w)) return w;
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

// ── Enemy factory ─────────────────────────────
function spawnEnemy() {
  const word  = pickWord();
  const side  = Math.floor(Math.random() * 3); // 0=top, 1=left, 2=right

  let x, y;
  if (side === 0) {
    x = SPAWN_MARGIN + Math.random() * (W - SPAWN_MARGIN * 2);
    y = SPAWN_MARGIN;
  } else if (side === 1) {
    x = SPAWN_MARGIN;
    y = SPAWN_MARGIN + Math.random() * (H / 2);
  } else {
    x = W - SPAWN_MARGIN;
    y = SPAWN_MARGIN + Math.random() * (H / 2);
  }

  const baseSpeed = 0.55 + Math.random() * 0.3;

  enemies.push({
    x, y, word,
    speed: baseSpeed,
    radius: 18,
    color: randomEnemyColor(),
    hp: 1,
    dying: false,
    dyingTimer: 0
  });
}

function randomEnemyColor() {
  const palette = ['#e74c3c','#e67e22','#9b59b6','#e91e8c','#ff5722','#c0392b','#8e44ad'];
  return palette[Math.floor(Math.random() * palette.length)];
}

// ── Particle explosion ────────────────────────
function spawnParticles(x, y, color) {
  for (let i = 0; i < 18; i++) {
    const angle = (Math.PI * 2 * i) / 18 + (Math.random() - 0.5) * 0.4;
    const speed = 1.5 + Math.random() * 3;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      alpha: 1,
      color,
      size: 3 + Math.random() * 4
    });
  }
}

// ── Typing / input matching (uses regex) ─────
function handleInput(e) {
  if (gameState !== 'play') return;

  typedWord = wordInput.value.trim().toLowerCase();

  // Build a regex from current input to highlight matching enemy
  if (typedWord.length > 0) {
    const re = new RegExp('^' + escapeRegex(typedWord));
    targetEnemy = enemies.find(en => !en.dying && re.test(en.word)) || null;
  } else {
    targetEnemy = null;
  }
}

function checkMatch() {
  if (typedWord.length === 0 || enemies.length === 0) return;

  // Exact match via regex (full word)
  const re = new RegExp('^' + escapeRegex(typedWord) + '$', 'i');

  const idx = enemies.findIndex(en => !en.dying && re.test(en.word));
  if (idx !== -1) {
    const enemy = enemies[idx];
    spawnParticles(enemy.x, enemy.y, enemy.color);
    enemies.splice(idx, 1);

    // Score: longer word → more points
    score += 10 + enemy.word.length * 5;
    scoreDisplay.textContent = score;

    wordInput.value = '';
    typedWord  = '';
    targetEnemy = null;
    wordInput.style.borderColor = '#00ff88';
    setTimeout(() => (wordInput.style.borderColor = ''), 200);
  }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ── Game loop ─────────────────────────────────
function gameLoop(timestamp) {
  if (gameState !== 'play') return;

  const dt = Math.min(timestamp - lastTime, 50); // cap delta at 50 ms
  lastTime  = timestamp;
  elapsed  += dt;

  update(dt);
  render();

  frameId = requestAnimationFrame(gameLoop);
}

function update(dt) {
  // Difficulty ramp
  if (elapsed > nextDiff) {
    speedMult   = Math.min(speedMult + SPEED_INCREASE, MAX_SPEED_MULT);
    spawnInterval = Math.max(spawnInterval - 120, SPAWN_INTERVAL_MIN);
    nextDiff   += DIFF_INTERVAL;
  }

  // Spawn enemies
  spawnTimer += dt;
  if (spawnTimer >= spawnInterval) {
    spawnTimer = 0;
    spawnEnemy();
  }

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x     += p.vx;
    p.y     += p.vy;
    p.vx    *= 0.94;
    p.vy    *= 0.94;
    p.alpha -= 0.03;
    if (p.alpha <= 0) particles.splice(i, 1);
  }

  // Update flash timer
  if (flashTimer > 0) flashTimer -= dt;

  // Update enemies — move toward base with easing
  for (let i = enemies.length - 1; i >= 0; i--) {
    const en = enemies[i];
    const dx = BASE_X - en.x;
    const dy = BASE_Y - en.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < BASE_RADIUS + en.radius) {
      // Enemy reached base
      spawnParticles(en.x, en.y, en.color);
      enemies.splice(i, 1);
      health -= DAMAGE;
      healthDisplay.textContent = Math.max(health, 0);
      flashTimer = 400;
      wordInput.style.borderColor = '#ff2222';
      setTimeout(() => (wordInput.style.borderColor = ''), 300);

      if (health <= 0) {
        endGame();
        return;
      }
      continue;
    }

    // Smooth easing toward base: move at constant speed but ease near-base
    const easeFactor = Math.min(1, dist / 120);        // slow slightly near base
    const actualSpeed = en.speed * speedMult * easeFactor;
    en.x += (dx / dist) * actualSpeed;
    en.y += (dy / dist) * actualSpeed;
  }
}

// ── Render ────────────────────────────────────
function render() {
  // Background gradient
  const bg = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.8);
  bg.addColorStop(0, '#0d1b2e');
  bg.addColorStop(1, '#060c18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Red damage flash
  if (flashTimer > 0) {
    ctx.fillStyle = `rgba(255, 0, 0, ${Math.min(flashTimer / 400, 1) * 0.18})`;
    ctx.fillRect(0, 0, W, H);
  }

  drawGrid();
  drawBase();
  drawParticles();
  drawEnemies();
  drawDifficultyIndicator();
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(20, 60, 110, 0.25)';
  ctx.lineWidth   = 1;
  const spacing   = 50;
  for (let x = 0; x < W; x += spacing) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += spacing) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
}

function drawBase() {
  // Outer glow ring
  const healthRatio = health / HEALTH_MAX;
  const glowColor   = `rgba(${Math.round(255 * (1 - healthRatio))}, ${Math.round(180 * healthRatio)}, 255, 0.15)`;

  ctx.beginPath();
  ctx.arc(BASE_X, BASE_Y, BASE_RADIUS + 14, 0, Math.PI * 2);
  ctx.fillStyle = glowColor;
  ctx.fill();

  // Health arc
  ctx.beginPath();
  ctx.arc(BASE_X, BASE_Y, BASE_RADIUS + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * healthRatio);
  ctx.strokeStyle = healthRatio > 0.5 ? '#00ff88' : healthRatio > 0.25 ? '#ffaa00' : '#ff3333';
  ctx.lineWidth   = 4;
  ctx.stroke();

  // Core
  const coreGrad = ctx.createRadialGradient(BASE_X, BASE_Y, 4, BASE_X, BASE_Y, BASE_RADIUS);
  coreGrad.addColorStop(0, '#aaeeff');
  coreGrad.addColorStop(1, '#0055aa');
  ctx.beginPath();
  ctx.arc(BASE_X, BASE_Y, BASE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = coreGrad;
  ctx.fill();

  // Label
  ctx.fillStyle = '#ffffff';
  ctx.font      = 'bold 11px Courier New';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BASE', BASE_X, BASE_Y);
}

function drawParticles() {
  for (const p of particles) {
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle   = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawEnemies() {
  for (const en of enemies) {
    const isTarget = (en === targetEnemy);

    // Glow shadow
    ctx.save();
    ctx.shadowColor = isTarget ? '#ffff00' : en.color;
    ctx.shadowBlur  = isTarget ? 22 : 12;

    // Body
    ctx.beginPath();
    ctx.arc(en.x, en.y, en.radius, 0, Math.PI * 2);
    ctx.fillStyle = en.color;
    ctx.fill();
    ctx.strokeStyle = isTarget ? '#ffff44' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth   = isTarget ? 3 : 1.5;
    ctx.stroke();
    ctx.restore();

    // Word label above enemy
    drawEnemyWord(en, isTarget);
  }
}

function drawEnemyWord(en, isTarget) {
  const word    = en.word;
  const typed   = typedWord;
  const labelY  = en.y - en.radius - 8;

  ctx.save();
  ctx.font         = `bold 13px Courier New`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'bottom';

  // Background pill
  const textW = ctx.measureText(word).width + 14;
  const pillX = en.x - textW / 2;
  const pillY = labelY - 16;
  ctx.fillStyle = 'rgba(0, 10, 30, 0.7)';
  roundRect(ctx, pillX, pillY, textW, 18, 5);
  ctx.fill();

  if (isTarget && typed.length > 0) {
    // Draw typed (highlighted) part + remaining part
    const matchedPart   = word.slice(0, typed.length);
    const remainingPart = word.slice(typed.length);

    const fullW    = ctx.measureText(word).width;
    const matchedW = ctx.measureText(matchedPart).width;
    const startX   = en.x - fullW / 2;

    ctx.textAlign    = 'left';
    ctx.textBaseline = 'bottom';

    ctx.fillStyle = '#00ff88';  // typed portion
    ctx.shadowColor = '#00ff88';
    ctx.shadowBlur  = 8;
    ctx.fillText(matchedPart, startX, labelY);

    ctx.fillStyle = '#ffffff';  // remaining
    ctx.shadowBlur = 0;
    ctx.fillText(remainingPart, startX + matchedW, labelY);
  } else {
    ctx.fillStyle = isTarget ? '#ffff88' : '#e0e8ff';
    ctx.shadowColor = isTarget ? '#ffff00' : en.color;
    ctx.shadowBlur  = isTarget ? 10 : 4;
    ctx.fillText(word, en.x, labelY);
  }

  ctx.restore();
}

// Utility: rounded rectangle path
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawDifficultyIndicator() {
  const level = elapsed >= TIER_EXPERT ? 'EXPERT'
              : elapsed >= TIER_HARD   ? 'HARD'
              : elapsed >= TIER_MEDIUM ? 'MEDIUM'
              : 'EASY';
  const colors = { EASY: '#00cc66', MEDIUM: '#ffaa00', HARD: '#ff5500', EXPERT: '#ff0055' };

  ctx.save();
  ctx.font      = 'bold 12px Courier New';
  ctx.fillStyle = colors[level];
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.shadowColor  = colors[level];
  ctx.shadowBlur   = 8;
  ctx.fillText(`LVL: ${level}  ×${speedMult.toFixed(1)}`, W - 14, 12);
  ctx.restore();
}

// ── Game state transitions ─────────────────────
function startGame() {
  // Reset state
  enemies       = [];
  particles     = [];
  score         = 0;
  health        = HEALTH_MAX;
  elapsed       = 0;
  speedMult     = 1.0;
  nextDiff      = DIFF_INTERVAL;
  spawnTimer    = 0;
  spawnInterval = SPAWN_INTERVAL_START;
  flashTimer    = 0;
  typedWord     = '';
  targetEnemy   = null;

  scoreDisplay.textContent  = 0;
  healthDisplay.textContent = HEALTH_MAX;

  wordInput.value   = '';
  wordInput.disabled = false;
  wordInput.focus();

  startScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');

  gameState = 'play';
  lastTime  = performance.now();
  frameId   = requestAnimationFrame(gameLoop);
}

function endGame() {
  gameState = 'end';
  cancelAnimationFrame(frameId);

  wordInput.disabled = true;

  // Check / save high score
  const isNew = score > highScore;
  if (isNew) {
    highScore = score;
    localStorage.setItem('typingDefenseHighScore', highScore);
    highscoreDisplay.textContent = highScore;
    startHighscore.textContent   = highScore;
  }

  finalScoreText.textContent     = `Score: ${score}`;
  newHighscoreText.classList.toggle('hidden', !isNew);
  gameoverScreen.classList.remove('hidden');
}

function showMainMenu() {
  gameState = 'start';
  cancelAnimationFrame(frameId);
  wordInput.disabled = true;
  gameoverScreen.classList.add('hidden');
  startScreen.classList.remove('hidden');

  // Draw idle background on canvas
  drawIdleBackground();
}

function drawIdleBackground() {
  const bg = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.8);
  bg.addColorStop(0, '#0d1b2e');
  bg.addColorStop(1, '#060c18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawGrid();
  drawBase();
}

// ── Button listeners ──────────────────────────
startBtn.addEventListener('click', startGame);
restartBtn.addEventListener('click', startGame);
menuBtn.addEventListener('click', showMainMenu);

// Word input events
wordInput.addEventListener('input', handleInput);
wordInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    checkMatch();
  }
});

// Also check on each input event (auto-submit on full match)
wordInput.addEventListener('input', () => {
  if (gameState !== 'play') return;
  typedWord = wordInput.value.trim().toLowerCase();

  // Auto-submit: if typed exactly matches an enemy word, destroy immediately
  if (typedWord.length > 0) {
    const re = new RegExp('^' + escapeRegex(typedWord) + '$', 'i');
    const idx = enemies.findIndex(en => !en.dying && re.test(en.word));
    if (idx !== -1) {
      const enemy = enemies[idx];
      spawnParticles(enemy.x, enemy.y, enemy.color);
      enemies.splice(idx, 1);
      score += 10 + enemy.word.length * 5;
      scoreDisplay.textContent = score;
      wordInput.value = '';
      typedWord  = '';
      targetEnemy = null;
      wordInput.style.borderColor = '#00ff88';
      setTimeout(() => (wordInput.style.borderColor = ''), 200);
    }
  }
});

// Prevent spaces in input field
wordInput.addEventListener('keypress', (e) => {
  if (e.key === ' ') e.preventDefault();
});

// ── Startup ───────────────────────────────────
loadWords().then(() => {
  drawIdleBackground();
});
