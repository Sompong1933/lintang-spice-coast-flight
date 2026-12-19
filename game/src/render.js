// render.js — a small software 3D renderer on a 2D canvas.
//
// No library, no WebGL: every polygon of the island, the town, the rings and
// the aeroplane is projected by hand, flat-shaded from its normal, fogged
// toward the horizon and painted back to front. That keeps the game a handful
// of static files that run anywhere, and gives Lintang its low-poly golden-hour
// look: faceted green hills, a teal sea, amber mail rings and a cream-and-
// orange mail plane with its instruments lit.

import { HARBOUR, LIGHTHOUSE, RINGS, RUNWAY, SEA_LEVEL, propsNear, terrainHeight } from './world.js';

// --- tiny vector helpers ------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

// Sun low in the west-north-west: long shadows of colour across the island and
// a glitter path on the sea when you fly home into it.
export const SUN_DIR = norm([-0.72, 0.38, -0.42]);
const FOG = [246, 201, 152];       // warm haze at the horizon
const FOG_NEAR = 900, FOG_FAR = 5200;

function shade(base, normal, dist) {
  const lambert = 0.42 + 0.58 * Math.max(0, dot(normal, SUN_DIR));
  const fogT = Math.min(1, Math.max(0, (dist - FOG_NEAR) / (FOG_FAR - FOG_NEAR)));
  const f = fogT * fogT * 0.8;
  const r = Math.round(base[0] * lambert * (1 - f) + FOG[0] * f);
  const g = Math.round(base[1] * lambert * (1 - f) + FOG[1] * f);
  const b = Math.round(base[2] * lambert * (1 - f) + FOG[2] * f);
  return `rgb(${r},${g},${b})`;
}

// --- camera -------------------------------------------------------------------
// Built from the plane's heading/pitch/bank. Chase view sits behind and above
// the tail and takes only part of the bank, so the horizon tilts without
// making the player seasick; cockpit view is bolted to the airframe.
export function makeCamera(flight, view, time, width, height) {
  const { heading, pitch, bank } = flight;
  const fwd = [
    Math.sin(heading) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(heading) * Math.cos(pitch),
  ];
  const right0 = norm(cross(fwd, [0, 1, 0]));
  const up0 = cross(right0, fwd);
  const roll = view === 'cockpit' ? bank : bank * 0.55;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = [
    right0[0] * cr + up0[0] * sr,
    right0[1] * cr + up0[1] * sr,
    right0[2] * cr + up0[2] * sr,
  ];
  const up = cross(right, fwd);

  let eye;
  if (view === 'cockpit') {
    eye = [flight.x + fwd[0] * 1.6, flight.y + 1.55, flight.z + fwd[2] * 1.6];
  } else if (view === 'orbit') {
    // Title-screen camera: a slow circuit of the plane parked by the hangar.
    const a = time * 0.11;
    eye = [flight.x + Math.sin(a) * 46, flight.y + 13 + Math.sin(time * 0.23) * 3, flight.z + Math.cos(a) * 46];
    const look = norm(sub([flight.x, flight.y + 2, flight.z], eye));
    const r = norm(cross(look, [0, 1, 0]));
    return finishCamera(eye, look, r, cross(r, look), width, height, 62);
  } else {
    const back = 20 + flight.speed * 0.09;
    eye = [
      flight.x - fwd[0] * back,
      flight.y - fwd[1] * back * 0.55 + 6.2,
      flight.z - fwd[2] * back,
    ];
    // Never let the chase camera dip under a hillside.
    const floor = terrainHeight(eye[0], eye[2]) + 4;
    if (eye[1] < floor) eye[1] = floor;
  }
  const fov = 66 + Math.min(10, Math.max(0, (flight.speed - 55) * 0.35));
  return finishCamera(eye, fwd, right, up, width, height, fov);
}

function finishCamera(eye, fwd, right, up, width, height, fovDeg) {
  const focal = (height / 2) / Math.tan((fovDeg * Math.PI) / 360);
  return { eye, fwd, right, up, width, height, focal };
}

// Project a world point; returns [screenX, screenY, depth] or null behind us.
export function project(cam, p) {
  const d = sub(p, cam.eye);
  const z = dot(d, cam.fwd);
  if (z < 1.2) return null;
  const x = dot(d, cam.right), y = dot(d, cam.up);
  return [cam.width / 2 + (x / z) * cam.focal, cam.height / 2 - (y / z) * cam.focal, z];
}

