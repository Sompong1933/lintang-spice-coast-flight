// hud.js — everything drawn over the 3D view: the flight HUD (speed and
// altitude tapes, heading ribbon, artificial horizon, throttle, next-ring
// pointer, minimap, clock and score), the lit instrument panel of the cockpit
// view, and the title / pause / results screens.

import { RINGS, terrainHeight } from './world.js';
import { project } from './render.js';

const INK = '#fff7e8';
const AMBER = '#ffb84d';
const TEAL = '#5fe3d8';
const PANEL = 'rgba(16,26,34,0.62)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = PANEL;
  ctx.strokeStyle = 'rgba(255,220,170,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill(); ctx.stroke();
}

function text(ctx, str, x, y, size, colour = INK, align = 'center', weight = 700) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 4;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

const headingDeg = (f) => ((f.heading * 180) / Math.PI % 360 + 360) % 360;
const knots = (f) => Math.round(f.speed * 1.944);
const feet = (f) => Math.round(f.y * 3.281);

// --- the flying HUD -------------------------------------------------------------
export function drawHud(ctx, cam, f, run, time, view = 'chase') {
  const { width: W, height: H } = cam;

  drawHeadingRibbon(ctx, W, f);
  drawTape(ctx, 26, H * 0.30, H * 0.40, knots(f), 10, 5, 'KT', f.speed < 26 && f.airborne);
  drawTape(ctx, W - 92, H * 0.30, H * 0.40, feet(f), 100, 5, 'FT', false);
  if (view !== 'cockpit') drawHorizon(ctx, W / 2, H - 118, 54, f);
  drawThrottle(ctx, 118, H - 92, f);
  drawRunPanel(ctx, W, run, time);
  if (view === 'cockpit') drawMinimap(ctx, W - 164, 96, 136, f, run);
  else drawMinimap(ctx, W - 196, H - 196, 168, f, run);
  drawRingPointer(ctx, cam, f, run, time);

  // Stall warning, flashing where the pilot cannot miss it.
  if (f.stalled && Math.floor(time * 3) % 2 === 0) {
    text(ctx, 'STALL — nose down, power on', W / 2, H * 0.30, 30, '#ff6a55');
  }
  // Centre message from the mail run.
  if (run.message && time < run.messageUntil) {
    panel(ctx, W / 2 - 300, H * 0.155, 600, 46, 23);
    text(ctx, run.message, W / 2, H * 0.155 + 24, 23, AMBER);
  }
  // Crosshair-ish flight path marker.
  ctx.strokeStyle = 'rgba(255,247,232,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 13, 0, Math.PI * 2);
  ctx.moveTo(W / 2 - 30, H / 2); ctx.lineTo(W / 2 - 17, H / 2);
  ctx.moveTo(W / 2 + 17, H / 2); ctx.lineTo(W / 2 + 30, H / 2);
  ctx.stroke();
}

function drawHeadingRibbon(ctx, W, f) {
  const w = 420, x = W / 2 - w / 2, y = 18;
  panel(ctx, x, y, w, 44, 10);
  const hdg = headingDeg(f);
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, 44, 10); ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const px = W / 2 + (deg - hdg > 180 ? deg - hdg - 360 : deg - hdg < -180 ? deg - hdg + 360 : deg - hdg) * 3.4;
    if (px < x + 6 || px > x + w - 6) continue;
    ctx.strokeStyle = 'rgba(255,247,232,0.75)';
    ctx.lineWidth = deg % 45 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px, y + 30); ctx.lineTo(px, y + (deg % 45 === 0 ? 18 : 24));
    ctx.stroke();
    if (names[deg]) text(ctx, names[deg], px, y + 12, 15, deg === 0 ? AMBER : INK);
    else if (deg % 30 === 0) text(ctx, String(deg / 10).padStart(2, '0'), px, y + 12, 13, 'rgba(255,247,232,0.8)');
  }
  ctx.restore();
  // Lubber line + digital readout.
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, y + 44); ctx.lineTo(W / 2 + 8, y + 44); ctx.lineTo(W / 2, y + 34);
  ctx.closePath(); ctx.fill();
  text(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, y + 58, 19, AMBER);
}

