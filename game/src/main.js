// main.js — LINTANG: Spice Coast Ring Run.
//
// You are the evening mail pilot of Lintang island. Take off from the south
// strip, thread the twelve amber mail rings around the coast and over the
// mountain pass, then put the plane back down on the runway before dark.
// Score comes from rings (dead-centre pays most), a fast clock and a tidy
// landing. Bank to turn, mind the stall, and watch the harbour town light up
// as you come home.
//
// States: title (the plane orbits by the hangar) -> flying -> paused ->
// results. Keyboard and mouse both fly; C swaps chase/cockpit cameras.
// ?shot=<name> poses the game deterministically for the entry screenshots.

import { finishRun, newFlight, newRun, stepFlight, stepRun, clamp } from './flight.js';
import { RINGS, RUNWAY, terrainHeight } from './world.js';
import {
  Particles, Scene, addPlane, addProps, addRings, addTerrain,
  drawGrade, drawSea, drawSky, makeCamera,
} from './render.js';
import { drawCockpit, drawHud, drawPaused, drawResults, drawTitle } from './hud.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// --- game state ---------------------------------------------------------------
let state = 'title'; // title | flying | paused | results
let view = 'chase';  // chase | cockpit
let flight = newFlight();
let run = newRun();
let outcome = null;
let time = 0;
const particles = new Particles();
const audio = new FlightAudio();
const input = { pitch: 0, roll: 0, rudder: 0, throttleDelta: 0 };
const keys = new Set();
let mouse = null; // {x, y} in -1..1 from screen centre, when the mouse steers
let vapourTimer = 0;

function reset(toTitle = false) {
  flight = newFlight();
  run = newRun();
  outcome = null;
  particles.list.length = 0;
  state = toTitle ? 'title' : 'flying';
  announce(toTitle
    ? 'Lintang mail run. Press Enter to fly.'
    : 'On the runway. Shift for throttle, pull up at sixty knots.');
}

function announce(message) {
  if (statusEl) statusEl.textContent = message;
}

// --- input ----------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
  audio.ensure();
  if (key === 'enter') {
    if (state === 'title' || state === 'results') reset(false);
    return;
  }
  if (key === 'p' || key === 'escape') {
    if (state === 'flying') state = 'paused';
    else if (state === 'paused') state = 'flying';
    return;
  }
  if (key === 'r' && state !== 'title') { reset(false); return; }
  if (key === 'c' && (state === 'flying' || state === 'paused')) {
    view = view === 'chase' ? 'cockpit' : 'chase';
    announce(view === 'cockpit' ? 'Cockpit view. Instruments lit.' : 'Chase view.');
    return;
  }
  if (key === 'm') { announce(audio.toggleMute() ? 'Sound off.' : 'Sound on.'); return; }
  keys.add(key);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointermove', (e) => {
  mouse = {
    x: clamp((e.clientX / W) * 2 - 1, -1, 1),
    y: clamp((e.clientY / H) * 2 - 1, -1, 1),
  };
});
canvas.addEventListener('pointerdown', () => {
  audio.ensure();
  if (state === 'title' || state === 'results') reset(false);
});