// --- polygon bucket -------------------------------------------------------------
// Everything solid goes into one list, sorted by depth each frame and painted
// far to near. ~9k polygons on a busy frame is nothing for a desktop canvas.
export class Scene {
  constructor(ctx, cam) {
    this.ctx = ctx; this.cam = cam; this.polys = [];
  }
  // points: world-space [x,y,z] array; colour: [r,g,b] base, lit + fogged here.
  poly(points, colour, opts = {}) {
    const projected = [];
    let depth = 0;
    for (const p of points) {
      const s = project(this.cam, p);
      if (!s) return; // clipped by the near plane: drop the whole face
      projected.push(s); depth += s[2];
    }
    depth /= points.length;
    if (depth > 9000) return;
    let fill = opts.fill;
    if (!fill) {
      const n = norm(cross(sub(points[1], points[0]), sub(points[2], points[0])));
      fill = shade(colour, opts.flip ? [-n[0], -n[1], -n[2]] : n, depth);
    }
    this.polys.push({ projected, depth, fill, alpha: opts.alpha ?? 1, glow: opts.glow });
  }
  flush() {
    const { ctx } = this;
    this.polys.sort((a, b) => b.depth - a.depth);
    for (const p of this.polys) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.fill;
      if (p.glow) { ctx.shadowColor = p.glow; ctx.shadowBlur = 18; }
      ctx.beginPath();
      ctx.moveTo(p.projected[0][0], p.projected[0][1]);
      for (let i = 1; i < p.projected.length; i++) ctx.lineTo(p.projected[i][0], p.projected[i][1]);
      ctx.closePath();
      ctx.fill();
      if (p.glow) ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    this.polys.length = 0;
  }
}