function drawTape(ctx, x, y, h, value, step, count, unit, warn) {
  panel(ctx, x, y, 66, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, 66, h, 10); ctx.clip();
  const pxPer = h / (step * count);
  const base = Math.round(value / step) * step;
  for (let i = -count; i <= count; i++) {
    const v = base + i * step;
    if (v < 0) continue;
    const py = y + h / 2 - (v - value) * pxPer;
    ctx.strokeStyle = 'rgba(255,247,232,0.7)';
    ctx.beginPath(); ctx.moveTo(x + 44, py); ctx.lineTo(x + 58, py); ctx.stroke();
    text(ctx, String(v), x + 24, py, 14, 'rgba(255,247,232,0.9)');
  }
  ctx.restore();
  // Current value in a lozenge at the middle.
  ctx.fillStyle = warn ? '#c33d2a' : '#17303c';
  ctx.strokeStyle = AMBER;
  ctx.beginPath(); ctx.roundRect(x - 4, y + h / 2 - 19, 74, 38, 8); ctx.fill(); ctx.stroke();
  text(ctx, String(value), x + 33, y + h / 2 - 3, 24, INK);
  text(ctx, unit, x + 33, y + h / 2 + 13, 11, AMBER, 'center', 600);
}

function drawHorizon(ctx, cx, cy, r, f) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-f.bank);
  const pitchPx = f.pitch * r * 1.5;
  ctx.fillStyle = '#4a86b8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a5f3a';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  for (const deg of [-20, -10, 10, 20]) {
    const py = pitchPx - (deg * Math.PI / 180) * r * 1.5;
    ctx.beginPath(); ctx.moveTo(-r * 0.32, py); ctx.lineTo(r * 0.32, py); ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol + bezel.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx, cy + r * 0.14);
  ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.62, cy);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,220,170,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
}

function drawThrottle(ctx, x, y, f) {
  panel(ctx, x, y - 8, 150, 58, 10);
  text(ctx, 'THROTTLE', x + 75, y + 6, 12, 'rgba(255,247,232,0.85)', 'center', 600);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.roundRect(x + 12, y + 18, 126, 14, 7); ctx.fill();
  const grad = ctx.createLinearGradient(x + 12, 0, x + 138, 0);
  grad.addColorStop(0, '#5fe3d8'); grad.addColorStop(0.7, '#ffb84d'); grad.addColorStop(1, '#ff6a55');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(x + 12, y + 18, 126 * f.throttle, 14, 7); ctx.fill();
  text(ctx, `${Math.round(f.throttle * 100)}%`, x + 75, y + 44, 15, AMBER);
}

function drawRunPanel(ctx, W, run, time) {
  const w = 300, x = 24, y = 18;
  panel(ctx, x, y, w, 86, 12);
  text(ctx, 'LINTANG MAIL RUN', x + 16, y + 20, 14, TEAL, 'left', 800);
  // Ring pips.
  for (let i = 0; i < RINGS.length; i++) {
    const px = x + 22 + i * 21, py = y + 46;
    ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2);
    if (i < run.ringsHit) { ctx.fillStyle = AMBER; ctx.fill(); }
    else if (i === run.nextRing && !run.finished) {
      ctx.strokeStyle = AMBER; ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(time * 4);
      ctx.stroke(); ctx.globalAlpha = 1;
    } else { ctx.strokeStyle = 'rgba(95,227,216,0.65)'; ctx.lineWidth = 1.6; ctx.stroke(); }
  }
  const mins = Math.floor(run.elapsed / 60), secs = Math.floor(run.elapsed % 60);
  const clock = run.started ? `${mins}:${String(secs).padStart(2, '0')}` : '0:00';
  text(ctx, `⏱ ${clock}`, x + 16, y + 72, 17, INK, 'left');
  text(ctx, `SCORE ${run.score.toLocaleString('en-US')}`, x + w - 16, y + 72, 17, AMBER, 'right');
  void W;
}

// The island from above, pre-rendered once into an offscreen canvas; the plane
// and rings are plotted live over it.
let minimapCache = null;
function minimapBase(size) {
  if (minimapCache) return minimapCache;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const extent = 3600;
  const cell = 6;
  for (let py = 0; py < size; py += cell) {
    for (let px = 0; px < size; px += cell) {
      const wx = (px / size - 0.5) * extent * 2;
      const wz = (py / size - 0.5) * extent * 2;
      const h = terrainHeight(wx, wz);
      g.fillStyle =
        h < 0 ? '#2b7186' : h < 7 ? '#e8cd96' : h < 70 ? '#74a854' :
        h < 170 ? '#4a8a4c' : h < 270 ? '#427452' : h < 350 ? '#807468' : '#f0f2f6';
      g.fillRect(px, py, cell, cell);
    }
  }
  minimapCache = c;
  return c;
}