function readInput(dt) {
  const keyPitch =
    (keys.has('w') || keys.has('arrowup') ? -1 : 0) +
    (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const keyRoll =
    (keys.has('a') || keys.has('arrowleft') ? -1 : 0) +
    (keys.has('d') || keys.has('arrowright') ? 1 : 0);
  // Mouse steer: aim where you want the nose; the plane banks toward it.
  // Keyboard always wins while a key is held.
  let pitch = keyPitch, roll = keyRoll;
  if (mouse && keyPitch === 0 && keyRoll === 0 && state === 'flying') {
    pitch = clamp(mouse.y * 1.5, -1, 1);
    roll = clamp(mouse.x * 1.6, -1, 1);
    if (Math.abs(pitch) < 0.08) pitch = 0;
    if (Math.abs(roll) < 0.08) roll = 0;
  }
  const smooth = (current, target) => current + (target - current) * Math.min(1, dt * 7);
  input.pitch = smooth(input.pitch, pitch);
  input.roll = smooth(input.roll, roll);
  input.rudder = (keys.has('q') ? -1 : 0) + (keys.has('e') ? 1 : 0);
  input.throttleDelta =
    (keys.has('shift') || keys.has('=') || keys.has('+') ? 1 : 0) +
    (keys.has('control') || keys.has('-') || keys.has('_') ? -1 : 0);
  if (keys.has(' ')) input.throttleDelta = 1; // spacebar: full song, for take-off
}

// --- simulation -------------------------------------------------------------------
function simulate(dt) {
  readInput(dt);
  const wasAirborne = flight.airborne;
  const { contact } = stepFlight(flight, input, dt);
  const event = stepRun(run, flight, dt, time);

  if (event?.type === 'ring') {
    const ring = RINGS[event.index];
    particles.burst(ring.x, ring.y, ring.z, '#ffc46b', 46, 18);
    particles.burst(flight.x, flight.y, flight.z, '#5fe3d8', 18, 9);
    audio.ring(event.centred);
    announce(run.message);
  } else if (event?.type === 'near-miss') {
    audio.nearMiss();
    announce(run.message);
  }

  // Wingtip vapour in a hard, fast turn.
  vapourTimer -= dt;
  if (flight.airborne && Math.abs(flight.bank) > 0.72 && flight.speed > 44 && vapourTimer <= 0) {
    vapourTimer = 0.03;
    for (const side of [-1, 1]) {
      const lx = side * 11.5;
      const wx = flight.x + Math.cos(flight.heading) * lx;
      const wz = flight.z + Math.sin(flight.heading) * lx;
      particles.spawn(wx, flight.y + 2.4, wz, 0, -0.6, 0, 0.85, 3.4, 'rgba(255,250,240,0.85)');
    }
  }
  // Dust while rolling fast on the strip.
  if (!flight.airborne && flight.speed > 16 && Math.random() < 0.55) {
    particles.spawn(
      flight.x - Math.sin(flight.heading) * 6, flight.y - 2.4,
      flight.z + Math.cos(flight.heading) * 6,
      (Math.random() - 0.5) * 4, 1.6 + Math.random() * 2, (Math.random() - 0.5) * 4,
      0.8, 4.2, 'rgba(216,196,160,0.8)');
  }

  if (contact === 'landed' && wasAirborne) {
    audio.thud(0.7);
    if (run.started && !run.finished) {
      finishRun(run, flight, time);
      outcome = 'landed';
      audio.fanfare();
      particles.burst(flight.x, flight.y + 6, flight.z, '#ffc46b', 60, 15);
      announce(`Down safe. Final score ${run.score}. Press Enter to fly again.`);
      setTimeout(() => { if (state === 'flying') state = 'results'; }, 2600);
    }
  } else if (contact === 'field' || contact === 'crashed' || contact === 'ditched') {
    outcome = contact;
    run.finished = true;
    run.timeText = `${Math.floor(run.elapsed / 60)}:${String(Math.floor(run.elapsed % 60)).padStart(2, '0')}`;
    audio.thud(1.4);
    const colour = contact === 'ditched' ? '#bfe8f2' : '#ff9a5c';
    particles.burst(flight.x, flight.y + 2, flight.z, colour, 80, 20);
    particles.burst(flight.x, flight.y + 2, flight.z, '#5a4a3a', 50, 12);
    announce(contact === 'ditched'
      ? 'Ditched in the sea. Press Enter to try again.'
      : contact === 'field'
        ? 'Down in a field, mail and all. Press Enter to try again.'
        : 'Crashed. Press Enter to try again.');
    state = 'results';
  }
  particles.step(dt);
  audio.update(flight, state === 'flying');
}

// --- drawing ------------------------------------------------------------------------
function draw() {
  const camView = state === 'title' ? 'orbit' : view;
  const cam = makeCamera(flight, camView, time, W, H);
  drawSky(ctx, cam, time);
  drawSea(ctx, cam, time);
  const scene = new Scene(ctx, cam);
  addTerrain(scene, cam);
  addProps(scene, cam, time);
  addRings(scene, run, time);
  if (view !== 'cockpit' || state === 'title') addPlane(scene, flight, time);
  scene.flush();
  particles.draw(ctx, cam);
  drawGrade(ctx, W, H);

  if (state === 'title') {
    drawTitle(ctx, W, H, time);
  } else {
    if (view === 'cockpit') drawCockpit(ctx, W, H, flight, input, time);
    drawHud(ctx, cam, flight, run, time, view);
    if (state === 'paused') drawPaused(ctx, W, H);
    if (state === 'results') drawResults(ctx, W, H, run, outcome ?? 'landed');
  }
}

// --- main loop ------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (state === 'flying') simulate(dt);
  else if (state === 'title') {
    // Parked by the hangar with the prop ticking over.
    flight.propAngle += dt * 3.2;
    particles.step(dt);
  } else {
    particles.step(dt);
  }
  draw();
  requestAnimationFrame(frame);
}