// --- sky, sun, clouds -----------------------------------------------------------
export function drawSky(ctx, cam, time) {
  const { width, height } = cam;
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#2e5f8a');
  grad.addColorStop(0.38, '#7fb2cf');
  grad.addColorStop(0.62, '#f6c98f');
  grad.addColorStop(0.78, '#f9dcb4');
  grad.addColorStop(1, '#f3cf9e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // The sun itself, with a warm halo, wherever the camera points at it.
  const sunAt = project(cam, [
    cam.eye[0] + SUN_DIR[0] * 6000,
    cam.eye[1] + SUN_DIR[1] * 6000,
    cam.eye[2] + SUN_DIR[2] * 6000,
  ]);
  if (sunAt) {
    const halo = ctx.createRadialGradient(sunAt[0], sunAt[1], 0, sunAt[0], sunAt[1], height * 0.55);
    halo.addColorStop(0, 'rgba(255,236,190,0.95)');
    halo.addColorStop(0.12, 'rgba(255,205,130,0.55)');
    halo.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(sunAt[0], sunAt[1], height * 0.035, 0, Math.PI * 2); ctx.fill();
  }

  // Drifting cloud puffs: fixed in the world on a coarse lattice, drawn as
  // soft overlapping ellipses, warm-lit on their sun side.
  const cell = 1500;
  const cx0 = Math.floor((cam.eye[0] - 4500) / cell), cx1 = Math.floor((cam.eye[0] + 4500) / cell);
  const cz0 = Math.floor((cam.eye[2] - 4500) / cell), cz1 = Math.floor((cam.eye[2] + 4500) / cell);
  const clouds = [];
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const h1 = fract(Math.sin(cx * 127.1 + cz * 311.7) * 43758.5453);
      if (h1 < 0.35) continue;
      const x = (cx + h1) * cell + time * 6 % cell;
      const z = (cz + fract(h1 * 7.7)) * cell;
      const y = 620 + h1 * 260;
      const s = project(cam, [x, y, z]);
      if (s) clouds.push({ s, seed: h1 });
    }
  }
  clouds.sort((a, b) => b.s[2] - a.s[2]);
  for (const { s, seed } of clouds) {
    const w = (cam.focal * (260 + seed * 300)) / s[2];
    if (w < 8 || s[0] < -w || s[0] > width + w || s[1] < -w) continue;
    ctx.fillStyle = 'rgba(255,244,226,0.74)';
    for (let i = 0; i < 5; i++) {
      const ox = (i - 2) * w * 0.34;
      const oy = Math.sin(seed * 20 + i * 1.7) * w * 0.07;
      const r = w * (0.30 - Math.abs(i - 2) * 0.055);
      ctx.beginPath();
      ctx.ellipse(s[0] + ox, s[1] + oy, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(240,190,150,0.35)';
    ctx.beginPath();
    ctx.ellipse(s[0], s[1] + w * 0.10, w * 0.62, w * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
const fract = (v) => v - Math.floor(v);

// --- sea ------------------------------------------------------------------------
export function drawSea(ctx, cam, time) {
  // The sea as a screen-space quad from the far horizon line down past the
  // bottom of the frame; the island's terrain is painted over it, and the
  // gradient melts the far edge into the haze. Two far points along the
  // camera's right vector give the horizon its banked tilt.
  const far = (side) => project(cam, [
    cam.eye[0] + cam.fwd[0] * 30000 + cam.right[0] * side * 30000,
    SEA_LEVEL,
    cam.eye[2] + cam.fwd[2] * 30000 + cam.right[2] * side * 30000,
  ]);
  const left = far(-1), right = far(1);
  if (!left || !right) return;
  const grad = ctx.createLinearGradient(0, Math.min(left[1], right[1]), 0, cam.height);
  grad.addColorStop(0, '#ecd9b4');
  grad.addColorStop(0.07, '#a8c8bf');
  grad.addColorStop(0.22, '#4b97a4');
  grad.addColorStop(0.55, '#2e7d90');
  grad.addColorStop(1, '#1f6176');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(left[0], left[1]);
  ctx.lineTo(right[0], right[1]);
  ctx.lineTo(cam.width + 40, cam.height + 40);
  ctx.lineTo(-40, cam.height + 40);
  ctx.closePath(); ctx.fill();

  // Sun glitter: short bright dashes scattered on the water toward the sun.
  ctx.strokeStyle = 'rgba(255,225,170,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 46; i++) {
    const a = fract(Math.sin(i * 91.7) * 24634.6);
    const b = fract(Math.sin(i * 47.3 + 9) * 17531.2);
    const dist = 500 + a * 2600;
    const spread = (b - 0.5) * dist * 0.55;
    const px = cam.eye[0] + SUN_DIR[0] * dist - SUN_DIR[2] * spread;
    const pz = cam.eye[2] + SUN_DIR[2] * dist + SUN_DIR[0] * spread;
    if (terrainHeight(px, pz) > 1) continue;
    const s = project(cam, [px, SEA_LEVEL + 0.4, pz]);
    if (!s) continue;
    const w = (cam.focal * (14 + a * 30)) / s[2];
    const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.7 + i * 2.3));
    ctx.globalAlpha = twinkle * Math.max(0, 1 - dist / 3400);
    ctx.beginPath(); ctx.moveTo(s[0] - w, s[1]); ctx.lineTo(s[0] + w, s[1]); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// --- terrain ----------------------------------------------------------------------
function terrainColour(h, slope, x, z) {
  // Biome ramp: foam, sand, meadow, forest green, rock, snowcap. A whisper of
  // per-cell variation keeps big flat facets from looking airbrushed.
  const jitter = 0.97 + fract(Math.sin(x * 0.37 + z * 0.73) * 91.7) * 0.06;
  let c;
  if (h < 1.2) c = [238, 226, 190];                    // wet sand / foam edge
  else if (h < 7) c = [232, 205, 150];                 // beach
  else if (h < 70) c = [116, 168, 84];                 // meadow
  else if (h < 170) c = [74, 138, 76];                 // green hills
  else if (h < 270) c = [66, 116, 82];                 // high forest
  else if (h < 350) c = [128, 118, 104];               // rock
  else c = [240, 242, 246];                            // snow
  if (slope > 0.75 && h > 12) c = [138, 124, 108];     // cliffs read as rock
  else if (slope > 0.5 && h > 12) c = [104, 124, 88];
  return [c[0] * jitter, c[1] * jitter, c[2] * jitter];
}

export function addTerrain(scene, cam) {
  // Two nested grids snapped to the camera: fine facets nearby where the
  // plane flies, coarse ones out to the horizon. The coarse grid is laid
  // first and the fine one overdraws its middle (the depth sort settles it).
  addGrid(scene, cam, 160, 4480);
  addGrid(scene, cam, 48, 1440);
}

function addGrid(scene, cam, cell, extent) {
  const cx = Math.round(cam.eye[0] / cell) * cell;
  const cz = Math.round(cam.eye[2] / cell) * cell;
  const n = Math.round((extent * 2) / cell);
  // Sample heights once into a lattice, then emit two triangles per cell.
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      heights[j * (n + 1) + i] = terrainHeight(cx - extent + i * cell, cz - extent + j * cell);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x0 = cx - extent + i * cell, z0 = cz - extent + j * cell;
      const h00 = heights[j * (n + 1) + i], h10 = heights[j * (n + 1) + i + 1];
      const h01 = heights[(j + 1) * (n + 1) + i], h11 = heights[(j + 1) * (n + 1) + i + 1];
      const hMid = (h00 + h10 + h01 + h11) / 4;
      if (hMid < 0.4) continue; // under water: the sea quad covers it
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / cell;
      const colour = terrainColour(hMid, slope, x0, z0);
      const p00 = [x0, h00, z0], p10 = [x0 + cell, h10, z0];
      const p01 = [x0, h01, z0 + cell], p11 = [x0 + cell, h11, z0 + cell];
      // Alternate the diagonal so the facets do not line up in stripes.
      if ((i + j) % 2 === 0) {
        scene.poly([p00, p10, p11], colour);
        scene.poly([p00, p11, p01], colour);
      } else {
        scene.poly([p00, p10, p01], colour);
        scene.poly([p10, p11, p01], colour);
      }
    }
  }
}

// --- props: pines, houses, harbour, lighthouse ------------------------------------
export function addProps(scene, cam, time) {
  for (const p of propsNear(cam.eye[0], cam.eye[2], 1500)) {
    if (p.kind === 'pine') addPine(scene, p);
    else addHouse(scene, p);
  }
  addLighthouse(scene, time);
  addHarbour(scene, time);
  addAirfield(scene, time);
}

function addPine(scene, p) {
  const s = p.size;
  const trunk = [96, 66, 44];
  const green = [38 + p.hue * 30, 96 + p.hue * 34, 52];
  // Two stacked cones (four facets each) over a short trunk.
  scene.poly([[p.x - 1, p.y, p.z], [p.x + 1, p.y, p.z], [p.x + 0.6, p.y + s * 0.3, p.z], [p.x - 0.6, p.y + s * 0.3, p.z]], trunk);
  for (let tier = 0; tier < 2; tier++) {
    const baseY = p.y + s * (0.22 + tier * 0.34);
    const r = s * (0.42 - tier * 0.15);
    const topY = baseY + s * 0.52;
    const corners = [[p.x - r, baseY, p.z], [p.x, baseY, p.z - r], [p.x + r, baseY, p.z], [p.x, baseY, p.z + r]];
    for (let i = 0; i < 4; i++) {
      scene.poly([corners[i], corners[(i + 1) % 4], [p.x, topY, p.z]], green);
    }
  }
}

const HOUSE_WALLS = [[246, 238, 222], [244, 214, 178], [226, 232, 238], [248, 226, 205], [236, 242, 226]];
const HOUSE_ROOFS = [[178, 84, 58], [150, 66, 52], [96, 110, 122], [172, 102, 62]];

function addHouse(scene, p) {
  const c = Math.cos(p.rot), s = Math.sin(p.rot);
  const w = p.size / 2, d = p.size * 0.38, h = p.tall;
  const corner = (lx, ly, lz) => [p.x + lx * c - lz * s, p.y + ly, p.z + lx * s + lz * c];
  const wall = HOUSE_WALLS[Math.floor(p.hue * HOUSE_WALLS.length) % HOUSE_WALLS.length];
  const roof = HOUSE_ROOFS[Math.floor(p.hue * 7.3) % HOUSE_ROOFS.length];
  const b = [corner(-w, 0, -d), corner(w, 0, -d), corner(w, 0, d), corner(-w, 0, d)];
  const t = [corner(-w, h, -d), corner(w, h, -d), corner(w, h, d), corner(-w, h, d)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    scene.poly([b[i], b[j], t[j], t[i]], wall);
  }
  // Pitched roof along the long axis, plus two gable triangles.
  const ridgeY = h + p.size * 0.34;
  const r0 = corner(-w, ridgeY, 0), r1 = corner(w, ridgeY, 0);
  scene.poly([t[0], t[1], r1, r0], roof);
  scene.poly([t[2], t[3], r0, r1], roof);
  scene.poly([t[3], t[0], r0], wall);
  scene.poly([t[1], t[2], r1], wall);
  // Lit windows: the town is waking up for the evening mail.
  const win = [255, 196, 110];
  for (const fx of [-0.45, 0.1, 0.55]) {
    const wx = fx * w * 1.4;
    scene.poly([
      corner(wx - 1.1, h * 0.42, d + 0.15), corner(wx + 1.1, h * 0.42, d + 0.15),
      corner(wx + 1.1, h * 0.72, d + 0.15), corner(wx - 1.1, h * 0.72, d + 0.15),
    ], win, { fill: 'rgb(255,205,120)', glow: 'rgba(255,180,90,0.8)' });
  }
}

function addLighthouse(scene, time) {
  const { x, z } = LIGHTHOUSE;
  const base = Math.max(terrainHeight(x, z), 2);
  const H = 64, R = 9;
  const seg = 10;
  for (let band = 0; band < 4; band++) {
    const y0 = base + (H * band) / 4, y1 = base + (H * (band + 1)) / 4;
    const r0 = R * (1 - band * 0.13), r1 = R * (1 - (band + 1) * 0.13);
    const colour = band % 2 === 0 ? [240, 240, 236] : [196, 62, 52];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      scene.poly([
        [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0],
        [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0],
        [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1],
        [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1],
      ], colour);
    }
  }
  // Lamp room and its slow rotating beam over the water.
  const lampY = base + H + 6;
  scene.poly([[x - 6, base + H, z], [x + 6, base + H, z], [x, lampY + 9, z]], [52, 58, 66]);
  const beamA = time * 0.45;
  const beamEnd = [x + Math.cos(beamA) * 900, lampY - 60, z + Math.sin(beamA) * 900];
  const side = [-Math.sin(beamA) * 46, 0, Math.cos(beamA) * 46];
  scene.poly([
    [x, lampY, z],
    [beamEnd[0] + side[0], beamEnd[1], beamEnd[2] + side[2]],
    [beamEnd[0] - side[0], beamEnd[1], beamEnd[2] - side[2]],
  ], [255, 240, 190], { fill: 'rgba(255,238,180,0.16)', alpha: 0.55, glow: 'rgba(255,230,160,0.7)' });
}

