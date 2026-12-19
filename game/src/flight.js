// flight.js — the aeroplane and the rules of the mail run.
//
// The model is arcade-honest: the plane has a heading, pitch and bank, a speed
// that trades against climb, a throttle with real spool-up, a stall when it
// gets slow and steep, and a gentle nose-drop when the engine is cut. Bank
// turns the plane (coordinated, like the real thing), so the player flies with
// roll + pitch and the heading follows. Ground contact is judged: a soft
// arrival on the runway is a landing, anything else is a crash.

import { RINGS, RUNWAY, SEA_LEVEL, groundHeight, onRunway, terrainHeight } from './world.js';

export const START = {
  // On the runway threshold, rolling east for a take-off the player flies.
  x: RUNWAY.x0 + 60, z: RUNWAY.z, y: RUNWAY.elevation + 3,
  heading: Math.PI / 2, // east
  speed: 0, throttle: 0,
};

export function newFlight() {
  return {
    x: START.x, y: START.y, z: START.z,
    heading: START.heading, // radians, 0 = north, clockwise seen from above
    pitch: 0,                // radians, positive = nose up
    bank: 0,                 // radians, positive = right wing down
    speed: START.speed,      // m/s
    throttle: START.throttle,
    verticalSpeed: 0,
    airborne: false,
    stalled: false,
    propAngle: 0,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// input: { pitch: -1..1 (pull), roll: -1..1 (right), rudder: -1..1,
//          throttleDelta: -1..1 } — already smoothed by the caller.
export function stepFlight(f, input, dt) {
  // Throttle spools rather than snapping, and the prop follows it.
  f.throttle = clamp(f.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  f.propAngle += dt * (4 + f.throttle * 46);

  const authority = clamp(f.speed / 38, 0.12, 1); // controls bite with airflow
  f.pitch = clamp(f.pitch + input.pitch * dt * 0.85 * authority, -0.72, 0.62);
  f.bank = clamp(f.bank + input.roll * dt * 1.9 * authority, -1.25, 1.25);
  // Wings level themselves slowly when the stick is centred.
  if (Math.abs(input.roll) < 0.05) f.bank -= f.bank * dt * 0.55;
  if (Math.abs(input.pitch) < 0.05 && f.airborne) {
    // Trim: the nose settles toward level flight on its own.
    f.pitch -= f.pitch * dt * 0.35;
  }

  // Coordinated turn: bank is what swings the heading, rudder only helps.
  const turnRate = (Math.tan(f.bank) * 9.81) / Math.max(f.speed, 16);
  f.heading += (turnRate + input.rudder * 0.22 * authority) * dt;

  // Speed: engine thrust against drag, gravity along the flight path, and the
  // extra drag of a hard bank. Top speed about 82 m/s (~160 kt) flat out.
  const thrust = f.throttle * 15.5;
  const drag = 0.0021 * f.speed * f.speed + Math.abs(Math.sin(f.bank)) * 1.6;
  const gravityAlongPath = -Math.sin(f.pitch) * 9.81;
  f.speed = clamp(f.speed + (thrust - drag + gravityAlongPath) * dt, 0, 96);

  // Stall: slow and steep, the wing gives up and the nose drops by itself.
  f.stalled = f.airborne && f.speed < 24 && f.pitch > 0.12;
  if (f.stalled) f.pitch = Math.max(f.pitch - dt * 0.9, -0.28);

  const cosP = Math.cos(f.pitch);
  const vx = Math.sin(f.heading) * cosP * f.speed;
  const vz = -Math.cos(f.heading) * cosP * f.speed;
  const vy = Math.sin(f.pitch) * f.speed;
  f.x += vx * dt; f.z += vz * dt; f.y += vy * dt;
  f.verticalSpeed = vy;

  // Ground contact.
  const ground = groundHeight(f.x, f.z);
  const gearHeight = 3;
  if (f.y <= ground + gearHeight) {
    f.y = ground + gearHeight;
    const gentle = vy > -6.5 && Math.abs(f.bank) < 0.32 && f.pitch > -0.14 && f.pitch < 0.3;
    if (!f.airborne) {
      // Rolling on the strip: steering works, brakes bite, lift-off at speed.
      f.heading += input.rudder * dt * clamp(f.speed / 18, 0, 1) * 0.5;
      if (f.throttle < 0.05) f.speed = Math.max(0, f.speed - dt * 7);
      if (f.speed > 31 && f.pitch > 0.04) f.airborne = true;
      return { contact: 'rolling' };
    }
    if (gentle && onRunway(f.x, f.z)) {
      f.airborne = false; f.pitch = Math.max(f.pitch, 0); f.bank *= 0.4;
      return { contact: 'landed' };
    }
    if (gentle && terrainHeight(f.x, f.z) > SEA_LEVEL + 1 && f.speed < 34) {
      // A survivable field landing — the mail run is over, but so is the drama.
      f.airborne = false;
      return { contact: 'field' };
    }
    return { contact: terrainHeight(f.x, f.z) <= SEA_LEVEL + 0.5 ? 'ditched' : 'crashed' };
  }
  if (f.y > ground + gearHeight + 1.5) f.airborne = true;
  return { contact: null };
}

// --- the mail run ------------------------------------------------------------
// Twelve rings in order. Crossing the plane of the next ring inside its radius
// scores; the clock runs from take-off, and every ring banks a time bonus so a
// fast, tidy circuit is what wins.
export function newRun() {
  return {
    nextRing: 0,
    ringsHit: 0,
    score: 0,
    elapsed: 0,
    started: false,
    finished: false,
    landed: false,
    message: '',
    messageUntil: 0,
    prevSide: null, // signed distance to the next ring's plane last step
  };
}

export function stepRun(run, f, dt, now) {
  if (f.airborne && !run.started) {
    run.started = true;
    say(run, 'Airborne — follow the amber ring', now);
  }
  if (run.started && !run.finished) run.elapsed += dt;
  if (run.nextRing >= RINGS.length) return null;

  const ring = RINGS[run.nextRing];
  const dx = f.x - ring.x, dy = f.y - ring.y, dz = f.z - ring.z;
  const along = dx * ring.dirX + dz * ring.dirZ; // signed, along travel
  let event = null;
  if (run.prevSide !== null && run.prevSide < 0 && along >= 0 && f.airborne) {
    // Crossed the ring plane this step: how far from the centre?
    const lateral = Math.hypot(dx - along * ring.dirX, dz - along * ring.dirZ);
    const offCentre = Math.hypot(lateral, dy);
    if (offCentre <= ring.radius) {
      run.ringsHit++;
      const centred = 1 - offCentre / ring.radius;
      const points = Math.round(400 + centred * 600);
      run.score += points;
      event = { type: 'ring', index: ring.index, points, centred };
      say(run, ring.index === RINGS.length - 1
        ? 'Final ring — put her down on the strip'
        : `Ring ${ring.index + 1} of ${RINGS.length}  ·  +${points}`, now);
      run.nextRing++;
      run.prevSide = null;
      if (run.nextRing >= RINGS.length) event.courseComplete = true;
    } else if (offCentre <= ring.radius * 1.9) {
      event = { type: 'near-miss', index: ring.index };
      say(run, 'Just wide of the ring — loop back through it', now);
      run.prevSide = along;
    } else {
      run.prevSide = along;
    }
  } else {
    run.prevSide = along;
  }
  return event;
}

export function finishRun(run, f, now) {
  // Called on a runway landing. The grade is the story the results screen tells.
  run.landed = true;
  run.finished = true;
  const timeBonus = Math.max(0, Math.round((420 - run.elapsed) * 6));
  const landingBonus = run.nextRing >= RINGS.length ? 1500 : 400;
  run.score += timeBonus + landingBonus;
  run.timeBonus = timeBonus;
  run.landingBonus = landingBonus;
  const mins = Math.floor(run.elapsed / 60), secs = Math.floor(run.elapsed % 60);
  run.grade =
    run.ringsHit === RINGS.length && run.elapsed < 300 ? 'S — Postmaster of Lintang' :
    run.ringsHit === RINGS.length ? 'A — the mail flies on time' :
    run.ringsHit >= 9 ? 'B — most of the mail, most of the way' :
    run.ringsHit >= 5 ? 'C — a scenic route, eventually' :
    'D — the island thanks you for visiting';
  run.timeText = `${mins}:${String(secs).padStart(2, '0')}`;
  say(run, 'Down safe. The mail is home.', now);
}

function say(run, text, now) {
  run.message = text;
  run.messageUntil = now + 4.2;
}

export { clamp };
