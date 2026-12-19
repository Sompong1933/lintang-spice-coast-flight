// world.js — the island of Lintang: a seeded heightfield, a harbour town, pine
// forests, one runway on the south coast and the twelve mail rings of the course.
// Everything is a pure function of position (plus a fixed seed), so the terrain the
// renderer draws, the height the flight model collides with and the props scattered
// on the hills always agree, and every run of the game sees the same island.
//
// Coordinates: x east, z south, y up, in metres. The island is about 6 km across,
// centred on the origin; the sea sits at y = 0 and the highest peak near 420 m.

export const SEA_LEVEL = 0;
export const ISLAND_RADIUS = 3100;

// --- deterministic value noise ---------------------------------------------
// A small integer hash -> [0,1). No Math.random anywhere in the world, so a given
// (x, z) always grows the same hill, tree and house.
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

// Fractal Brownian motion: four octaves, the top one ridged so the spine of the
// island reads as a proper mountain range instead of rolling dunes.
function fbm(x, z) {
  let sum = 0, amp = 0.55, freq = 1;
  for (let o = 0; o < 4; o++) {
    const n = smoothNoise(x * freq, z * freq, 101 + o * 17);
    sum += amp * (o === 3 ? 1 - Math.abs(2 * n - 1) : n);
    amp *= 0.5; freq *= 2.13;
  }
  return sum; // roughly 0..1.1
}

// --- the runway -------------------------------------------------------------
// A flat strip on the south coast, heading 090 (east). The terrain function
// blends to the strip's elevation inside a generous apron so the approach is
// clear of hills, and the renderer paints the asphalt on top.
export const RUNWAY = {
  x0: -420, x1: 420,      // strip ends (east-west)
  z: 2050,                // centreline
  halfWidth: 26,
  elevation: 14,
  headingDeg: 90,
};

function runwayBlend(x, z) {
  // 1 on the strip, fading to 0 at the apron edge.
  const dx = Math.max(RUNWAY.x0 - 260 - x, 0, x - (RUNWAY.x1 + 260));
  const dz = Math.max(Math.abs(z - RUNWAY.z) - 120, 0);
  const d = Math.hypot(dx, dz);
  const t = Math.min(1, d / 520);
  return 1 - t * t * (3 - 2 * t);
}

export function onRunway(x, z) {
  return x >= RUNWAY.x0 && x <= RUNWAY.x1 && Math.abs(z - RUNWAY.z) <= RUNWAY.halfWidth;
}

// --- terrain height -----------------------------------------------------------
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z) / ISLAND_RADIUS;
  // Island falloff: a broad dome that sinks under the sea past the coast.
  const dome = Math.max(0, 1 - r * r);
  const hills = fbm(x / 1500 + 7.3, z / 1500 + 2.9);
  // A mountain spine running north-west to south-east, offset from the centre
  // so the east coast stays low farmland and the west rises into peaks.
  const spine = Math.exp(-Math.pow((x * 0.62 + z * 0.78 + 500) / 1150, 2));
  let h = -26 + dome * (38 + hills * 150 + spine * hills * 330);
  // Carve a harbour bay into the south-east coast for the town.
  const bay = Math.exp(-(Math.pow(x - 1450, 2) + Math.pow(z - 1650, 2)) / (2 * 620 * 620));
  h -= bay * 46;
  const blend = runwayBlend(x, z);
  if (blend > 0) h = h * (1 - blend) + RUNWAY.elevation * blend;
  return h;
}

export function groundHeight(x, z) {
  return Math.max(terrainHeight(x, z), SEA_LEVEL);
}