function addHarbour(scene, time) {
  const { x, z } = HARBOUR;
  // Stone quay.
  scene.poly([[x - 260, 3, z - 26], [x + 260, 3, z - 26], [x + 260, 3, z + 30], [x - 260, 3, z + 30]], [150, 146, 138]);
  // Crane: two legs, a jib, and a crate swinging gently.
  const steel = [70, 96, 112];
  const leg = (lx) => scene.poly([[x + lx - 4, 3, z], [x + lx + 4, 3, z], [x + lx + 3, 88, z], [x + lx - 3, 88, z]], steel);
  leg(-70); leg(30);
  scene.poly([[x - 120, 88, z], [x + 150, 88, z], [x + 150, 96, z], [x - 120, 96, z]], steel);
  const swing = Math.sin(time * 0.6) * 9;
  scene.poly([[x + 118 + swing - 11, 34, z - 8], [x + 118 + swing + 11, 34, z - 8], [x + 118 + swing + 11, 52, z - 8], [x + 118 + swing - 11, 52, z - 8]], [196, 128, 70]);
  // Boats at anchor, bobbing on the swell.
  for (let i = 0; i < 5; i++) {
    const bx = x - 300 + i * 150 + fract(Math.sin(i * 7.1) * 99) * 60;
    const bz = z + 130 + fract(Math.sin(i * 3.7) * 77) * 160;
    const bob = Math.sin(time * 0.9 + i * 1.8) * 0.7;
    const hull = i % 2 ? [178, 84, 58] : [66, 110, 128];
    scene.poly([[bx - 26, 2 + bob, bz], [bx + 26, 2 + bob, bz], [bx + 17, 9 + bob, bz], [bx - 17, 9 + bob, bz]], hull);
    scene.poly([[bx, 9 + bob, bz], [bx, 46 + bob, bz], [bx + 20, 11 + bob, bz]], [250, 246, 236]);
    scene.poly([[bx, 9 + bob, bz], [bx - 15, 11 + bob, bz], [bx, 40 + bob, bz]], [240, 226, 205]);
  }
}

