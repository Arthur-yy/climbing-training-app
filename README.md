# climbing-training-app

English | [中文](README.zh-CN.md)

A phone-first training app for climbers. Pick a session and the app walks you through the whole thing, step by step: warm-up → hangboard → pulling → core → cool-down. Each step has a full-screen countdown, beeps and spoken cues (Chinese voice), and finished sessions are logged automatically. All training content is JSON, so you can import your own plans.

The bundled content is a **sample** (upper body, fingers and core only). It is there to show the data format; replace it with your own plan.

## Running it

```bash
npm install
npm run dev        # dev server; put your phone on the same Wi-Fi and open the Network URL shown in the terminal
npm test           # unit tests (Vitest)
npm run build      # outputs dist/index.html as a single file with all JS/CSS inlined
npm run build:web  # regular multi-file build, suitable for GitHub Pages
```

## Project structure

```
src/
  domain/      plain data and pure functions, no DOM
    types.ts     data model: Exercise / Prescription / Block / SessionTemplate / Plan / SessionLog
    expand.ts    expands a session into a flat timeline of steps (prep / work / rest / manual)
    validate.ts  validates imported JSON; errors carry a path, e.g. sessions[0].blocks[1].items[0].sets
  timer/       generic interval timer; knows nothing about climbing, the DOM or audio
    clock.ts     time-source abstraction (FakeClock for tests)
    interval-timer.ts
  audio/
    cues.ts          Beeper (beeps synthesized with Web Audio) + Speaker (speechSynthesis, Chinese)
    session-audio.ts maps timer events to sounds
  storage/store.ts   KeyValueStore interface + localStorage implementation + Repository
  ui/          plain TypeScript rendering, event delegation via data-action
  data/sample-plan.json  bundled sample plan
tests/         32 unit tests
```

Dependencies point one way: `ui → audio / storage / timer → domain`. `domain` and `timer` have no browser dependencies, so they are tested directly in Node.

## Design decisions

- **Training content is data, not code.** One `Prescription` (sets, reps, workSec, repRestSec, setRestSec) covers repeaters, max hangs, pull-ups done for reps, and timed planks. Adding a new plan needs no code change.
- **Expand first, then time.** `expandSession()` turns the nested structure into one timeline, so the timer only has to walk it in order. Expansion is a pure function, which makes it the easiest part to test and leaves room for features like total-duration previews or weekly plans.
- **The timer does not count `setInterval` ticks.** It records the moment each step should end and recomputes the remaining time from the current clock on every tick. Browser throttling or a locked phone screen cannot make it drift. After the screen comes back on, it catches up on any steps it missed in one go; those steps are marked `catchUp` and play no sound.
- **The timer is its own module.** `IntervalTimer<S>` only needs steps that have a `durationSec`, so it can be reused when merging with another hangboard timer.
- **No React.** There are few screens and little state, so the app has zero runtime dependencies and is about 15 KB gzipped. If it grows, only `ui/` would need to move to React or Svelte; nothing else changes.
- **Storage goes through an interface.** Right now it is localStorage, so data lives in this browser only. Multi-device sync would mean writing another `KeyValueStore` or a backend implementation.
- **Hand-written validation instead of zod.** The schema is small and the rules are simple, so it stays dependency-free, and error messages carry a path, so a failed import shows exactly what is wrong.

## Adding your own plan

1. On the app's Plans page, export the sample plan as JSON and edit it.
2. Field docs are in the comments in `src/domain/types.ts`. The key points:
   - `workSec: null` means the exercise is done for reps; the runner waits for you to tap Done
   - `repRestSec` is the rest between reps within a set (the 3 seconds in repeaters); `setRestSec` is the rest between sets
   - `schedule` (optional): `[{ "weekday": 1, "sessionId": "..." }]`, where 0 = Sunday; the home screen marks that day's session as Today
3. Import it on the Plans page by pasting the JSON or choosing a file. A plan with the same `id` replaces the old one.

## Known limitations

- Logs are stored only in the current browser; clearing site data deletes them.
- When the phone screen locks, the browser pauses JavaScript and the sound stops (the time is still correct when you come back). The app requests a Wake Lock to keep the screen on during training, but some browsers do not support it.
- Sets skipped with Next still count as completed.

## Possible next steps

- Edit plans inside the app (right now they can only be imported as JSON)
- Log the actual load and reps for each set, and chart finger-strength progress
- PWA (manifest + service worker): install to the home screen and work offline
- Export logs as CSV; add a backend for multi-device sync
- Merge with the hangboard voice timer: it only needs to implement `TimedStep`
- GitHub Actions to run `npm test` and `npm run typecheck`