// Slope estimate for colouring and for deciding where trees can stand.
export function terrainSlope(x, z) {
  const e = 14;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

// --- the mail-ring course -----------------------------------------------------
// Twelve rings: out of the harbour, up the east coast, through the mountain
// pass, around the lighthouse point and home down the runway centreline.
// Each ring has a centre and a facing (the direction of travel through it).
const RING_DEFS = [
  // x,     z,    alt,  headingDeg
  [  760,  1960,  130,   78],
  [ 1560,  1560,  150,   38],
  [ 1980,   760,  190,    4],
  [ 1900,  -160,  260,  348],
  [ 1280,  -860,  340,  318],
  [  420, -1080,  430,  278],
  [ -520,  -860,  470,  248],
  [-1300,  -260,  400,  212],
  [-1760,   620,  300,  176],
  [-1520,  1420,  210,  138],
  [ -820,  1960,  140,  102],
  [ -120,  2050,   95,   90], // final ring over the runway threshold
];

export const RINGS = RING_DEFS.map(([x, z, alt, headingDeg], i) => {
  const heading = (headingDeg * Math.PI) / 180;
  return {
    index: i,
    x, z, y: alt,
    heading,
    // Unit vector of travel through the ring (x east, z south).
    dirX: Math.sin(heading), dirZ: -Math.cos(heading),
    radius: i === RING_DEFS.length - 1 ? 34 : 40,
  };
});

// --- scattered props ------------------------------------------------------------
// Trees and houses are placed on a jittered grid and kept only where the ground
// suits them. The renderer asks for the props inside a radius of the camera;
// placement is a pure function of the grid cell, so props never pop between
// frames beyond the draw distance.
const PROP_CELL = 90;

function cellProps(cx, cz) {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const rx = hash2(cx * 3 + k, cz, 733), rz = hash2(cx, cz * 3 + k, 911);
    const x = (cx + rx) * PROP_CELL, z = (cz + rz) * PROP_CELL;
    const h = terrainHeight(x, z);
    if (h < 3 || onRunway(x, z) || runwayBlend(x, z) > 0.55) continue;
    const slope = terrainSlope(x, z);
    // The harbour town: dense houses on the low ground around the bay.
    const townDist = Math.hypot(x - 1180, z - 1720);
    if (townDist < 560 && h < 60 && slope < 0.32) {
      if (hash2(cx + k, cz - k, 555) < 0.72) {
        out.push({
          kind: 'house', x, z, y: h,
          size: 13 + hash2(cx, cz + k, 556) * 12,
          tall: 9 + hash2(cx + k, cz, 557) * 13,
          rot: hash2(cx - k, cz, 558) * Math.PI,
          hue: hash2(cx, cz - k, 559),
        });
        continue;
      }
    }
    // Pines on the green slopes, thinning out toward the peaks and the beach.
    if (h > 9 && h < 300 && slope < 0.85 && hash2(cx + k, cz + k, 777) < 0.8) {
      out.push({
        kind: 'pine', x, z, y: h,
        size: 11 + hash2(cx - k, cz + k, 778) * 10,
        hue: hash2(cx + k, cz - k, 779),
      });
    }
  }
  return out;
}

const propCache = new Map();
export function propsNear(x, z, radius) {
  const out = [];
  const c0x = Math.floor((x - radius) / PROP_CELL), c1x = Math.floor((x + radius) / PROP_CELL);
  const c0z = Math.floor((z - radius) / PROP_CELL), c1z = Math.floor((z + radius) / PROP_CELL);
  for (let cz = c0z; cz <= c1z; cz++) {
    for (let cx = c0x; cx <= c1x; cx++) {
      const key = cx + ',' + cz;
      let cell = propCache.get(key);
      if (!cell) { cell = cellProps(cx, cz); propCache.set(key, cell); }
      for (const p of cell) {
        const dx = p.x - x, dz = p.z - z;
        if (dx * dx + dz * dz < radius * radius) out.push(p);
      }
    }
  }
  return out;
}

// Landmarks the renderer draws as set pieces: the lighthouse on the west point
// and the harbour crane + moored boats by the town.
export const LIGHTHOUSE = { x: -2050, z: 980 };
export const HARBOUR = { x: 1420, z: 1880 };