function addAirfield(scene, time) {
  const y = RUNWAY.elevation + 0.35;
  const { x0, x1, z, halfWidth } = RUNWAY;
  // Asphalt strip with a pale shoulder.
  scene.poly([[x0 - 30, y - 0.2, z - halfWidth - 14], [x1 + 30, y - 0.2, z - halfWidth - 14], [x1 + 30, y - 0.2, z + halfWidth + 14], [x0 - 30, y - 0.2, z + halfWidth + 14]], [196, 188, 168]);
  scene.poly([[x0, y, z - halfWidth], [x1, y, z - halfWidth], [x1, y, z + halfWidth], [x0, y, z + halfWidth]], [58, 60, 66]);
  // Threshold piano keys and centreline dashes.
  const paint = [244, 244, 238];
  for (let i = 0; i < 6; i++) {
    const kz = z - halfWidth + 6 + i * ((halfWidth * 2 - 12) / 5);
    scene.poly([[x0 + 8, y + 0.1, kz - 2.4], [x0 + 52, y + 0.1, kz - 2.4], [x0 + 52, y + 0.1, kz + 2.4], [x0 + 8, y + 0.1, kz + 2.4]], paint);
    scene.poly([[x1 - 52, y + 0.1, kz - 2.4], [x1 - 8, y + 0.1, kz - 2.4], [x1 - 8, y + 0.1, kz + 2.4], [x1 - 52, y + 0.1, kz + 2.4]], paint);
  }
  for (let x = x0 + 90; x < x1 - 70; x += 64) {
    scene.poly([[x, y + 0.1, z - 1.6], [x + 34, y + 0.1, z - 1.6], [x + 34, y + 0.1, z + 1.6], [x, y + 0.1, z + 1.6]], paint);
  }
  // Edge lights, warm against the dusk, and green threshold lights.
  for (let x = x0; x <= x1; x += 70) {
    for (const side of [-1, 1]) {
      const lz = z + side * (halfWidth + 5);
      scene.poly([[x - 1.6, y, lz], [x + 1.6, y, lz], [x + 1.6, y + 2.6, lz], [x - 1.6, y + 2.6, lz]],
        [255, 210, 130], { fill: 'rgb(255,214,140)', glow: 'rgba(255,190,100,0.9)' });
    }
  }
  // Hangar + fuel drums + a windsock that actually points with the breeze.
  const hx = -560, hz = z - 130, hy = terrainHeight(hx, hz);
  scene.poly([[hx - 70, hy, hz], [hx + 70, hy, hz], [hx + 70, hy + 34, hz], [hx - 70, hy + 34, hz]], [120, 134, 140]);
  scene.poly([[hx - 76, hy + 34, hz - 40], [hx + 76, hy + 34, hz - 40], [hx + 76, hy + 34, hz + 44], [hx - 76, hy + 34, hz + 44]], [92, 104, 112]);
  scene.poly([[hx - 76, hy + 34, hz + 44], [hx + 76, hy + 34, hz + 44], [hx + 70, hy, hz + 40], [hx - 70, hy, hz + 40]], [104, 118, 124]);
  const wx = x0 - 70, wz = z + 90, wy = terrainHeight(wx, wz);
  scene.poly([[wx - 1, wy, wz], [wx + 1, wy, wz], [wx + 1, wy + 26, wz], [wx - 1, wy + 26, wz]], [220, 220, 216]);
  const flap = Math.sin(time * 3.1) * 2.2;
  scene.poly([[wx, wy + 26, wz], [wx + 30, wy + 23 + flap, wz + 4], [wx + 30, wy + 19 + flap, wz + 4], [wx, wy + 21, wz]], [240, 120, 50]);
}

