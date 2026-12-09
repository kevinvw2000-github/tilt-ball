/*
 * Tilt Ball — shared game core.
 * Used by index.html (you play) and learn.html (the AI learns).
 *
 * Everything is measured in board "units". The board is w × h units and
 * each page decides how many screen pixels one unit is (U).
 * Tilt input is a fraction from -1 to 1 on each axis (1 = full tilt).
 */
(function (global) {
  const C = {
    MAX_TILT: 25,     // degrees of phone tilt that count as full tilt
    ACCEL: 225,       // units/s² at full tilt
    FRICTION: 0.985,  // per-frame velocity retention (normalized to 60fps)
    BOUNCE: 0.45,     // wall restitution
    BALL_R: 4,
    COIN_R: 3.2,
    HOLE_R: 5.5,
    HUD_TOP: 9,       // keep spawns clear of the score bar
    HUD_BOTTOM: 6,
    HOLE_EVERY: 3     // add a hole every N coins
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Small seeded random generator (mulberry32), so a layout can be replayed
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Game state ----------
  function randomSpot(g, r, avoid) {
    const pad = r + 4;
    for (let i = 0; i < 80; i++) {
      const p = {
        x: pad + g.rand() * (g.w - pad * 2),
        y: C.HUD_TOP + pad + g.rand() * (g.h - C.HUD_TOP - C.HUD_BOTTOM - pad * 2)
      };
      if (avoid.every(o => dist(p, o) > o.r + r + 6)) return p;
    }
    return { x: g.w / 2, y: g.h / 2 };
  }

  const obstacles = g => [g.ball, ...g.coins, ...g.holes];

  function addCoin(g) {
    const r = C.COIN_R;
    g.coins.push({ ...randomSpot(g, r, obstacles(g)), r, spin: g.rand() * 6 });
  }

  function addHole(g) {
    const r = C.HOLE_R;
    // Extra room around the ball so a new hole never appears right under it
    const avoid = obstacles(g).map(o => (o === g.ball ? { ...o, r: o.r + 14 } : o));
    g.holes.push({ ...randomSpot(g, r, avoid), r });
  }

  function newGame(w, h, rand = Math.random) {
    const g = {
      w, h, rand,
      ball: { x: w / 2, y: h / 2, vx: 0, vy: 0, r: C.BALL_R },
      coins: [], holes: [],
      score: 0, alive: true, time: 0, sinceCoin: 0
    };
    addHole(g);
    addCoin(g);
    return g;
  }

  function resize(g, w, h) {
    g.w = w; g.h = h;
    const b = g.ball;
    b.x = clamp(b.x, b.r, w - b.r);
    b.y = clamp(b.y, b.r, h - b.r);
  }

  // Advance the game by dt seconds with tilt (tx, ty) in -1..1.
  // Returns a list of events: {type:'coin'|'fell', x, y}.
  function step(g, tx, ty, dt) {
    const events = [];
    if (!g.alive) return events;
    const b = g.ball;
    g.time += dt;
    g.sinceCoin += dt;

    b.vx += clamp(tx, -1, 1) * C.ACCEL * dt;
    b.vy += clamp(ty, -1, 1) * C.ACCEL * dt;
    const f = Math.pow(C.FRICTION, dt * 60);
    b.vx *= f; b.vy *= f;
    b.x += b.vx * dt; b.y += b.vy * dt;

    // Walls
    if (b.x < b.r)       { b.x = b.r;       b.vx = -b.vx * C.BOUNCE; }
    if (b.x > g.w - b.r) { b.x = g.w - b.r; b.vx = -b.vx * C.BOUNCE; }
    if (b.y < b.r)       { b.y = b.r;       b.vy = -b.vy * C.BOUNCE; }
    if (b.y > g.h - b.r) { b.y = g.h - b.r; b.vy = -b.vy * C.BOUNCE; }

    // Holes pull the ball in slightly when close, then swallow it
    for (const h of g.holes) {
      const d = dist(b, h);
      if (d < h.r + b.r * 0.3) {
        const pull = (1 - d / (h.r + b.r)) * C.ACCEL * 1.5 * dt;
        b.vx += (h.x - b.x) / (d || 1) * pull;
        b.vy += (h.y - b.y) / (d || 1) * pull;
      }
      if (d < h.r - b.r * 0.4) {
        b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
        g.alive = false;
        events.push({ type: 'fell', x: h.x, y: h.y });
        return events;
      }
    }

    // Coins
    for (let i = g.coins.length - 1; i >= 0; i--) {
      const c = g.coins[i];
      c.spin += dt * 4;
      if (dist(b, c) < c.r + b.r) {
        g.coins.splice(i, 1);
        g.score++;
        g.sinceCoin = 0;
        events.push({ type: 'coin', x: c.x, y: c.y });
        if (g.score % C.HOLE_EVERY === 0) addHole(g);
        addCoin(g);
      }
    }
    return events;
  }

  // ---------- Drawing (U = screen pixels per unit) ----------
  function drawBoard(ctx, W, H, U) {
    ctx.fillStyle = '#1d3b33';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const s = U * 10;
    ctx.beginPath();
    for (let x = s; x < W; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = s; y < H; y += s) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = U * 1.5;
    ctx.strokeRect(0, 0, W, H);
  }

  function drawHole(ctx, h, U) {
    const x = h.x * U, y = h.y * U, r = h.r * U;
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, '#000');
    g.addColorStop(0.75, '#07100d');
    g.addColorStop(1, '#2c5248');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  function drawCoin(ctx, c, U) {
    const r = c.r * U;
    const squash = Math.abs(Math.cos(c.spin)) * 0.75 + 0.25; // spinning look
    ctx.save();
    ctx.translate(c.x * U, c.y * U);
    ctx.scale(squash, 1);
    ctx.fillStyle = '#b8892a';
    ctx.beginPath(); ctx.arc(0, U * 0.4, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.3, r * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // opts.sx / opts.sy: extra shadow offset in units (the game leans it with tilt)
  function drawBall(ctx, b, U, opts = {}) {
    const x = b.x * U, y = b.y * U, r = b.r * U;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.25 + (opts.sx || 0) * U, y + r * 0.35 + (opts.sy || 0) * U, r, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#e05a47');
    g.addColorStop(1, '#7a1f14');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  global.TiltCore = {
    C, clamp, dist, rng,
    newGame, resize, step,
    drawBoard, drawHole, drawCoin, drawBall
  };
})(window);