// --- screenshot poses -------------------------------------------------------------------
// ?shot=cover|cockpit|mountains|harbour poses plane, run and camera exactly,
// so the entry screenshots are real renders of this code at a chosen moment.
function applyShot(name) {
  const pose = (x, z, alt, headingDeg, pitch, bank, speed, throttle, ringsHit) => {
    flight = newFlight();
    Object.assign(flight, {
      x, z, y: alt, heading: (headingDeg * Math.PI) / 180,
      pitch, bank, speed, throttle, airborne: true, propAngle: 1.1,
    });
    run = newRun();
    run.started = true;
    run.ringsHit = ringsHit;
    run.nextRing = ringsHit;
    run.elapsed = 96 + ringsHit * 17;
    run.score = ringsHit * 820;
    run.message = '';
    state = 'flying';
  };
  if (name === 'cover') {
    // Banking toward the second ring, harbour and town below, coast ahead.
    const ring = RINGS[1];
    pose(ring.x - 215, ring.z + 185, ring.y + 14, 50, 0.02, -0.46, 58, 0.82, 1);
    view = 'chase';
  } else if (name === 'cockpit') {
    // On final for the last ring: runway, edge lights and hangar ahead.
    pose(-720, RUNWAY.z, RUNWAY.elevation + 88, 90, -0.045, 0.05, 44, 0.38, 11);
    view = 'cockpit';
  } else if (name === 'mountains') {
    // High in the pass, snowcaps and the next ring across the valley.
    const ring = RINGS[5];
    pose(ring.x + 430, ring.z + 300, ring.y + 34, 306, -0.03, 0.4, 63, 0.9, 5);
    view = 'chase';
  } else if (name === 'harbour') {
    // Low over the bay at golden hour, boats and crane below, ring ahead.
    pose(2080, 2120, 128, 322, 0.01, -0.34, 55, 0.78, 1);
    view = 'chase';
  } else if (name === 'title') {
    reset(true);
    flight.x = -560; flight.z = RUNWAY.z - 46; flight.y = terrainHeight(-560, RUNWAY.z - 46) + 3;
    flight.heading = 0.7;
  }
  time = 14.25; // a fixed, flattering moment for sun, beam and strobe
  draw();
}

const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  applyShot(shot);
  // Redraw a few frames so layout/fonts settle, then hold still for the camera.
  let n = 0;
  const settle = () => { draw(); if (++n < 6) requestAnimationFrame(settle); };
  requestAnimationFrame(settle);
} else {
  reset(true);
  requestAnimationFrame(frame);
}
