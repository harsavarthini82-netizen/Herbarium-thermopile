(() => {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // HUD Elements
  const levelEl = document.getElementById('level-val');
  const timeEl = document.getElementById('time-val');
  const scoreEl = document.getElementById('score-val');
  const bestEl = document.getElementById('best-val');
  const comboEl = document.getElementById('combo-val');
  const emberEl = document.getElementById('ember-val');
  const networkStatusEl = document.getElementById('network-status-val');
  const tempEl = document.getElementById('temp-val');
  const thermopileFill = document.getElementById('thermopile-fill');
  const bloomHint = document.getElementById('bloom-hint');
  const livesEl = document.getElementById('lives-val');
  const muteBtn = document.getElementById('mute-btn');
  const pauseBtn = document.getElementById('pause-btn');

  // Overlays & Buttons
  const startOverlay = document.getElementById('start-overlay');
  const pauseOverlay = document.getElementById('pause-overlay');
  const levelCompleteOverlay = document.getElementById('levelcomplete-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const completeScoreEl = document.getElementById('complete-score');
  const completeBestEl = document.getElementById('complete-best');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');

  const startBtn = document.getElementById('start-btn');
  const tutorialBtn = document.getElementById('tutorial-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const restartBtn = document.getElementById('restart-btn');
  const nextLevelBtn = document.getElementById('next-level-btn');
  const menuBtn = document.getElementById('menu-btn');
  const levelCards = document.querySelectorAll('.level-card');

  const W = canvas.width;
  const H = canvas.height;
  const STORAGE_KEY = 'herbarium_thermopile_best';

  // Audio Context (lazy-initialized on user interaction)
  let audioCtx = null;
  let isMuted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.12, slideTo = null) {
    if (isMuted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playBloomSound() {
    if (isMuted || !audioCtx) return;
    [330, 440, 554.37, 659.25].forEach((f, idx) => {
      setTimeout(() => playTone(f, 0.35, 'triangle', 0.1), idx * 55);
    });
  }

  // Game State
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let selectedLevel = 1;
  let isTutorial = false;
  let tutorialStep = 0; // 0: move, 1: ember, 2: align/activate, 3: done
  let tutorialMoveDist = 0;
  let score = 0;
  let bestScore = Number(localStorage.getItem(STORAGE_KEY) || 0);
  let combo = 1;
  let emberCount = 1; // start with 1 cooling ember
  let lives = 3;
  let thermopile = 20; // 0 to 100
  let bloomTimer = 0; // > 0 when Solar Bloom Overdrive is active
  let elapsed = 0;
  let spawnTimer = 0;
  let lastTime = 0;

  // Player Character (Botanical Caretaker + Brass Thermopile Dish)
  const player = {
    x: W / 2,
    y: H - 62,
    baseY: H - 62,
    w: 96,       // collector dish width
    h: 18,       // collector dish height
    bodyW: 36,
    bodyH: 42,
    maxSpeed: 580,
    accel: 3400,
    friction: 12,
    vx: 0,
    vy: 0,
    targetX: null,
    tilt: 0,
    facing: 1,
    walkPhase: 0,
    idlePhase: 0
  };

  // Input
  const keys = { left: false, right: false, up: false, down: false };

  // Split-Lane Conservatory & Multiple Thermopile Networks
  const LOWER_LANE_Y = H - 34;
  const UPPER_LANE_Y = H - 230;

  // Network 0: Lower Ground Lane | Network 1: Upper Mezzanine Lane
  const floraTiles = [
    { id: 0, network: 0, x: 200, y: LOWER_LANE_Y, w: 58, h: 16, charge: 45, leafAngle: -0.2, cooldown: 0 },
    { id: 1, network: 0, x: 550, y: LOWER_LANE_Y, w: 58, h: 16, charge: 30, leafAngle: 0, cooldown: 0 },
    { id: 2, network: 0, x: 900, y: LOWER_LANE_Y, w: 58, h: 16, charge: 45, leafAngle: 0.2, cooldown: 0 },
    { id: 3, network: 1, x: 280, y: UPPER_LANE_Y, w: 58, h: 16, charge: 40, leafAngle: -0.15, cooldown: 0 },
    { id: 4, network: 1, x: 550, y: UPPER_LANE_Y, w: 58, h: 16, charge: 25, leafAngle: 0, cooldown: 0 },
    { id: 5, network: 1, x: 820, y: UPPER_LANE_Y, w: 58, h: 16, charge: 40, leafAngle: 0.15, cooldown: 0 }
  ];

  // Unstable Floor Tiles (crumble 2.0s after being stepped on)
  const unstableTiles = [
    { x: 375, y: LOWER_LANE_Y, w: 48, h: 16, state: 'intact', timer: 2.0, respawnTimer: 0 },
    { x: 725, y: LOWER_LANE_Y, w: 48, h: 16, state: 'intact', timer: 2.0, respawnTimer: 0 },
    { x: 415, y: UPPER_LANE_Y, w: 48, h: 16, state: 'intact', timer: 2.0, respawnTimer: 0 },
    { x: 685, y: UPPER_LANE_Y, w: 48, h: 16, state: 'intact', timer: 2.0, respawnTimer: 0 }
  ];

  let energyPulses = [];
  const auxDoors = [
    { open: 0, unlocked: false, laneY: LOWER_LANE_Y, side: 'left', network: 0 },
    { open: 0, unlocked: false, laneY: UPPER_LANE_Y, side: 'right', network: 1 }
  ];
  let activatedNetworks = [false, false];

  // Entities
  let items = [];
  let sporeDrifts = [];
  let sporeSpawnTimer = 4.5;
  let particles = [];
  let popups = [];
  const embers = Array.from({ length: 20 }, () => ({
    x: 40 + Math.random() * (W - 80),
    y: H - 28 - Math.random() * 140,
    r: 1.2 + Math.random() * 2,
    vy: -18 - Math.random() * 26,
    vx: (Math.random() - 0.5) * 14,
    alpha: 0.45 + Math.random() * 0.45
  }));
  const pollen = Array.from({ length: 28 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: 1 + Math.random() * 2.2,
    vy: -8 - Math.random() * 14,
    vx: (Math.random() - 0.5) * 10,
    alpha: 0.2 + Math.random() * 0.45
  }));

  bestEl.textContent = bestScore;

  function resetGame() {
    score = 0;
    combo = 1;
    emberCount = selectedLevel === 2 ? 0 : 1;
    lives = 3;
    thermopile = 25;
    bloomTimer = 0;
    elapsed = 0;
    spawnTimer = 0.4;
    items = [];
    sporeDrifts = [];
    sporeSpawnTimer = 4.5;
    particles = [];
    popups = [];
    energyPulses = [];
    auxDoors.forEach((d) => {
      d.open = 0;
      d.unlocked = false;
    });
    activatedNetworks = [false, false];
    floraTiles.forEach((t, idx) => {
      t.charge = selectedLevel === 2 ? 20 : idx % 2 === 0 ? 45 : 20;
      t.cooldown = 0;
    });
    unstableTiles.forEach((u) => {
      u.state = 'intact';
      u.timer = 2.0;
      u.respawnTimer = 0;
    });
    player.x = W / 2;
    player.targetX = null;
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    isTutorial = false;
    resetGame();
    state = 'playing';
    startOverlay.classList.remove('active');
    pauseOverlay.classList.remove('active');
    levelCompleteOverlay.classList.remove('active');
    gameoverOverlay.classList.remove('active');
  }

  function startTutorial() {
    ensureAudio();
    isTutorial = true;
    tutorialStep = 0;
    tutorialMoveDist = 0;
    resetGame();
    emberCount = 0;
    updateHUD();
    state = 'playing';
    startOverlay.classList.remove('active');
    pauseOverlay.classList.remove('active');
    levelCompleteOverlay.classList.remove('active');
    gameoverOverlay.classList.remove('active');
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      pauseOverlay.classList.add('active');
    } else if (state === 'paused') {
      state = 'playing';
      pauseOverlay.classList.remove('active');
      lastTime = performance.now();
    }
  }

  function triggerLevelComplete() {
    state = 'levelcomplete';
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    completeScoreEl.textContent = score;
    completeBestEl.textContent = bestScore;
    bestEl.textContent = bestScore;
    levelCompleteOverlay.classList.add('active');
    playBloomSound();
  }

  function triggerGameOver() {
    state = 'gameover';
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    finalScoreEl.textContent = score;
    finalBestEl.textContent = bestScore;
    bestEl.textContent = bestScore;
    gameoverOverlay.classList.add('active');
    playTone(180, 0.45, 'sawtooth', 0.12, 70);
  }

  function activateSolarBloom() {
    if (thermopile < 100 || bloomTimer > 0 || state !== 'playing') return;
    thermopile = 0;
    bloomTimer = 5.5;
    playBloomSound();
    addPopup(player.x, player.y - 36, 'SOLAR BLOOM! x2', '#fde047');

    // Convert all existing hazards on screen into bonus sunbeams
    items.forEach(item => {
      if (item.type === 'frost' || item.type === 'blight') {
        item.type = 'sun';
        item.vy *= 0.8;
        spawnBurst(item.x, item.y, '#fde047', 10);
      }
    });
    updateHUD();
  }

  function updateHUD() {
    levelEl.textContent = isTutorial ? 'TUTORIAL' : `LVL ${selectedLevel}`;
    const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const secs = String(Math.floor(elapsed % 60)).padStart(2, '0');
    timeEl.textContent = `${mins}:${secs}`;

    scoreEl.textContent = score;
    bestEl.textContent = bestScore;
    comboEl.textContent = `x${combo}`;
    emberEl.textContent = `🔥 ${emberCount}`;

    const activeCount = (activatedNetworks[0] ? 1 : 0) + (activatedNetworks[1] ? 1 : 0);
    const doorsOpen = auxDoors[0].open > 0.5 && auxDoors[1].open > 0.5;
    networkStatusEl.textContent = doorsOpen ? 'OPEN' : `${activeCount}/2`;
    networkStatusEl.style.color = doorsOpen ? '#4ade80' : '#f5cd79';

    const tempC = Math.round(16 + (thermopile / 100) * 24 + (bloomTimer > 0 ? 12 : 0));
    tempEl.textContent = `${tempC}°C`;
    thermopileFill.style.width = `${Math.min(100, Math.max(0, thermopile))}%`;

    if (thermopile >= 100 && bloomTimer <= 0) {
      thermopileFill.classList.add('ready');
      bloomHint.classList.add('visible');
    } else {
      thermopileFill.classList.remove('ready');
      bloomHint.classList.remove('visible');
    }

    livesEl.textContent = lives > 0 ? '🌿'.repeat(lives) : '🥀';
  }

  function spawnBurst(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 150;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2 + Math.random() * 3.5,
        color,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8
      });
    }
  }

  function addPopup(x, y, text, color) {
    popups.push({
      x,
      y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9
    });
  }

  function spawnItem() {
    const difficulty = Math.min(1, elapsed / 75);
    const levelBoost = selectedLevel === 2 ? 0.28 : 0;
    const roll = Math.random();
    let type = 'sun';

    const hazardChance = 0.22 + difficulty * 0.22 + levelBoost * 0.45;
    if (roll < hazardChance * 0.62) {
      type = 'frost';
    } else if (roll < hazardChance) {
      type = 'blight';
    } else if (roll < hazardChance + 0.16) {
      type = 'ember';
    } else if (roll < hazardChance + 0.34) {
      type = 'dew';
    } else {
      type = 'sun';
    }

    const r = type === 'sun' ? 15 : type === 'dew' ? 13 : 15;
    const baseSpeed = (145 + difficulty * 145 + Math.random() * 65) * (selectedLevel === 2 ? 1.25 : 1);

    items.push({
      x: 34 + Math.random() * (W - 68),
      y: -24,
      r,
      type,
      vy: baseSpeed,
      vx: (Math.random() - 0.5) * (type === 'blight' ? 75 : 28),
      phase: Math.random() * Math.PI * 2
    });
  }

  function activateNetworkFromTile(tileIndex) {
    const tile = floraTiles[tileIndex];
    if (!tile || tile.cooldown > 0) return;
    if (emberCount < 1) {
      addPopup(tile.x, tile.y - 30, 'NEED 1 EMBER!', '#fb923c');
      playTone(220, 0.12, 'triangle', 0.08, 160);
      return;
    }

    emberCount -= 1;
    tile.cooldown = 2.2;
    activatedNetworks[tile.network] = true;
    tile.charge = Math.min(100, tile.charge + 35);
    thermopile = Math.min(100, thermopile + 20);
    score += 120;
    addPopup(tile.x, tile.y - 34, '⚡ NETWORK ACTIVATED! +120', '#fde047');
    playBloomSound();

    // Send step-by-step energy waves through connected tiles in the same network
    const netTiles = floraTiles.filter((t) => t.network === tile.network);
    const netPos = netTiles.findIndex((t) => t.id === tile.id);
    if (netPos > 0) {
      energyPulses.push({ fromIdx: tile.id, toIdx: netTiles[netPos - 1].id, dir: -1, network: tile.network, t: 0, amount: 35 });
    }
    if (netPos < netTiles.length - 1) {
      energyPulses.push({ fromIdx: tile.id, toIdx: netTiles[netPos + 1].id, dir: 1, network: tile.network, t: 0, amount: 35 });
    }

    // Purify nearby hazards & spore drifts above the conservatory floor
    for (let k = items.length - 1; k >= 0; k--) {
      const item = items[k];
      if ((item.type === 'frost' || item.type === 'blight') && item.y > H * 0.45) {
        spawnBurst(item.x, item.y, '#fde047', 12);
        addPopup(item.x, item.y - 10, '+80 ZAPPED', '#fde047');
        score += 80;
        items.splice(k, 1);
      }
    }
    for (let s = sporeDrifts.length - 1; s >= 0; s--) {
      const sp = sporeDrifts[s];
      if (Math.hypot(sp.x - tile.x, sp.y - tile.y) < 260) {
        spawnBurst(sp.x, sp.y, '#fde047', 12);
        addPopup(sp.x, sp.y - 10, '+100 PURIFIED', '#fde047');
        score += 100;
        sporeDrifts.splice(s, 1);
      }
    }
    updateHUD();
  }

  function update(dt) {
    const prevSec = Math.floor(elapsed);
    elapsed += dt;
    if (state === 'playing' && Math.floor(elapsed) !== prevSec) {
      const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const secs = String(Math.floor(elapsed % 60)).padStart(2, '0');
      timeEl.textContent = `${mins}:${secs}`;
    }

    // Floating pollen & rising embers always animate
    for (const p of pollen) {
      p.y += p.vy * dt;
      p.x += p.vx * dt;
      if (p.y < -10) {
        p.y = H + 10;
        p.x = Math.random() * W;
      }
      if (p.x < 0) p.x = W;
      if (p.x > W) p.x = 0;
    }

    for (const e of embers) {
      e.y += e.vy * dt;
      e.x += (e.vx + Math.sin(elapsed * 2 + e.x * 0.05) * 8) * dt;
      if (e.y < H - 210) {
        e.y = H - 26;
        e.x = 40 + Math.random() * (W - 80);
      }
    }

    if (state !== 'playing') return;

    // Solar Bloom countdown
    if (bloomTimer > 0) {
      bloomTimer = Math.max(0, bloomTimer - dt);
    }

    // Smooth keyboard & pointer movement with acceleration + damping
    const prevX = player.x;
    const moveDirX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const moveDirY = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

    if (moveDirX !== 0) {
      player.targetX = null;
      player.vx += moveDirX * player.accel * dt;
      player.vx = Math.max(-player.maxSpeed, Math.min(player.maxSpeed, player.vx));
    } else if (player.targetX !== null) {
      const diff = player.targetX - player.x;
      player.vx = diff * 14;
      if (Math.abs(diff) < 1) player.vx = 0;
    } else {
      player.vx *= Math.exp(-player.friction * dt);
      if (Math.abs(player.vx) < 4) player.vx = 0;
    }

    if (moveDirY !== 0) {
      player.vy += moveDirY * (player.accel * 0.65) * dt;
      player.vy = Math.max(-260, Math.min(260, player.vy));
    } else {
      player.vy *= Math.exp(-player.friction * dt);
      if (Math.abs(player.vy) < 4) player.vy = 0;
    }

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    const halfW = player.w / 2;
    player.x = Math.max(halfW + 10, Math.min(W - halfW - 10, player.x));
    player.y = Math.max(UPPER_LANE_Y - 52, Math.min(LOWER_LANE_Y - 18, player.y));

    const dxMove = player.x - prevX;
    player.tilt = Math.max(-0.16, Math.min(0.16, player.vx * 0.00028));

    if (Math.abs(player.vx) > 25) {
      player.facing = player.vx > 0 ? 1 : -1;
      player.walkPhase += dt * (8 + Math.abs(player.vx) * 0.015);
    } else {
      player.walkPhase = 0;
    }
    player.idlePhase += dt * 3.5;

    // Tutorial progression
    if (isTutorial) {
      if (tutorialStep === 0) {
        tutorialMoveDist += Math.abs(dxMove);
        if (tutorialMoveDist >= 160) {
          tutorialStep = 1;
          items.push({ x: W / 2, y: -20, r: 15, type: 'ember', vy: 110, vx: 0, phase: 0 });
          addPopup(player.x, player.y - 40, '✓ MOVEMENT LEARNED!', '#4ade80');
        }
      } else if (tutorialStep === 1 && items.length === 0 && emberCount < 1) {
        // Respawn tutorial ember if missed
        items.push({ x: 200 + Math.random() * (W - 400), y: -20, r: 15, type: 'ember', vy: 110, vx: 0, phase: 0 });
      }
    }

    // Spawning (disabled during tutorial)
    if (!isTutorial) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnItem();
        const minInterval = 0.28;
        const maxInterval = Math.max(0.42, 0.95 - elapsed * 0.006);
        spawnTimer = minInterval + Math.random() * (maxInterval - minInterval);
      }
    }

    // Update items & collisions
    const mult = (bloomTimer > 0 ? 2 : 1) * (selectedLevel === 2 ? 1.5 : 1);

    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      item.phase += dt * 4;
      item.y += item.vy * dt;
      item.x += (item.vx + Math.sin(item.phase) * 18) * dt;

      if (item.x < item.r + 8 || item.x > W - item.r - 8) {
        item.vx *= -1;
        item.x = Math.max(item.r + 8, Math.min(W - item.r - 8, item.x));
      }

      // Magnetize good items during Solar Bloom
      if (bloomTimer > 0 && (item.type === 'sun' || item.type === 'dew')) {
        const dx = player.x - item.x;
        const dy = player.y - item.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 220 && dist > 1) {
          item.x += (dx / dist) * 240 * dt;
          item.y += (dy / dist) * 240 * dt;
        }
      }

      // Proper circle-vs-AABB collision with collector dish & caretaker body
      const dishHit = circleIntersectsRect(
        item.x, item.y, item.r,
        player.x - halfW, player.y - player.h / 2, player.w, player.h
      );
      const bodyHit = circleIntersectsRect(
        item.x, item.y, item.r,
        player.x - player.bodyW / 2, player.y + 4, player.bodyW, player.bodyH
      );

      if (dishHit || bodyHit) {
        if (item.type === 'sun') {
          const pts = 100 * combo * mult;
          score += pts;
          thermopile = Math.min(100, thermopile + 12);
          spawnBurst(item.x, item.y, '#fbbf24', 14);
          addPopup(item.x, item.y - 12, `+${pts}`, '#fde047');
          playTone(523.25 + combo * 25, 0.14, 'sine', 0.1, 660);
        } else if (item.type === 'ember') {
          emberCount += 1;
          const pts = 75 * mult;
          score += pts;
          spawnBurst(item.x, item.y, '#fb923c', 14);
          addPopup(item.x, item.y - 12, `🔥 +1 EMBER`, '#fdba74');
          playTone(493.88, 0.16, 'triangle', 0.11, 659.25);
          if (isTutorial && tutorialStep === 1) {
            tutorialStep = 2;
            addPopup(player.x, player.y - 40, '✓ EMBER COLLECTED!', '#4ade80');
          }
        } else if (item.type === 'dew') {
          combo = Math.min(8, combo + 1);
          const pts = 150 * combo * mult;
          score += pts;
          thermopile = Math.min(100, thermopile + 6);
          spawnBurst(item.x, item.y, '#38bdf8', 16);
          addPopup(item.x, item.y - 12, `+${pts} (x${combo})`, '#7dd3fc');
          playTone(659.25, 0.16, 'triangle', 0.11, 880);
        } else if (item.type === 'frost') {
          if (bloomTimer > 0) {
            score += 120;
            spawnBurst(item.x, item.y, '#fde047', 12);
            addPopup(item.x, item.y - 12, 'MELTED +120', '#fde047');
            playTone(440, 0.1, 'sine', 0.08);
          } else {
            lives -= 1;
            combo = 1;
            thermopile = Math.max(0, thermopile - 18);
            spawnBurst(item.x, item.y, '#bae6fd', 18);
            addPopup(item.x, item.y - 12, 'CHILLED!', '#bae6fd');
            playTone(190, 0.22, 'sawtooth', 0.11, 110);
          }
        } else if (item.type === 'blight') {
          if (bloomTimer > 0) {
            score += 150;
            spawnBurst(item.x, item.y, '#fde047', 12);
            addPopup(item.x, item.y - 12, 'PURIFIED +150', '#fde047');
          } else {
            lives -= 1;
            combo = 1;
            thermopile = Math.max(0, thermopile - 25);
            spawnBurst(item.x, item.y, '#c084fc', 18);
            addPopup(item.x, item.y - 12, 'BLIGHT!', '#e879f9');
            playTone(150, 0.25, 'square', 0.09, 95);
          }
        }

        items.splice(i, 1);
        updateHUD();
        if (lives <= 0) {
          triggerGameOver();
          return;
        }
        continue;
      }

      // Missed at bottom
      if (item.y - item.r > H) {
        if (item.type === 'sun' || item.type === 'dew') {
          combo = 1;
          updateHUD();
        }
        items.splice(i, 1);
      }
    }

    // Update Pressed-Flora Thermopile Network
    for (let i = 0; i < floraTiles.length; i++) {
      const tile = floraTiles[i];
      if (tile.cooldown > 0) tile.cooldown = Math.max(0, tile.cooldown - dt);

      // Ambient trickle charge from conservatory embers
      tile.charge = Math.min(100, tile.charge + dt * 2.5);

      // Player standing on / near a pressed-flora tile transfers energy
      const onTile = Math.abs(player.x - tile.x) < tile.w * 0.65 && Math.abs(player.y - (tile.y - 28)) < 38;
      if (onTile && tile.charge >= 30 && tile.cooldown <= 0) {
        const transfer = Math.round(tile.charge * 0.45);
        tile.charge -= transfer;
        tile.cooldown = 1.6;
        thermopile = Math.min(100, thermopile + Math.round(transfer * 0.55));
        score += 50;
        addPopup(tile.x, tile.y - 26, `⚡ +${Math.round(transfer * 0.55)} HEAT`, '#fbbf24');
        playTone(587.33, 0.14, 'triangle', 0.08, 740);

        const netTiles = floraTiles.filter((t) => t.network === tile.network);
        const netPos = netTiles.findIndex((t) => t.id === tile.id);
        if (netPos > 0) {
          energyPulses.push({ fromIdx: tile.id, toIdx: netTiles[netPos - 1].id, dir: -1, network: tile.network, t: 0, amount: 12 });
        }
        if (netPos < netTiles.length - 1) {
          energyPulses.push({ fromIdx: tile.id, toIdx: netTiles[netPos + 1].id, dir: 1, network: tile.network, t: 0, amount: 12 });
        }
        updateHUD();
      }
    }

    // Update energy pulses hopping step-by-step through connected tiles
    for (let i = energyPulses.length - 1; i >= 0; i--) {
      const p = energyPulses[i];
      p.t += dt * 3.2;
      if (p.t >= 1) {
        const target = floraTiles[p.toIdx];
        if (target) {
          target.charge = Math.min(100, target.charge + p.amount);
          spawnBurst(target.x, target.y, '#fde047', 6);
          if (p.dir && p.network !== undefined) {
            const netTiles = floraTiles.filter((t) => t.network === p.network);
            const netPos = netTiles.findIndex((t) => t.id === p.toIdx);
            const nextPos = netPos + p.dir;
            if (nextPos >= 0 && nextPos < netTiles.length) {
              energyPulses.push({ fromIdx: p.toIdx, toIdx: netTiles[nextPos].id, dir: p.dir, network: p.network, t: 0, amount: p.amount });
            }
          }
        }
        energyPulses.splice(i, 1);
      }
    }

    // Check both thermopile networks independently for their respective Auxiliary Doors
    for (const door of auxDoors) {
      const netTiles = floraTiles.filter((t) => t.network === door.network);
      const avgCharge = netTiles.reduce((sum, t) => sum + t.charge, 0) / netTiles.length;
      const shouldOpen = avgCharge >= 70;
      door.open += ((shouldOpen ? 1 : 0) - door.open) * Math.min(1, dt * 4);

      if (shouldOpen && !door.unlocked) {
        door.unlocked = true;
        score += 250;
        addPopup(door.side === 'left' ? 120 : W - 120, door.laneY - 120, '🚪 AUXILIARY DOOR OPEN! +250', '#4ade80');
        playBloomSound();
        if (isTutorial && tutorialStep === 2) {
          tutorialStep = 3;
        }
        updateHUD();
      } else if (!shouldOpen && door.unlocked && door.open < 0.1) {
        door.unlocked = false;
      }

      // Check if player reached an open Auxiliary Exit Door (requires BOTH networks powered & doors open)
      const bothReady =
        activatedNetworks[0] &&
        activatedNetworks[1] &&
        auxDoors[0].open > 0.5 &&
        auxDoors[1].open > 0.5;

      if (door.open > 0.5) {
        const atDoorX = door.side === 'left' ? player.x <= 62 : player.x >= W - 62;
        const atDoorY = Math.abs(player.y - (door.laneY - 28)) < 55;
        if (atDoorX && atDoorY) {
          if (bothReady) {
            triggerLevelComplete();
            return;
          } else {
            const count = (activatedNetworks[0] ? 1 : 0) + (activatedNetworks[1] ? 1 : 0);
            addPopup(player.x, player.y - 36, `POWER BOTH NETWORKS (${count}/2)!`, '#fbbf24');
          }
        }
      }
    }

    // Update Unstable Floor Tiles (crumble exactly 2.0s after player steps on them)
    for (const u of unstableTiles) {
      const onUnstable = Math.abs(player.x - u.x) < u.w * 0.55 && Math.abs(player.y - (u.y - 28)) < 38;

      if (u.state === 'intact' && onUnstable) {
        u.state = 'crumbling';
        u.timer = 2.0;
        playTone(160, 0.08, 'triangle', 0.06, 120);
      } else if (u.state === 'crumbling') {
        u.timer -= dt;
        if (u.timer <= 0) {
          u.state = 'crumbled';
          u.respawnTimer = 5.0;
          spawnBurst(u.x, u.y + 4, '#a8a29e', 16);
          playTone(120, 0.22, 'sawtooth', 0.1, 65);
          if (onUnstable) {
            lives -= 1;
            combo = 1;
            addPopup(u.x, u.y - 24, 'CRUMBLED!', '#f87171');
            updateHUD();
            if (lives <= 0) {
              triggerGameOver();
              return;
            }
          }
        }
      } else if (u.state === 'crumbled') {
        u.respawnTimer -= dt;
        if (u.respawnTimer <= 0) {
          u.state = 'intact';
          u.timer = 2.0;
        }
      }
    }

    // Spawn & update moving Spore Drift contamination
    if (!isTutorial) {
      sporeSpawnTimer -= dt;
      if (sporeSpawnTimer <= 0) {
        const waveCount = selectedLevel === 2 ? 2 : 1;
        for (let w = 0; w < waveCount; w++) {
          const fromLeft = w === 0 ? Math.random() < 0.5 : w % 2 === 0;
          const targetTile = floraTiles[Math.floor(Math.random() * floraTiles.length)];
          const targetPlayer = selectedLevel === 2 ? w === 0 : Math.random() < 0.45;
          sporeDrifts.push({
            x: fromLeft ? -20 : W + 20,
            y: 120 + Math.random() * (H - 220),
            r: 14,
            speed: (selectedLevel === 2 ? 105 : 70) + Math.random() * 25,
            targetPlayer,
            targetTile,
            phase: Math.random() * Math.PI * 2
          });
        }
        sporeSpawnTimer = selectedLevel === 2 ? 3.4 : 5.8;
      }
    }

    for (let i = sporeDrifts.length - 1; i >= 0; i--) {
      const sp = sporeDrifts[i];
      sp.phase += dt * 4;
      const tx = sp.targetPlayer ? player.x : sp.targetTile.x;
      const ty = sp.targetPlayer ? player.y : sp.targetTile.y;
      const dx = tx - sp.x;
      const dy = ty - sp.y;
      const dist = Math.hypot(dx, dy) || 1;

      sp.x += ((dx / dist) * sp.speed + Math.cos(sp.phase) * 18) * dt;
      sp.y += ((dy / dist) * sp.speed + Math.sin(sp.phase) * 18) * dt;

      // Hit player
      if (circleIntersectsRect(sp.x, sp.y, sp.r, player.x - player.bodyW / 2, player.y, player.bodyW, player.bodyH)) {
        lives -= 1;
        combo = 1;
        spawnBurst(sp.x, sp.y, '#c084fc', 16);
        addPopup(sp.x, sp.y - 16, 'SPORE CONTAMINATION!', '#e879f9');
        playTone(140, 0.24, 'sawtooth', 0.1, 80);
        sporeDrifts.splice(i, 1);
        updateHUD();
        if (lives <= 0) {
          triggerGameOver();
          return;
        }
        continue;
      }

      // Contaminate target thermopile tile
      if (!sp.targetPlayer && Math.hypot(sp.x - sp.targetTile.x, sp.y - sp.targetTile.y) < 22) {
        sp.targetTile.charge = Math.max(0, sp.targetTile.charge - 30);
        spawnBurst(sp.targetTile.x, sp.targetTile.y, '#c084fc', 14);
        addPopup(sp.targetTile.x, sp.targetTile.y - 24, 'CONTAMINATED! -30', '#e879f9');
        playTone(160, 0.18, 'square', 0.08, 100);
        sporeDrifts.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Update popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 36 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }
  }

  function drawGreenhouseBackground() {
    // Sky / Glasshouse atmosphere
    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    if (bloomTimer > 0) {
      skyGrad.addColorStop(0, '#2a4a24');
      skyGrad.addColorStop(0.55, '#193822');
      skyGrad.addColorStop(1, '#0d2116');
    } else {
      skyGrad.addColorStop(0, '#143225');
      skyGrad.addColorStop(0.6, '#0f271c');
      skyGrad.addColorStop(1, '#091710');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    // Glass wall panels & subtle reflections
    ctx.save();
    for (let x = 0; x < W; x += 150) {
      const paneGrad = ctx.createLinearGradient(x, 0, x + 150, H - 34);
      paneGrad.addColorStop(0, 'rgba(186, 230, 253, 0.05)');
      paneGrad.addColorStop(0.5, 'rgba(164, 212, 160, 0.02)');
      paneGrad.addColorStop(1, 'rgba(186, 230, 253, 0.04)');
      ctx.fillStyle = paneGrad;
      ctx.fillRect(x + 2, 0, 146, H - 34);
    }

    // Ironwork mullions & Victorian glass arches
    ctx.strokeStyle = 'rgba(164, 212, 160, 0.18)';
    ctx.lineWidth = 2.5;
    for (let x = 0; x <= W; x += 150) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H - 34);
      ctx.stroke();
      if (x < W) {
        ctx.beginPath();
        ctx.arc(x + 75, 85, 75, Math.PI, 0);
        ctx.stroke();
      }
    }
    for (let y = 85; y < H - 40; y += 115) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    // Warm diagonal sunbeams through glass roof
    ctx.save();
    ctx.globalAlpha = bloomTimer > 0 ? 0.15 : 0.07;
    ctx.fillStyle = '#fde68a';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      const x0 = 90 + i * 210;
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + 85, 0);
      ctx.lineTo(x0 - 65, H - 34);
      ctx.lineTo(x0 - 150, H - 34);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Thermopile copper/brass network along walls & floor
    ctx.save();
    const pulse = 0.65 + 0.35 * Math.sin(elapsed * 3.2);
    ctx.strokeStyle = 'rgba(212, 163, 72, 0.38)';
    ctx.lineWidth = 3;
    // Horizontal main conduit
    ctx.beginPath();
    ctx.moveTo(20, H - 42);
    ctx.lineTo(W - 20, H - 42);
    ctx.stroke();
    // Vertical thermopile risers
    [75, 225, 375, 525, 675, 825].forEach((nx, idx) => {
      const topY = 140 + (idx % 2) * 55;
      ctx.beginPath();
      ctx.moveTo(nx, H - 42);
      ctx.lineTo(nx, topY);
      ctx.stroke();

      // Glowing thermopile node
      ctx.fillStyle = bloomTimer > 0
        ? `rgba(253, 224, 71, ${0.75 * pulse})`
        : `rgba(245, 158, 11, ${0.55 * pulse})`;
      ctx.beginPath();
      ctx.arc(nx, topY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // Hanging botanical baskets
    [150, 450, 750].forEach((bx) => {
      ctx.strokeStyle = 'rgba(212, 163, 72, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, 34);
      ctx.stroke();

      ctx.fillStyle = '#1b4332';
      ctx.beginPath();
      ctx.arc(bx, 46, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d6a4f';
      ctx.beginPath();
      ctx.ellipse(bx - 12, 54, 12, 6, -0.4, 0, Math.PI * 2);
      ctx.ellipse(bx + 12, 54, 12, 6, 0.4, 0, Math.PI * 2);
      ctx.fill();
    });

    // Lush green plants & terracotta pots along conservatory floor
    [55, 185, 715, 845].forEach((px, idx) => {
      const scale = idx === 0 || idx === 3 ? 1.15 : 0.9;
      // Leaves
      ctx.fillStyle = '#1b4332';
      for (let a = -2; a <= 2; a++) {
        ctx.save();
        ctx.translate(px, H - 56);
        ctx.rotate(a * 0.32);
        ctx.beginPath();
        ctx.ellipse(0, -18 * scale, 7 * scale, 22 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#40916c';
      for (let a = -1; a <= 1; a++) {
        ctx.save();
        ctx.translate(px, H - 56);
        ctx.rotate(a * 0.25);
        ctx.beginPath();
        ctx.ellipse(0, -15 * scale, 4.5 * scale, 16 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Terracotta pot
      ctx.fillStyle = '#9c4221';
      ctx.beginPath();
      ctx.moveTo(px - 14, H - 56);
      ctx.lineTo(px + 14, H - 56);
      ctx.lineTo(px + 10, H - 34);
      ctx.lineTo(px - 10, H - 34);
      ctx.closePath();
      ctx.fill();
    });

    // Upper Mezzanine Lane walkway
    ctx.fillStyle = '#292524';
    ctx.fillRect(40, UPPER_LANE_Y, W - 80, 14);
    ctx.fillStyle = '#d4a348';
    ctx.fillRect(40, UPPER_LANE_Y, W - 80, 2);

    // Conservatory floor tiles
    const floorY = H - 34;
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, floorY, W, 34);
    const tileW = 36;
    for (let tx = 0; tx < W; tx += tileW) {
      const isAlt = (tx / tileW) % 2 === 0;
      ctx.fillStyle = isAlt ? '#292524' : '#3f2e21';
      ctx.fillRect(tx + 1, floorY + 2, tileW - 2, 15);
      ctx.fillStyle = isAlt ? '#3f2e21' : '#292524';
      ctx.fillRect(tx + 1, floorY + 18, tileW - 2, 15);
    }
    ctx.fillStyle = '#d4a348';
    ctx.fillRect(0, floorY, W, 2);

    // Glowing ember braziers on the floor
    [290, 610].forEach((ex) => {
      const emberGlow = ctx.createRadialGradient(ex, floorY, 2, ex, floorY, 28);
      emberGlow.addColorStop(0, 'rgba(251, 146, 60, 0.75)');
      emberGlow.addColorStop(0.5, 'rgba(234, 88, 12, 0.25)');
      emberGlow.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = emberGlow;
      ctx.beginPath();
      ctx.arc(ex, floorY, 28, 0, Math.PI * 2);
      ctx.fill();
    });

    // Rising glowing embers
    for (const e of embers) {
      ctx.fillStyle = `rgba(251, 146, 60, ${e.alpha})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fill();
    }

    drawFloraNetwork();
    drawUnstableTiles();
    drawAuxiliaryDoors();

    // Floating pollen
    for (const p of pollen) {
      ctx.fillStyle = `rgba(253, 230, 138, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFloraNetwork() {
    // Connected copper conduits for each thermopile network
    ctx.save();
    ctx.strokeStyle = 'rgba(212, 163, 72, 0.55)';
    ctx.lineWidth = 3;
    [0, 1].forEach((netId) => {
      const netTiles = floraTiles.filter((t) => t.network === netId);
      ctx.beginPath();
      netTiles.forEach((tile, idx) => {
        if (idx === 0) ctx.moveTo(tile.x, tile.y + 4);
        else ctx.lineTo(tile.x, tile.y + 4);
      });
      ctx.stroke();
    });

    // Animated energy pulses & glowing trails along conduits
    for (const p of energyPulses) {
      const a = floraTiles[p.fromIdx];
      const b = floraTiles[p.toIdx];
      if (!a || !b) continue;
      const px = a.x + (b.x - a.x) * p.t;
      const py = a.y + 4;

      // Active conduit segment highlight
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, py);
      ctx.lineTo(px, py);
      ctx.stroke();

      // Trailing energy sparks
      for (let s = 1; s <= 3; s++) {
        const st = Math.max(0, p.t - s * 0.08);
        const sx = a.x + (b.x - a.x) * st;
        ctx.fillStyle = `rgba(251, 191, 36, ${0.65 - s * 0.18})`;
        ctx.beginPath();
        ctx.arc(sx, py, 4.5 - s * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Leading energy orb
      ctx.fillStyle = '#fef08a';
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    // Pressed-flora tiles
    for (const tile of floraTiles) {
      const ratio = tile.charge / 100;
      const isReady = tile.charge >= 30 && tile.cooldown <= 0;

      // Tile base
      const playerOnTile = Math.abs(player.x - tile.x) < tile.w * 0.65 && Math.abs(player.y - (tile.y - 28)) < 38;
      ctx.fillStyle = playerOnTile ? '#2b593d' : isReady ? '#1e3f2b' : '#16281d';
      ctx.strokeStyle = playerOnTile ? '#fde047' : isReady ? '#f5cd79' : 'rgba(212, 163, 72, 0.45)';
      ctx.lineWidth = playerOnTile || isReady ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.roundRect(tile.x - tile.w / 2, tile.y - 4, tile.w, tile.h, 5);
      ctx.fill();
      ctx.stroke();

      if (playerOnTile && tile.cooldown <= 0 && state === 'playing') {
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 11px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('[E] ACTIVATE', tile.x, tile.y - 10);
      }

      // Pressed-flora leaf imprint
      ctx.save();
      ctx.translate(tile.x, tile.y + 4);
      ctx.rotate(tile.leafAngle);
      ctx.fillStyle = isReady ? '#4ade80' : '#2d6a4f';
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Charge bar on tile
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(tile.x - 20, tile.y + 9, 40, 3);
      ctx.fillStyle = isReady ? '#fbbf24' : '#34d399';
      ctx.fillRect(tile.x - 20, tile.y + 9, 40 * ratio, 3);
    }
    ctx.restore();
  }

  function drawUnstableTiles() {
    for (const u of unstableTiles) {
      if (u.state === 'crumbled') {
        // Dark gap where tile crumbled
        ctx.fillStyle = '#090a09';
        ctx.fillRect(u.x - u.w / 2, u.y - 2, u.w, u.h);
        continue;
      }

      const urgency = u.state === 'crumbling' ? 1 - Math.max(0, u.timer) / 2.0 : 0;
      const pulse = u.state === 'crumbling' ? 0.5 + 0.5 * Math.sin(elapsed * (12 + urgency * 14)) : 0;
      const shakeX = u.state === 'crumbling' ? (Math.random() - 0.5) * (3 + urgency * 4) : 0;
      const shakeY = u.state === 'crumbling' ? (Math.random() - 0.5) * (1.5 + urgency * 2) : 0;

      ctx.save();
      ctx.translate(shakeX, shakeY);

      // Pulsing warning aura before crumbling
      if (u.state === 'crumbling') {
        const warnGlow = ctx.createRadialGradient(u.x, u.y + 6, 4, u.x, u.y + 6, 36);
        warnGlow.addColorStop(0, `rgba(248, 113, 113, ${0.45 + 0.35 * pulse})`);
        warnGlow.addColorStop(1, 'rgba(248, 113, 113, 0)');
        ctx.fillStyle = warnGlow;
        ctx.beginPath();
        ctx.arc(u.x, u.y + 6, 36, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = u.state === 'crumbling'
        ? `rgba(${124 + Math.round(110 * pulse)}, 45, 18, 0.95)`
        : '#57534e';
      ctx.strokeStyle = u.state === 'crumbling' ? '#fca5a5' : '#a8a29e';
      ctx.lineWidth = u.state === 'crumbling' ? 2 : 1.5;
      ctx.beginPath();
      ctx.roundRect(u.x - u.w / 2, u.y - 2, u.w, u.h, 3);
      ctx.fill();
      ctx.stroke();

      // Cracks (glowing red-orange when crumbling)
      ctx.strokeStyle = u.state === 'crumbling'
        ? `rgba(254, 202, 202, ${0.65 + 0.35 * pulse})`
        : 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = u.state === 'crumbling' ? 1.6 : 1.2;
      ctx.beginPath();
      ctx.moveTo(u.x - 10, u.y - 2);
      ctx.lineTo(u.x - 2, u.y + 6);
      ctx.lineTo(u.x + 8, u.y + 12);
      ctx.stroke();

      if (u.state === 'crumbling') {
        // Depleting warning bar
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(u.x - 18, u.y + 10, 36, 3);
        ctx.fillStyle = pulse > 0.5 ? '#fde047' : '#f87171';
        ctx.fillRect(u.x - 18, u.y + 10, 36 * (1 - urgency), 3);

        // Warning icon + countdown
        ctx.fillStyle = pulse > 0.5 ? '#fde047' : '#fca5a5';
        ctx.font = 'bold 11px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`⚠ ${Math.max(0, u.timer).toFixed(1)}s`, u.x, u.y - 8);
      }
      ctx.restore();
    }
  }

  function drawAuxiliaryDoors() {
    const doorH = 104;
    const doorW = 28;

    auxDoors.forEach((d) => {
      const doorY = d.laneY - doorH;
      const doorX = d.side === 'left' ? 10 : W - 10 - doorW;
      const dir = d.side === 'left' ? -1 : 1;
      const slide = d.open * 22;

      ctx.save();
      if (d.open > 0.05) {
        ctx.fillStyle = `rgba(74, 222, 128, ${0.28 * d.open})`;
        ctx.fillRect(doorX, doorY, doorW, doorH);
      }

      ctx.translate(dir * slide, 0);
      ctx.fillStyle = d.open > 0.5 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(22, 53, 38, 0.85)';
      ctx.strokeStyle = d.open > 0.5 ? '#4ade80' : '#d4a348';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(doorX, doorY, doorW, doorH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = d.open > 0.5 ? '#4ade80' : '#fb923c';
      ctx.beginPath();
      ctx.arc(doorX + doorW / 2, doorY - 8, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function circleIntersectsRect(cx, cy, cr, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= cr * cr;
  }

  function drawPlayer() {
    const bob = Math.sin(player.idlePhase) * 1.5;
    const stride = Math.sin(player.walkPhase) * 6;

    ctx.save();
    ctx.translate(player.x, player.y + bob);

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 44 - bob, 24, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated legs & boots
    ctx.strokeStyle = '#3f2e21';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7, 26);
    ctx.lineTo(-8 + stride, 41);
    ctx.moveTo(7, 26);
    ctx.lineTo(8 - stride, 41);
    ctx.stroke();

    // Caretaker coat / botanical apron
    ctx.fillStyle = '#2d6a4f';
    ctx.beginPath();
    ctx.roundRect(-14, 4, 28, 25, 8);
    ctx.fill();
    ctx.fillStyle = '#d4a348';
    ctx.fillRect(-10, 18, 20, 3); // brass belt

    // Head
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(0, -3, 10, 0, Math.PI * 2);
    ctx.fill();

    // Eyes (looking in facing direction)
    ctx.fillStyle = '#1b1612';
    ctx.beginPath();
    ctx.arc(player.facing * 3 - 2, -4, 1.6, 0, Math.PI * 2);
    ctx.arc(player.facing * 3 + 3, -4, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Gardener's wide-brimmed hat
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(0, -10, 16, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-9, -19, 18, 10, 4);
    ctx.fill();

    // Brass Thermopile Collector Dish held aloft
    ctx.save();
    ctx.rotate(player.tilt);

    const glowColor = bloomTimer > 0 ? 'rgba(253, 224, 71, 0.45)' : 'rgba(212, 163, 72, 0.25)';
    ctx.fillStyle = glowColor;
    ctx.beginPath();
    ctx.ellipse(0, -2, player.w * 0.56, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createLinearGradient(-player.w / 2, 0, player.w / 2, 0);
    grad.addColorStop(0, '#9a6b21');
    grad.addColorStop(0.5, '#f5cd79');
    grad.addColorStop(1, '#9a6b21');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(-player.w / 2, -player.h / 2, player.w, player.h, 9);
    ctx.fill();

    // Copper thermal coil core
    ctx.fillStyle = bloomTimer > 0 ? '#fef08a' : '#34d399';
    ctx.beginPath();
    ctx.roundRect(-player.w * 0.3, -4, player.w * 0.6, 8, 4);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  function drawItem(item) {
    ctx.save();
    ctx.translate(item.x, item.y);

    if (item.type === 'sun') {
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, 0, item.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(-3, -3, item.r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'ember') {
      ctx.shadowColor = '#fb923c';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(0, 0, item.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(-3, -3, item.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'dew') {
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(0, -item.r);
      ctx.quadraticCurveTo(item.r, 0, 0, item.r);
      ctx.quadraticCurveTo(-item.r, 0, 0, -item.r);
      ctx.fill();
    } else if (item.type === 'frost') {
      ctx.shadowColor = '#bae6fd';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.5;
      for (let a = 0; a < 3; a++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(-item.r, 0);
        ctx.lineTo(item.r, 0);
        ctx.stroke();
      }
    } else if (item.type === 'blight') {
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#9333ea';
      ctx.beginPath();
      ctx.arc(0, 0, item.r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f0abfc';
      ctx.beginPath();
      ctx.arc(-4, -3, 3, 0, Math.PI * 2);
      ctx.arc(4, 3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawSporeDrifts() {
    for (const sp of sporeDrifts) {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 14;

      // Outer contamination aura
      ctx.fillStyle = 'rgba(168, 85, 247, 0.28)';
      ctx.beginPath();
      ctx.arc(0, 0, sp.r + 5, 0, Math.PI * 2);
      ctx.fill();

      // Core spore cloud
      ctx.fillStyle = '#7e22ce';
      ctx.beginPath();
      ctx.arc(0, 0, sp.r * 0.85, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting micro-spores
      ctx.fillStyle = '#f0abfc';
      for (let a = 0; a < 3; a++) {
        const ang = sp.phase + (a * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * 9, Math.sin(ang) * 9, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function render() {
    drawGreenhouseBackground();

    for (const item of items) {
      drawItem(item);
    }

    drawSporeDrifts();

    drawPlayer();

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Popups
    ctx.font = 'bold 15px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    for (const pop of popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    if (isTutorial && state === 'playing') {
      drawTutorialBanner();
    }
  }

  function drawTutorialBanner() {
    const steps = [
      'STEP 1/3 — MOVEMENT: Use A / D or ← / → to move across the conservatory',
      'STEP 2/3 — EMBER COLLECTION: Catch the falling Cooling Ember (🔥)',
      'STEP 3/3 — THERMOPILE & DOOR: Stand on a Flora Tile & press [E] to open the Auxiliary Door',
      '🎉 TUTORIAL COMPLETE! Press [Enter] to start Level 1'
    ];
    const msg = steps[tutorialStep] || steps[0];

    ctx.save();
    ctx.fillStyle = 'rgba(11, 27, 19, 0.85)';
    ctx.strokeStyle = tutorialStep === 3 ? '#4ade80' : '#d4a348';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 310, 16, 620, 38, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = tutorialStep === 3 ? '#4ade80' : '#fef3c7';
    ctx.font = 'bold 14px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(msg, W / 2, 40);
    ctx.restore();
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0.016);
    lastTime = timestamp;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Event Listeners
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.key === 'ArrowLeft' || key === 'a') {
      e.preventDefault();
      keys.left = true;
    }
    if (e.key === 'ArrowRight' || key === 'd') {
      e.preventDefault();
      keys.right = true;
    }
    if (e.key === 'ArrowUp' || key === 'w') {
      e.preventDefault();
      keys.up = true;
    }
    if (e.key === 'ArrowDown' || key === 's') {
      e.preventDefault();
      keys.down = true;
    }
    if (e.key === ' ') {
      if (state === 'playing') {
        e.preventDefault();
        activateSolarBloom();
      }
    }
    if (key === 'e') {
      if (state === 'playing') {
        const idx = floraTiles.findIndex(
          (t) => Math.abs(player.x - t.x) < t.w * 0.65 && Math.abs(player.y - (t.y - 28)) < 38
        );
        if (idx !== -1) activateNetworkFromTile(idx);
      }
    }
    if (e.key === 'Enter' && isTutorial && tutorialStep === 3) {
      startGame();
    }
    if (key === 'p' || e.key === 'Escape') {
      if (state === 'playing' || state === 'paused') togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (e.key === 'ArrowLeft' || key === 'a') keys.left = false;
    if (e.key === 'ArrowRight' || key === 'd') keys.right = false;
    if (e.key === 'ArrowUp' || key === 'w') keys.up = false;
    if (e.key === 'ArrowDown' || key === 's') keys.down = false;
  });

  function pointerMove(clientX) {
    if (state !== 'playing') return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    player.targetX = (clientX - rect.left) * scaleX;
  }

  canvas.addEventListener('mousemove', (e) => pointerMove(e.clientX));
  canvas.addEventListener('click', () => {
    if (state !== 'playing') return;
    const idx = floraTiles.findIndex(
      (t) => Math.abs(player.x - t.x) < t.w * 0.65 && Math.abs(player.y - (t.y - 28)) < 38
    );
    if (idx !== -1) {
      activateNetworkFromTile(idx);
    } else if (thermopile >= 100 && bloomTimer <= 0) {
      activateSolarBloom();
    }
  });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length > 0) {
      pointerMove(e.touches[0].clientX);
    }
  }, { passive: true });

  muteBtn.addEventListener('click', () => {
    isMuted = !isMuted;
    muteBtn.textContent = isMuted ? '🔇' : '🔊';
  });

  levelCards.forEach((card) => {
    card.addEventListener('click', () => {
      levelCards.forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedLevel = Number(card.dataset.level) || 1;
    });
  });

  pauseBtn.addEventListener('click', togglePause);
  startBtn.addEventListener('click', startGame);
  tutorialBtn.addEventListener('click', startTutorial);
  resumeBtn.addEventListener('click', togglePause);
  restartBtn.addEventListener('click', startGame);
  nextLevelBtn.addEventListener('click', () => {
    selectedLevel = selectedLevel === 1 ? 2 : 1;
    levelCards.forEach((c) => {
      c.classList.toggle('selected', Number(c.dataset.level) === selectedLevel);
    });
    startGame();
  });
  menuBtn.addEventListener('click', () => {
    state = 'start';
    levelCompleteOverlay.classList.remove('active');
    startOverlay.classList.add('active');
  });

  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