// --- the mail rings ---------------------------------------------------------------
export function addRings(scene, run, time) {
  for (const ring of RINGS) {
    const isNext = ring.index === run.nextRing && !run.finished;
    const isDone = ring.index < run.nextRing;
    if (isDone) continue; // collected rings vanish in a burst of sparks
    const pulse = isNext ? 1 + Math.sin(time * 3.4) * 0.035 : 1;
    const R = ring.radius * pulse;
    const tube = isNext ? 2.6 : 1.7;
    // Ring plane basis: right and up, facing the direction of travel.
    const right = [ring.dirZ, 0, -ring.dirX];
    const seg = 22;
    const centre = (a) => [
      ring.x + right[0] * Math.cos(a) * R,
      ring.y + Math.sin(a) * R,
      ring.z + right[2] * Math.cos(a) * R,
    ];
    const colour = isNext ? [255, 176, 64] : [64, 196, 196];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = centre(a0), c1 = centre(a1);
      // A ribbon with a little thickness along the travel direction.
      const f = [ring.dirX * tube, 0, ring.dirZ * tube];
      const inner0 = [ring.x + right[0] * Math.cos(a0) * (R - tube * 1.6), ring.y + Math.sin(a0) * (R - tube * 1.6), ring.z + right[2] * Math.cos(a0) * (R - tube * 1.6)];
      const inner1 = [ring.x + right[0] * Math.cos(a1) * (R - tube * 1.6), ring.y + Math.sin(a1) * (R - tube * 1.6), ring.z + right[2] * Math.cos(a1) * (R - tube * 1.6)];
      const opts = isNext
        ? { fill: i % 2 ? 'rgb(255,190,80)' : 'rgb(255,160,50)', glow: 'rgba(255,170,60,0.95)' }
        : { alpha: 0.75 };
      scene.poly([
        [c0[0] + f[0], c0[1], c0[2] + f[2]], [c1[0] + f[0], c1[1], c1[2] + f[2]],
        [inner1[0] + f[0], inner1[1], inner1[2] + f[2]], [inner0[0] + f[0], inner0[1], inner0[2] + f[2]],
      ], colour, opts);
      scene.poly([
        [c0[0] - f[0], c0[1], c0[2] - f[2]], [inner0[0] - f[0], inner0[1], inner0[2] - f[2]],
        [inner1[0] - f[0], inner1[1], inner1[2] - f[2]], [c1[0] - f[0], c1[1], c1[2] - f[2]],
      ], colour, opts);
    }
    if (isNext) {
      // A pillar of light so the next ring can be found from across the island,
      // and a bobbing chevron above it.
      const groundY = Math.max(terrainHeight(ring.x, ring.z), SEA_LEVEL);
      scene.poly([
        [ring.x - 7, groundY, ring.z], [ring.x + 7, groundY, ring.z],
        [ring.x + 7, ring.y + R, ring.z], [ring.x - 7, ring.y + R, ring.z],
      ], [255, 190, 90], { fill: 'rgba(255,190,90,0.13)', alpha: 0.8 });
      const bobY = ring.y + R + 26 + Math.sin(time * 2.6) * 5;
      scene.poly([
        [ring.x - 20, bobY + 16, ring.z], [ring.x + 20, bobY + 16, ring.z], [ring.x, bobY - 14, ring.z],
      ], [255, 196, 80], { fill: 'rgb(255,200,90)', glow: 'rgba(255,180,70,0.95)' });
    }
  }
}

