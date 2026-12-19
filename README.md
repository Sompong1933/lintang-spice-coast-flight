# lintang-spice-coast-flight

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/Sompong1933/lintang-spice-coast-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/Sompong1933/lintang-spice-coast-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**LINTANG — Spice Coast Ring Run.** You are the evening mail pilot of Lintang
island. Take off from the south strip in a cream-and-orange high-wing mail
plane, thread the twelve amber mail rings around the coast, over the harbour
town and through the mountain pass, then put her back down on the runway
before dark. Dead-centre rings pay most, the clock is always running, and a
tidy landing earns its own bonus — and its grade, from *D — the island thanks
you for visiting* to *S — Postmaster of Lintang*.

A complete flight game in plain static files: a hand-written software 3D
renderer on a 2D canvas (no library, no WebGL, no network request) draws a
seeded low-poly island — faceted hills, pine forests, a harbour town with lit
windows, a lighthouse with a rotating beam, boats at anchor, a marked runway
with edge lights — under a golden-hour sky. Chase and cockpit cameras (the
cockpit has six backlit gauges, warning lamps and a yoke that moves with your
stick), a full HUD with speed/altitude tapes, heading ribbon, artificial
horizon, next-ring pointer and minimap, synthesised engine/wind/chime audio,
stall behaviour, vapour trails in hard turns, and crash, ditching, field
landing and runway landing outcomes.

**Controls:** W/S or ↑/↓ pitch · A/D or ←/→ bank to turn · Q/E rudder ·
Shift/Ctrl throttle (Space for full) · mouse steers too · C camera ·
P pause · R restart · M mute.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser — everything it loads
is under `game/`. The hand-in program is `main.ts` (Node 22): it copies
`game/` and `screenshots/` to `/output` and writes `dossier.json` with the
vendored make.fun library (`MAKEFUN_OUTPUT_DIR=out node main.ts` locally).

---

<sub>Entered on [make.fun](https://make.fun/?ref=qinoy-cow&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