function drawMinimap(ctx, x, y, size, f, run) {
  panel(ctx, x - 8, y - 8, size + 16, size + 16, 14);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 9); ctx.clip();
  ctx.drawImage(minimapBase(size), x, y);
  const plot = (wx, wz) => [x + (wx / 7200 + 0.5) * size, y + (wz / 7200 + 0.5) * size];
  // Course line + rings.
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.setLineDash([4, 4]); ctx.lineWidth = 1.4;
  ctx.beginPath();
  RINGS.forEach((ring, i) => {
    const [px, py] = plot(ring.x, ring.z);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke(); ctx.setLineDash([]);
  for (const ring of RINGS) {
    const [px, py] = plot(ring.x, ring.z);
    ctx.beginPath(); ctx.arc(px, py, ring.index === run.nextRing ? 5 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = ring.index < run.nextRing ? AMBER : ring.index === run.nextRing ? '#fff' : TEAL;
    ctx.fill();
    if (ring.index === run.nextRing) { ctx.strokeStyle = AMBER; ctx.lineWidth = 2; ctx.stroke(); }
  }
  // Runway tick.
  const [rx, ry] = plot(0, 2050);
  ctx.fillStyle = '#fff';
  ctx.fillRect(rx - 9, ry - 1.6, 18, 3.2);
  // The plane, as a little dart pointing its heading.
  const [px, py] = plot(f.x, f.z);
  ctx.translate(px, py);
  ctx.rotate(f.heading);
  ctx.fillStyle = '#ff8a3d';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  text(ctx, 'N', x + size / 2, y + 12, 13, '#fff');
}

function drawRingPointer(ctx, cam, f, run, time) {
  if (run.nextRing >= RINGS.length || run.finished) return;
  const ring = RINGS[run.nextRing];
  const dist = Math.hypot(f.x - ring.x, f.y - ring.y, f.z - ring.z);
  const s = project(cam, [ring.x, ring.y, ring.z]);
  const { width: W, height: H } = cam;
  const onScreen = s && s[0] > 70 && s[0] < W - 70 && s[1] > 90 && s[1] < H - 70;
  if (onScreen) {
    // Diamond marker + range, floating on the ring itself.
    const r = 15 + Math.sin(time * 4) * 2.5;
    ctx.strokeStyle = AMBER; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(s[0], s[1] - r); ctx.lineTo(s[0] + r, s[1]); ctx.lineTo(s[0], s[1] + r); ctx.lineTo(s[0] - r, s[1]);
    ctx.closePath(); ctx.stroke();
    text(ctx, `${(dist / 1000).toFixed(1)} km`, s[0], s[1] + r + 16, 16, AMBER);
  } else {
    // Off-screen: an arrow pinned to the screen edge, pointing the way.
    const bearing = Math.atan2(ring.x - f.x, -(ring.z - f.z));
    let rel = bearing - f.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const cx = W / 2 + Math.sin(rel) * (W * 0.40);
    const cy = H / 2 - Math.cos(rel) * (H * 0.34) * (Math.abs(rel) > Math.PI / 2 ? -0.55 : 1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rel);
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(0, -20); ctx.lineTo(13, 12); ctx.lineTo(0, 4); ctx.lineTo(-13, 12);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    text(ctx, `ring ${ring.index + 1} · ${(dist / 1000).toFixed(1)} km`, cx, cy + 34, 16, AMBER);
  }
}

// --- cockpit instrument panel -------------------------------------------------------
// Drawn over the lower frame in cockpit view: a glareshield, six backlit
// gauges with live needles, a throttle quadrant and a yoke that moves with
// the player's stick. This is the "instruments lit" the brief asks for.
export function drawCockpit(ctx, W, H, f, input, time) {
  const panelY = H * 0.70;
  // Glareshield + panel body, with a warm backlight wash.
  const grad = ctx.createLinearGradient(0, panelY, 0, H);
  grad.addColorStop(0, '#2b3138');
  grad.addColorStop(0.16, '#1d2229');
  grad.addColorStop(1, '#12161c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, panelY + 46);
  ctx.quadraticCurveTo(W * 0.5, panelY - 34, W, panelY + 46);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,170,80,0.10)';
  ctx.fillRect(0, panelY + 30, W, H - panelY);
  // Windscreen pillars.
  ctx.fillStyle = '#1a1f26';
  for (const side of [0, 1]) {
    ctx.beginPath();
    const x0 = side ? W : 0, x1 = side ? W - W * 0.075 : W * 0.075;
    ctx.moveTo(x0, 0); ctx.lineTo(x1, 0); ctx.lineTo(side ? W - W * 0.16 : W * 0.16, panelY + 60); ctx.lineTo(x0, panelY + 90);
    ctx.closePath(); ctx.fill();
  }

  const gy = panelY + (H - panelY) * 0.46;
  const gr = Math.min(64, (H - panelY) * 0.30);
  const cx = W / 2;
  gauge(ctx, cx - gr * 4.5, gy, gr, 'AIRSPEED', knots(f), 0, 180, 'kt');
  gauge(ctx, cx - gr * 2.25, gy, gr, 'ALTITUDE', feet(f) % 1000, 0, 1000, `${Math.floor(feet(f) / 1000)}k ft`);
  // Centre: the big artificial horizon.
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, gy, gr * 1.06, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#0d141b'; ctx.fillRect(cx - gr * 1.1, gy - gr * 1.1, gr * 2.2, gr * 2.2);
  ctx.restore();
  drawHorizon(ctx, cx, gy, gr * 1.02, f);
  text(ctx, 'ATTITUDE', cx, gy + gr * 1.28, 12, 'rgba(255,220,170,0.85)', 'center', 600);
  gauge(ctx, cx + gr * 2.25, gy, gr, 'HEADING', headingDeg(f), 0, 360, `${String(Math.round(headingDeg(f))).padStart(3, '0')}°`);
  gauge(ctx, cx + gr * 4.5, gy, gr, 'VERT SPEED', clamp(f.verticalSpeed * 197, -2000, 2000), -2000, 2000, 'ft/min');

  // Warning lamps row.
  const lamps = [
    ['STALL', f.stalled, '#ff5a45'],
    ['GEAR', !f.airborne, '#7ee787'],
    ['MAIL', true, '#ffb84d'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const lx = cx - 90 + i * 90, ly = panelY + 34;
    ctx.fillStyle = on ? colour : 'rgba(255,255,255,0.10)';
    if (on) { ctx.shadowColor = colour; ctx.shadowBlur = 14; }
    ctx.beginPath(); ctx.roundRect(lx - 34, ly - 12, 68, 24, 6); ctx.fill();
    ctx.shadowBlur = 0;
    text(ctx, label, lx, ly + 1, 13, on ? '#1a1206' : 'rgba(255,255,255,0.4)', 'center', 800);
  });

  // Yoke, turning and pushing with the stick.
  const yokeX = cx, yokeY = H - 26 + input.pitch * -16;
  ctx.save();
  ctx.translate(yokeX, yokeY);
  ctx.rotate(input.roll * 0.55);
  ctx.strokeStyle = '#0c0f13'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-104, -34); ctx.quadraticCurveTo(-70, 6, 0, 2); ctx.quadraticCurveTo(70, 6, 104, -34);
  ctx.stroke();
  ctx.strokeStyle = '#39424d'; ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-104, -38); ctx.quadraticCurveTo(-70, 2, 0, -2); ctx.quadraticCurveTo(70, 2, 104, -38);
  ctx.stroke();
  ctx.fillStyle = '#232a33';
  ctx.beginPath(); ctx.roundRect(-30, -14, 60, 34, 9); ctx.fill();
  text(ctx, 'LINTANG', 0, 4, 13, AMBER, 'center', 800);
  ctx.restore();
  void time;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function gauge(ctx, cx, cy, r, label, value, min, max, sub) {
  // Bezel + backlit face.
  ctx.fillStyle = '#0b0f14';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  const face = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  face.addColorStop(0, '#26313c');
  face.addColorStop(1, '#141c24');
  ctx.fillStyle = face;
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,110,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2); ctx.stroke();
  // Ticks.
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const inner = i % 5 === 0 ? 0.66 : 0.76;
    ctx.strokeStyle = 'rgba(255,240,215,0.9)';
    ctx.lineWidth = i % 5 === 0 ? 3 : 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * inner, cy + Math.sin(a) * r * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
    ctx.stroke();
  }
  // Needle.
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = Math.PI * 0.75 + t * Math.PI * 1.5;
  ctx.strokeStyle = AMBER; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255,170,70,0.8)'; ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.16, cy - Math.sin(a) * r * 0.16);
  ctx.lineTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e8e2d4';
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.09, 0, Math.PI * 2); ctx.fill();
  text(ctx, label, cx, cy + r * 0.44, Math.max(10, r * 0.19), 'rgba(255,226,180,0.95)', 'center', 700);
  text(ctx, sub, cx, cy + r * 0.66, Math.max(10, r * 0.2), TEAL, 'center', 700);
}