// --- the aeroplane ------------------------------------------------------------------
// A little high-wing mail plane in cream, orange and teal, built from tapered
// boxes in its own local frame (x right, y up, z toward the tail), then posed
// by heading/pitch/bank. The prop is a translucent disc with two blades; nav
// lights blink; vapour trails stream off the wingtips in a hard turn.
export function planeBasis(f) {
  const fwd = [
    Math.sin(f.heading) * Math.cos(f.pitch),
    Math.sin(f.pitch),
    -Math.cos(f.heading) * Math.cos(f.pitch),
  ];
  const right0 = norm(cross(fwd, [0, 1, 0]));
  const up0 = cross(right0, fwd);
  const cr = Math.cos(f.bank), sr = Math.sin(f.bank);
  const right = [right0[0] * cr + up0[0] * sr, right0[1] * cr + up0[1] * sr, right0[2] * cr + up0[2] * sr];
  const up = cross(right, fwd);
  return { fwd, right, up };
}

export function addPlane(scene, f, time) {
  const { fwd, right, up } = planeBasis(f);
  const origin = [f.x, f.y, f.z];
  // Local point: lx right, ly up, lz forward (nose positive).
  const P = (lx, ly, lz) => [
    origin[0] + right[0] * lx + up[0] * ly + fwd[0] * lz,
    origin[1] + right[1] * lx + up[1] * ly + fwd[1] * lz,
    origin[2] + right[2] * lx + up[2] * ly + fwd[2] * lz,
  ];
  const cream = [248, 240, 222], orange = [238, 116, 44], teal = [30, 128, 138];
  const dark = [44, 48, 54], glass = [120, 190, 214];

  // Fuselage: three tapered sections, nose to tail.
  const sections = [
    { z: 7.2, w: 1.05, top: 1.0, bottom: -0.95 },   // cowling
    { z: 3.4, w: 1.45, top: 1.75, bottom: -1.15 },  // cabin
    { z: -2.6, w: 1.15, top: 1.35, bottom: -0.85 },
    { z: -8.6, w: 0.34, top: 0.85, bottom: -0.1 },  // tail cone
  ];
  const ringPts = (s) => [
    P(-s.w, s.bottom, s.z), P(s.w, s.bottom, s.z),
    P(s.w, s.top * 0.55, s.z), P(s.w * 0.55, s.top, s.z),
    P(-s.w * 0.55, s.top, s.z), P(-s.w, s.top * 0.55, s.z),
  ];
  for (let i = 0; i < sections.length - 1; i++) {
    const a = ringPts(sections[i]), b = ringPts(sections[i + 1]);
    for (let k = 0; k < 6; k++) {
      const j = (k + 1) % 6;
      const colour = k === 1 || k === 4 ? orange : cream; // cheatline stripe
      scene.poly([a[k], a[j], b[j], b[k]], colour);
    }
  }
  // Cowling face + spinner.
  scene.poly(ringPts(sections[0]), orange);
  scene.poly([P(-0.42, -0.42, 7.25), P(0.42, -0.42, 7.25), P(0.42, 0.42, 7.25), P(-0.42, 0.42, 7.25)], dark);
  // Cabin glass.
  scene.poly([P(-1.28, 0.75, 3.6), P(1.28, 0.75, 3.6), P(0.95, 1.72, 2.2), P(-0.95, 1.72, 2.2)], glass);
  scene.poly([P(1.46, 0.55, 3.2), P(1.46, 0.55, 0.4), P(1.2, 1.5, 0.6), P(1.18, 1.55, 2.4)], glass);
  scene.poly([P(-1.46, 0.55, 0.4), P(-1.46, 0.55, 3.2), P(-1.18, 1.55, 2.4), P(-1.2, 1.5, 0.6)], glass);

  // Main wing (high, slight dihedral) with orange tips and teal underside.
  for (const side of [-1, 1]) {
    const rootY = 1.95, tipY = 2.75, span = 11.5;
    const chord = (lx) => [2.5 - Math.abs(lx) * 0.045, -1.5 + Math.abs(lx) * 0.03];
    const [rf, rb] = chord(0), [tf, tb] = chord(span);
    scene.poly([P(0, rootY, rf), P(side * span, tipY, tf), P(side * span, tipY, tb), P(0, rootY, rb)], cream);
    scene.poly([P(0, rootY - 0.28, rb), P(side * span, tipY - 0.28, tb), P(side * span, tipY - 0.28, tf), P(0, rootY - 0.28, rf)], [96, 178, 182]);
    scene.poly([P(side * (span - 2.6), tipY - 0.18, tf + 0.12), P(side * span, tipY, tf), P(side * span, tipY, tb), P(side * (span - 2.6), tipY - 0.18, tb - 0.08)], orange);
    // Wing strut.
    scene.poly([P(side * 1.3, -0.7, 1.4), P(side * 1.55, -0.7, 1.4), P(side * 6.4, rootY + 0.35, 1.1), P(side * 6.15, rootY + 0.35, 1.1)], dark);
  }
  // Tail: horizontal stabiliser + fin with an orange flash.
  scene.poly([P(-4.4, 0.75, -8.9), P(4.4, 0.75, -8.9), P(4.4, 0.75, -6.9), P(-4.4, 0.75, -6.9)], cream);
  scene.poly([P(0, 0.6, -6.6), P(0, 3.6, -8.2), P(0, 3.7, -9.4), P(0, 0.6, -9.5)], teal);
  scene.poly([P(0.06, 2.5, -7.6), P(0.06, 3.6, -8.2), P(0.06, 3.7, -9.4), P(0.06, 2.5, -9.35)], orange);
  scene.poly([P(-0.06, 3.6, -8.2), P(-0.06, 2.5, -7.6), P(-0.06, 2.5, -9.35), P(-0.06, 3.7, -9.4)], orange);

  // Fixed gear with wheel spats.
  for (const side of [-1, 1]) {
    scene.poly([P(side * 1.5, -2.5, 1.9), P(side * 1.9, -2.5, 1.9), P(side * 1.9, -1.0, 1.6), P(side * 1.5, -1.0, 1.6)], orange);
    scene.poly([P(side * 1.42, -3.1, 1.2), P(side * 1.98, -3.1, 1.2), P(side * 1.98, -2.2, 2.6), P(side * 1.42, -2.2, 2.6)], dark);
  }
  scene.poly([P(-0.22, -0.9, -8.7), P(0.22, -0.9, -8.7), P(0.22, -1.7, -9.1), P(-0.22, -1.7, -9.1)], dark);

  // Propeller: blurred disc + two blades caught mid-turn.
  const disc = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    disc.push(P(Math.cos(a) * 3.1, Math.sin(a) * 3.1, 7.55));
  }
  scene.poly(disc, [60, 58, 60], { fill: 'rgba(70,66,66,0.28)', alpha: 0.8 });
  for (const flip of [0, Math.PI]) {
    const a = f.propAngle + flip;
    const dx = Math.cos(a), dy = Math.sin(a);
    scene.poly([
      P(dx * 0.4 - dy * 0.34, dy * 0.4 + dx * 0.34, 7.62),
      P(dx * 3.05 - dy * 0.2, dy * 3.05 + dx * 0.2, 7.62),
      P(dx * 3.05 + dy * 0.2, dy * 3.05 - dx * 0.2, 7.62),
      P(dx * 0.4 + dy * 0.34, dy * 0.4 - dx * 0.34, 7.62),
    ], dark, { alpha: 0.85 });
  }
  scene.poly([P(-0.34, -0.34, 7.7), P(0.34, -0.34, 7.7), P(0.34, 0.34, 7.7), P(-0.34, 0.34, 7.7)], orange);

  // Nav lights: red left, green right, white strobe on the tail.
  const strobe = (time * 1.4) % 1 < 0.07;
  const light = (lx, ly, lz, fill, glow) => {
    const s = 0.34;
    scene.poly([P(lx - s, ly, lz), P(lx + s, ly, lz), P(lx + s, ly + s * 1.6, lz), P(lx - s, ly + s * 1.6, lz)],
      [255, 255, 255], { fill, glow });
  };
  light(-11.5, 2.75, 0.4, 'rgb(255,70,60)', 'rgba(255,60,50,0.95)');
  light(11.5, 2.75, 0.4, 'rgb(80,255,140)', 'rgba(60,255,130,0.95)');
  if (strobe) light(0, 3.7, -9.4, 'rgb(255,255,255)', 'rgba(255,255,255,1)');
}

// --- particles ----------------------------------------------------------------------
// Ring bursts, wingtip vapour, landing dust, crash debris. Screen-space after
// projection, but stored in the world so they stream past correctly.
export class Particles {
  constructor() { this.list = []; }
  spawn(x, y, z, vx, vy, vz, life, size, colour, gravity = 0) {
    this.list.push({ x, y, z, vx, vy, vz, life, age: 0, size, colour, gravity });
    if (this.list.length > 700) this.list.splice(0, this.list.length - 700);
  }
  burst(x, y, z, colour, count = 42, speed = 16) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      const v = speed * (0.35 + Math.random() * 0.85);
      this.spawn(x, y, z,
        Math.sin(b) * Math.cos(a) * v, Math.cos(b) * v, Math.sin(b) * Math.sin(a) * v,
        0.9 + Math.random() * 0.7, 2.6 + Math.random() * 3.2, colour, -6);
    }
  }
  step(dt) {
    for (const p of this.list) {
      p.age += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    this.list = this.list.filter((p) => p.age < p.life);
  }
  draw(ctx, cam) {
    for (const p of this.list) {
      const s = project(cam, [p.x, p.y, p.z]);
      if (!s) continue;
      const fade = 1 - p.age / p.life;
      const r = Math.max(1, (cam.focal * p.size * 0.14) / s[2]);
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = p.colour;
      ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

// Warm grade + vignette over the whole frame.
export function drawGrade(ctx, width, height) {
  const v = ctx.createRadialGradient(width / 2, height / 2, height * 0.42, width / 2, height / 2, height * 0.98);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(38,18,8,0.34)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(255,170,80,0.05)';
  ctx.fillRect(0, 0, width, height);
}