// --- screens ------------------------------------------------------------------------
export function drawTitle(ctx, W, H, time) {
  // The 3D scene orbits behind; this is the lettering over it.
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,24,38,0.42)');
  grad.addColorStop(0.45, 'rgba(10,24,38,0)');
  grad.addColorStop(1, 'rgba(10,24,38,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  text(ctx, 'L I N T A N G', W / 2, H * 0.16, Math.min(96, W * 0.075), '#fff3da', 'center', 900);
  text(ctx, 'SPICE COAST RING RUN', W / 2, H * 0.16 + 62, 27, AMBER, 'center', 800);
  text(ctx, 'Twelve mail rings around the island, then home to the strip before dark.',
    W / 2, H * 0.16 + 104, 20, 'rgba(255,247,232,0.92)', 'center', 500);

  const bw = 620, bx = W / 2 - bw / 2, by = H * 0.66;
  panel(ctx, bx, by, bw, 168, 16);
  const lines = [
    ['W / S or ↑ ↓', 'pitch        A / D or ← →  bank to turn'],
    ['Shift / Ctrl', 'throttle     mouse steers too (move to aim)'],
    ['C', 'camera: chase / cockpit      P pause      R restart'],
  ];
  lines.forEach(([key, what], i) => {
    text(ctx, key, bx + 196, by + 38 + i * 34, 18, AMBER, 'right', 800);
    text(ctx, what, bx + 216, by + 38 + i * 34, 18, INK, 'left', 500);
  });
  if (Math.floor(time * 1.6) % 2 === 0) {
    text(ctx, 'Press ENTER or click to fly the mail', W / 2, by + 142, 22, TEAL, 'center', 800);
  }
}

export function drawPaused(ctx, W, H) {
  ctx.fillStyle = 'rgba(8,18,28,0.55)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H * 0.40, 54, INK, 'center', 900);
  text(ctx, 'P or Esc to keep flying · R to restart the run', W / 2, H * 0.40 + 52, 20, AMBER);
}

export function drawResults(ctx, W, H, run, outcome) {
  ctx.fillStyle = 'rgba(8,18,28,0.48)';
  ctx.fillRect(0, 0, W, H);
  const bw = 640, bx = W / 2 - bw / 2, by = H * 0.20;
  panel(ctx, bx, by, bw, 400, 18);
  const titles = {
    landed: 'THE MAIL IS HOME',
    field: 'DOWN IN A FIELD',
    crashed: 'THE ISLAND WINS THIS ONE',
    ditched: 'A SALT-WATER LANDING',
  };
  text(ctx, titles[outcome] ?? 'RUN OVER', W / 2, by + 52, 36, outcome === 'landed' ? TEAL : '#ff9a7a', 'center', 900);
  if (outcome === 'landed') text(ctx, run.grade, W / 2, by + 94, 21, AMBER, 'center', 700);
  const rows = [
    ['Rings flown', `${run.ringsHit} of ${RINGS.length}`],
    ['Time aloft', run.timeText ?? '—'],
    ['Ring points', String(run.score - (run.timeBonus ?? 0) - (run.landingBonus ?? 0))],
    ['Time bonus', `+${run.timeBonus ?? 0}`],
    ['Landing bonus', `+${run.landingBonus ?? 0}`],
  ];
  rows.forEach(([label, value], i) => {
    text(ctx, label, bx + 90, by + 148 + i * 36, 19, 'rgba(255,247,232,0.85)', 'left', 500);
    text(ctx, value, bx + bw - 90, by + 148 + i * 36, 19, INK, 'right', 800);
  });
  ctx.strokeStyle = 'rgba(255,220,170,0.4)';
  ctx.beginPath(); ctx.moveTo(bx + 70, by + 332); ctx.lineTo(bx + bw - 70, by + 332); ctx.stroke();
  text(ctx, 'FINAL SCORE', bx + 90, by + 360, 20, AMBER, 'left', 800);
  text(ctx, run.score.toLocaleString('en-US'), bx + bw - 90, by + 360, 30, AMBER, 'right', 900);
  text(ctx, 'Press ENTER to fly it again', W / 2, by + 448, 21, TEAL, 'center', 800);
}
