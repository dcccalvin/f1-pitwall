# Pit Wall developer guide

How Pit Wall is put together, and how to change any part of it. The [README](../README.md) is for using the app; this file is for working on it.

- [1. The big picture](#1-the-big-picture)
- [2. Running it while you work](#2-running-it-while-you-work)
- [3. Where everything is](#3-where-everything-is)
- [4. How data flows](#4-how-data-flows)
- [5. F1's live timing feed: what to know](#5-f1s-live-timing-feed-what-to-know)
- [6. The server](#6-the-server)
- [7. The front end](#7-the-front-end)
- [8. Recipes: common changes](#8-recipes-common-changes)
- [9. Testing and debugging](#9-testing-and-debugging)
- [10. Outside services](#10-outside-services)
- [11. Conventions](#11-conventions)

---

## 1. The big picture

Pit Wall is a small Node.js server plus a web page. There is **no build step and no framework**: the server is plain Node (ES modules), and the page is plain HTML, CSS and JavaScript modules that the browser loads directly. Change a file, refresh the browser, and you see it (server files need a server restart).

```
 F1 live timing (SignalR)          OpenF1, formula1.com, Open-Meteo,
 or the demo simulator             RainViewer, MultiViewer, Jolpica
 or a saved recording                         │
          │                                   │  (fetched on demand, cached)
          ▼                                   ▼
 ┌──────────────────────── server/index.js ────────────────────────┐
 │ source (F1Feed | Simulator | Replayer)                          │
 │   └─▶ Timeline (state + history, so each screen can lag)        │
 │   └─▶ Recorder (live only, JSON lines in recordings/)           │
 │   └─▶ LapHistory (every lap of every car)                       │
 │ HTTP: page files + /api/*        WebSocket: /ws                 │
 └─────────────────────────────────────────────────────────────────┘
          │  full state, then small updates, delayed per screen
          ▼
 ┌──────────────────────── public/js/app.js ───────────────────────┐
 │ store.state (same merge rules as the server)                    │
 │ views: header, tower, map, driver, pace, radar, battles, ...    │
 │ layout engine: panels, tabs, presets, phone navigation          │
 └─────────────────────────────────────────────────────────────────┘
```

The laptop runs the server. Any device on the same Wi-Fi (laptop browser, phone, tablet) opens the page and gets its own copy of the data, with its own delay.

## 2. Running it while you work

Needs Node.js 20 or newer.

```bash
npm install
npm run demo
```

Open <http://localhost:3000>. The demo is a simulated 40-lap race at Interlagos (countdown, formation lap, lights out, a VSC, a safety car, pit stops, a penalty, team radio), so you can work on anything at any time of the week.

Useful flags (they combine):

| Command | What it does |
| --- | --- |
| `npm start` | Live F1 data. Records every live session to `recordings/`. |
| `npm run demo` | Simulated race. |
| `node server/index.js --demo --speed 6` | Demo at 6× speed (a race in ~15 minutes). |
| `node server/index.js --demo --f1tv` | Demo with the F1 TV-only data (car telemetry, GPS map). |
| `npm run replay` | Plays the newest recording. Add a file name, `--speed 5`, `--skip 600` (seconds into the recording). |
| `node server/index.js --port 3111 --no-record` | A second copy on another port that never records. Handy next to the one you are watching with. |
| `npm run record` | Records the live feed with no dashboard (`server/record.js`). |

Settings come from `config.json` (copy `config.example.json`), overridden by environment variables:

| Setting | `config.json` | Environment | Default |
| --- | --- | --- | --- |
| Port | `port` | `PORT` | 3000 |
| F1 TV token | `f1tvToken` | `F1TV_TOKEN` | none (free data) |
| Delay for new screens | `defaultDelay` | `DEFAULT_DELAY` | 0 |
| F1 hub address (testing) | | `F1_HUB_URL` | F1's real hub |

`config.json`, `recordings/` and `cache/` are git-ignored: they hold a personal token, saved sessions and downloaded files.

## 3. Where everything is

```
start.cmd                 Windows double-click launcher (installs on first run, opens the browser)
config.example.json       Template for config.json
docs/DEVELOPER.md         This file
mascots/                  Your own podium pictures, VER.png and so on (not in git; see js/mascot.js)

server/
  index.js                The server: picks the data source, holds the timeline, serves files, /api/*, /ws
  f1feed.js               Connection to F1's live timing (SignalR): subscribe, decode, reconnect, watchdog
  simulator.js            The demo race (also produces fake F1 TV telemetry and GPS)
  demo/                   Demo data: drivers.json (grid, photos), track.json (Interlagos outline), radio.json
  replay.js               Plays a recording like a video: pause, speed, seek, key moments, list descriptions
  recorder.js             Writes the live feed to recordings/*.jsonl (one file per session, lock file)
  record.js               `npm run record`: recorder without the dashboard
  timeline.js             State + rolling history, so each screen can watch with its own delay
  weekend.js              "Up next": next session, starting grid after penalties, start forecast, this weekend's results
  standings.js            Both championships and the last race's result (Jolpica), the stewards' later decisions applied, any round's report
  stewards.js             The stewards' decisions for the latest event, from the FIA's documents page and its PDFs
  pdftext.js              A small PDF text reader for the FIA's documents (no dependency)
  transcribe.js           Team radio -> text with a local Whisper model (queue, cache, the model's process)
  transcribe-worker.js    The model's own process: decodes each mp3 and runs Whisper, away from the server
  keepawake.js            Holds off sleep while a live session is on (Windows: SetThreadExecutionState via PowerShell; macOS: caffeinate)
  logtime.js              Puts the date and time on each log line when the output goes to a file (logs\pitwall.log)
  config.js               Reads config.json and environment variables

tools/
  schedule-sessions.ps1   Windows: one scheduled task per remaining session that wakes the PC and runs start.cmd --background
  check-maps.mjs          npm run check:maps: every circuit with a known direction is drawn the right way round
  check-limits.mjs        npm run check:limits: the deleted-lap reader against real messages and every recording
  check-standings.mjs     npm run check:standings: decisions, the classification and both championships against Abu Dhabi 2026
  fixtures/               Saved answers for the checks (Jolpica's standings and the FIA's decisions after Abu Dhabi 2026)

public/
  index.html              Page skeleton: top bar, every panel's markup (parked until the layout places it), dialogs
  css/theme.css           Design tokens: every colour, font size and spacing (dark and paper themes)
  css/app.css             All other styles, in titled sections
  js/app.js               Start-up: the store, the WebSocket, the render loop, global shortcuts, layout popover
  js/merge.js             How feed updates are merged into the state (shared with the server)
  js/format.js            Shared helpers: lap time parsing, session phase, track status, start procedure, ...
  js/history.js           LapHistory: every lap of every car (shared with the server)
  js/tracker.js           Where each car is on track: estimated from timing loops, or real GPS with F1 TV
  js/penalties.js         Time penalties, drive-throughs and stop-go's from race control messages
  js/investigations.js    Stewards' incidents followed from "noted" to a decision
  js/tracklimits.js       Deleted laps, track-limits strikes, black-and-white flags and laps given back, from race control
  js/racegaps.js          Every car's time behind the leader (lapped cars too) and the pit rejoin estimate
  js/crossover.js         Lap times as a weather signal: slicks slowing, inters quickening, which is faster
  js/media.js             Driver photos, team logos, car images (F1's public images via /api/img)
  js/favourite.js         Your favourite driver: saved per device, matched by three-letter code, the star icon
  js/mascot.js            Podium mascots: Verstappen's sloth (Pit Wall's own SVG), your pictures from mascots/, the on/off switch
  js/classification.js    The result as it will stand: unserved penalties and the stewards' later decisions added (shared with the server)
  js/championship.js      Points tables, "if it ended now" standings, points left in the season, who can still win
  js/trackgeo.js          Circuit outline -> screen (MultiViewer's rotation, then y flipped), your turn and mirror, which way each circuit runs
  js/layout.js            Dock layout: columns, tab groups, drag and drop, presets, phone tabs, focus mode
  js/views/
    header.js             Top bar: event, lap / clock / countdowns, track status pill, weather, rain chip
    tower.js              Timing tower (columns, sectors, tyres, gaps, penalties, photos)
    nextup.js             "Up next" between sessions: countdown, forecast, starting grid and why it changed; the results card; How it ended
    map.js                Track map: outline, cars, grid before the start, follow mode, marshal sectors, turn and mirror
    driver.js             Driver panel: one followed driver in detail, pit rejoin estimate, quali cut-off, championship
    standings.js          Championship panel: drivers' and constructors' standings, live points, the title fight
    pace.js               Lap time and gap charts
    radar.js              Weather radar with forecast frames and outlook
    battles.js            Close fights (cars within a second)
    moments.js            "What just happened" feed: passes, pits, fastest laps, flags, penalties, deleted laps, lights out
    racecontrol.js        Race control messages (blue flags and practice's deleted laps folded, strike numbers)
    radio.js              Team radio player: voice filter, transcripts, the who's-talking pop-up with live captions
    strategy.js           Tyre stints per driver
    telemetry.js          Car telemetry (F1 TV only)
    sheet.js              Phone: driver detail sheet
    settings.js           Settings dialog: phone QR, favourite driver, data source, F1 TV token, version
    replay.js             Replay list and the player bar at the bottom
    flagshow.js           Waving flag, screen-edge glow, start lights
    celebrate.js          A driver's mascot coming down on a vine when they take the flag on the podium
```

## 4. How data flows

### 4.1 Sources

`server/index.js` runs exactly one **source** at a time. All three are `EventEmitter`s with the same shape, so the rest of the server doesn't care which one is running:

| Method / event | Meaning |
| --- | --- |
| `start()`, `stop()` | Begin / end. |
| `'init' (state)` | A complete state. It replaces everything; a feed reconnect sends one too. |
| `'feed' (topic, data, ts)` | One update for one topic. `ts` is the feed's own timestamp. |
| `'status' ({ state, detail, ... })` | Connection state shown in the top bar and the warning bar. |
| `'skip' (entry, state)` | Replay only: messages passed over while jumping, so lap history can be rebuilt. |
| `'replay' (info)` | Replay only: position, speed, paused, key moments, for the player bar. |

`switchSource(mode, opts)` swaps the source without a restart (Settings, the Replays list and the player bar use it via `/api/mode`).

### 4.2 Merging (`public/js/merge.js`)

F1 sends a full object per topic first, then **partial patches**. `applyMessage(state, topic, data)` is the one function that applies them, on the server and in every browser, so both always agree:

- Objects are deep-merged.
- Arrays are patched with objects keyed by index: `{"Sectors": {"1": {"Value": "28.123"}}}` changes sector 2 only.
- `"_deleted": [keys]` removes entries.
- `CarData` and `Position` are replaced, not merged (each message is a fresh batch).
- The special topic `INIT` (`'__init'`) replaces the whole state.

### 4.3 Delay (`server/timeline.js`)

Each screen can hold the data back to match its TV. The `Timeline` keeps the current state, a log of recent messages and a snapshot every 5 seconds (up to `MAX_DELAY_S` = 300 s of history). For each WebSocket client the server sends `stateAt(now − delay)` once, then every 100 ms the messages that have become due for that client's delay.

### 4.4 WebSocket protocol (`/ws`)

Server → browser:

| `type` | Payload | When |
| --- | --- | --- |
| `hello` | `mode, status, maxDelay, serverNow, replay` | On connect and whenever the source changes. |
| `state` | `state, at, delay` | A full state (connect, delay change, replay jump). |
| `msgs` | `msgs: [[t, topic, data], ...]` | Updates now due for this screen. |
| `status` | `status` | Source / connection changes. |
| `replay` | `info` | Replay player changes. |
| `ping` | `serverNow, lastDataAt, mode` | Every 5 s (clock sync, "no data" warning). |
| `toast` | `text` | A one-off message for this screen. |
| `transcript` | `clip, entry` | A radio clip has been transcribed. |
| `transcriber` | `status` | Speech model status (loading, working, unavailable...). |

Browser → server: `{ type: 'delay', seconds }` and `{ type: 'sync', driver }` ("this car crossed the line on my TV now").

### 4.5 Time

Three clocks matter in the browser (`public/js/app.js`):

- `store.playNow()`: the moment on the server's timeline this screen is showing (server time minus this screen's delay; frozen while a replay is paused). Use it for animation and interpolation (the map, telemetry).
- `store.dataNow()`: the real-world time of what's on screen. Live, it equals `playNow()`. In a replay it's the time **inside the recording**. Use it for anything compared with F1 timestamps or the schedule: countdowns, "is this session over", formation lap.
- `Date.now()`: the wall clock. Only for things that really are about now (the "up next" countdown, toasts).

### 4.6 Recordings

`recordings/<date>_<meeting>_<session>.jsonl`, one JSON object per line:

```
{"t":<ms epoch>,"type":"init","data":{...full state...}}
{"t":<ms epoch>,"type":"feed","topic":"TimingData","data":{...},"ts":"<feed timestamp>"}
```

Only live data is recorded, never the demo or a replay. A lock file (`recordings/.recording.lock`) stops two running copies from writing the same session twice. Between sessions F1 re-sends the last, finished session on every reconnect; the recorder keeps one copy of that final state per file, not one per reconnect. A file with only that final state (Pit Wall started after the session) is described with `snapshot: true` and listed as "final result only". These files are also the best test data you have: see [9](#9-testing-and-debugging).

## 5. F1's live timing feed: what to know

Hub: `https://livetiming.formula1.com/signalrcore`. `Subscribe` returns the full state of every topic; after that the hub sends `feed` messages with patches. Topics ending in `.z` are base64 raw-deflate JSON (`decodeZ` in `server/f1feed.js`).

- **Free topics** (no login): `Heartbeat, ExtrapolatedClock, TopThree, TimingStats, TimingAppData, WeatherData, TrackStatus, SessionStatus, DriverList, RaceControlMessages, SessionInfo, SessionData, LapCount, TimingData, TeamRadio, PitLaneTimeCollection, RcmSeries`.
- **F1 TV topics** (token): `CarData.z` (speed, rpm, gear, throttle, brake, DRS), `Position.z` (car X/Y/Z), `ChampionshipPrediction`, `PitStopSeries`.

Things that are not obvious and that the code depends on:

- **SessionStatus**: `Inactive` before the start; `Started`; `Aborted` = red flag; `Inactive` with `Started: "Started"` = stopped, waiting to restart; `Finished` (also at the end of Q1 and Q2), `Finalised`, `Ends`. `sessionPhase()` in `format.js` turns this into `pre | running | suspended | paused | finished`.
- **A race is `Inactive` through the formation lap** and becomes `Started` at lights out. `startProcedure()` uses the scheduled start (`SessionInfo.StartDate` + `GmtOffset`) and race control messages to tell countdown / formation lap / extra formation lap / start delayed / start aborted apart.
- **Between sessions the feed keeps serving the last session** (status `Ends`) and re-sends it on every reconnect. `sessionOver()` treats a finished session more than an hour past its scheduled end (`SessionInfo.EndDate`) as old, and the timing panel shows "Up next" instead.
- **TrackStatus.Status**: 1 clear, 2 yellow, 4 safety car, 5 red, 6 VSC, 7 VSC ending. `TRACK_STATUS` and `trackState()` in `format.js`.
- **Mini-sector segment status**: 2048 yellow (slower), 2049 green (personal best), 2051 purple (fastest), 2064 pit lane, 0 not yet passed. F1 **re-colours** segments after the fact (purple turns green when someone goes faster), so only a 0 → non-zero change means a car passed a timing loop (`EstimatedTracker` in `tracker.js`).
- **`NumberOfLaps` also ticks when a car leaves the garage** in qualifying; it is not always a line crossing.
- **Times** are strings: `"1:13.018"`, `"28.123"`, gaps like `"+1.234"`, `"LAP 23"` for the leader, `"1L"` for a lapped car. Use `parseLap()` and `gapSeconds()` (`history.js`).
- **Timestamps** in `RaceControlMessages` and friends often have no `Z`; treat them as UTC (`utcMs()` helpers).
- **`SessionInfo.StartDate` / `EndDate` are local track time.** Add `GmtOffset` to get UTC (`sessionStartUtc()`, `sessionEndUtc()`).
- **Team radio** clips are at `https://livetiming.formula1.com/static/<SessionInfo.Path><Capture.Path>`; the server proxies and caches them (`/api/radio`). F1's file names hold the local time the clip was recorded.
- F1 has **locked its archive** (`/static/<year>/Index.json` answers 401), so old sessions can't be downloaded; Pit Wall records its own.

## 6. The server

### 6.1 HTTP endpoints (`server/index.js`)

| Endpoint | What it returns |
| --- | --- |
| `GET /api/info` | Mode, status, version, phone address and QR code, whether this device may change settings. |
| `GET /api/circuit?key&year` | Circuit outline and pit-loss figures from MultiViewer (cached in `cache/circuits/`, falls back up to two years). |
| `GET /api/radio?path` | A team radio clip, proxied and cached. |
| `GET /api/img?id&t` | An F1 image (`t` = `face`, `logo` or `car`), resized by F1's image service and cached in `cache/img/`. |
| `POST /api/token` | Save or clear the F1 TV token (this laptop only). |
| `POST /api/mode` | Switch source: `{ mode: 'live' | 'demo' | 'replay', file?, speed?, skip?, f1tv? }` (this laptop only). |
| `GET /api/recordings` | Saved sessions with title, length and key moments. |
| `POST /api/replay` | Player control: `{ action: 'play' | 'pause' | 'speed' | 'seek' | 'jump', value? }` (any screen). |
| `GET /api/history` | Lap history snapshot for the charts. |
| `GET /api/transcripts?session` | Team radio transcripts for a session, and the speech model's status. |
| `GET /api/forecast?lat&lon` | 3-hour rain forecast on a 7×7 grid around the circuit (Open-Meteo). |
| `GET /api/radar` | RainViewer radar frame list. |
| `GET /api/nextup` | Next session, starting grid after penalties, start forecast and `weekend` (each finished session of the meeting with everyone's place) (`server/weekend.js`). `?fresh` skips the cache. |
| `GET /api/standings` | `{ season, round, drivers, teams, last }`: both championships after the last counted round and that race's result (`server/standings.js`, Jolpica, cached 30 minutes). For three days after a race also `stewards: { event, decisions }`, and, when a decision isn't in Jolpica yet, the standings with it applied: `corrected`, `corrections` and `moved` (see 6.5). `?fresh` skips the cache. |
| `GET /api/round?n` | How round `n` ended (the latest if left out): `{ round, rounds, name, date, results, corrections, drivers, teams }`, each standings row with `prev` and `gained` against the round before. The latest round is kept 10 minutes, older ones 6 hours. |
| `GET /api/schedule` | The season's sessions and circuits with coordinates (Jolpica). |
| `GET /api/mascots` | Your own podium pictures in `mascots/`: `{ VER: '/mascots/VER.png?v=<mtime>' }`, one per three-letter code (PNG, JPEG, GIF, WebP or SVG). |
| `GET /mascots/<file>` | One of those pictures. Only names like `VER.png` are served, so nothing outside the folder can be asked for. |

"This laptop only" means the request must come from `localhost` (`isLocal()`), so a phone on the Wi-Fi can't change your token or stop a live recording.

Everything else is served from `public/`.

### 6.2 Adding an endpoint

Add a branch in the request handler in `server/index.js` (they're plain `if (url.pathname === '/api/...')` checks) and reply with `sendJson(res, status, data)`. For outside services, follow the existing pattern: send a `user-agent`, set a timeout, cache the answer in memory (or in `cache/` for files), and return something sensible when the service is down. The page should never break because an outside service did.

### 6.3 Radio transcription (`server/transcribe.js`)

When a session state arrives or a new `TeamRadio` capture comes in, the server queues the clip (new live clips first, then the backlog newest first). One clip at a time: the server downloads it (shared with `/api/radio` and its cache) and hands the mp3 to the model's process (`transcribe-worker.js`, started with `fork()` at below-normal priority), which decodes it with `mpg123-decoder` (a fresh decoder per clip), averages it down to 16 kHz mono and runs Whisper through `@huggingface/transformers` on the CPU with `return_timestamps`. The server drops things Whisper invents from noise ("Thank you.", "[music]"), saves the text to `cache/transcripts.json` and broadcasts `{ type: 'transcript', clip, entry }`. `entry` is `{ text, chunks: [{ t: [start, end], text }], secs, took, model }`. The model's process starts on first use and is stopped after 20 idle minutes (freeing about 1 GB); a clip with no answer in 3 minutes restarts it, and it exits by itself if the server goes.

Keep anything CPU-heavy out of the server's process. Each clip keeps a CPU busy for seconds; while Whisper ran inside the server, the live feed and every screen froze for 10–40 s at a time (16 times during the 2026 Abu Dhabi race). The server logs a stall of 10 s or more as `[power] Pit Wall was paused for N s (...)`, with how busy it was: an idle gap means the computer slept, a busy one means something held the server up (or its console window was in select mode). `GET /api/transcripts?session=<SessionInfo.Path>` returns a session's saved transcripts and the model status.

Whisper hears 30 s at a time; clips longer than that are read in overlapping 30 s pieces (`chunk_length_s`), or everything after 30 s is lost. Saved transcripts of long clips made before that (no `whole: true`) are dropped on start and redone when their session is next shown.

Screens only show a transcript once the clip itself is in their (delayed) state, so the text never runs ahead of the TV. The pop-up's live caption spreads each chunk's words evenly across its start and end times (`#caption()` in `radio.js`).

Model choice (`transcribeModel`, `transcribeDtype` in `config.json`): `whisper-small.en` q8 takes about 5–6 s per clip on a laptop CPU and copes with engine noise much better than `whisper-base.en` (about 2 s per clip).

### 6.4 Connection handling (`server/f1feed.js`)

`F1Feed` reconnects with its own schedule (1, 2, 4, 8, 15 s), classifies network errors as `offline`, and forces a reconnect when nothing has arrived for 45 s (20 s while timing is flowing, i.e. during a running session). Each connection attempt gets 20 s (`CONNECT_TIMEOUT_MS`) and its first HTTP request 15 s. Without those limits a half-dead network left one attempt hanging for up to 5 minutes, which blacked out about 22 minutes of the 2026 São Paulo GP. Its `status` tells the browser when the link went down, when it will retry and how long it was down; the yellow/red bar under the top bar is drawn from that.

### 6.5 Penalties after the feed (`server/stewards.js`, `server/standings.js`, `public/js/classification.js`)

F1's feed closes soon after the flag, but the stewards can still be deciding cases left "after the race". In Abu Dhabi 2026 Norris's 5 s came three hours after the flag (FIA document 62): P4 → P5, which put Red Bull back ahead of McLaren. Race control only ever said "will be investigated after the race", and Jolpica took a day or more to catch up.

- **Reading the decisions.** `stewards()` reads the FIA's documents page (`fia.com/documents/championships/fia-formula-one-world-championship-14`). The first `event-title` block is the latest event and the only one with its documents listed. It keeps the `Infringement`, `Offence` and `Decision` documents with a car number, downloads each PDF once (its text is kept in `cache/fia/`) and reads Driver, Session, Fact and Decision with `pdfText()`. The FIA's PDFs use FlateDecode streams and Identity-H fonts with ToUnicode maps; `pdftext.js` handles exactly that and skips images and embedded fonts. `decisionPenalty()` turns the Decision line into `{ kind: 'time' | 'dt' | 'sg' | 'dsq', secs }`, or null for no further action, a reprimand, a fine or a grid drop.
- **Which session.** `sessionGroup()` puts the document's Session line into practice, qualifying, sprint qualifying, sprint or race. The reconnaissance and formation laps count as the race (Abu Dhabi 2026: car 51's practice start, document 60).
- **Only what the feed never had.** `afterFeed(decisions, raceControlTexts, session)` drops every decision whose penalty race control announced (matched by car and penalty), because those are already in F1's order or added as unserved. What's left is what the feed couldn't know.
- **Never twice.** The documents only count once the flag is out (a replay doesn't learn the future) and only for the same event. In the browser, `liveStandings()` adds them to the provisional result. Once Jolpica has the race, the app leaves Jolpica's standings alone unless a decision the feed never carried exists (`result.post`). On the server, `findFix()` applies a decision to Jolpica's result only when it can show Jolpica lacks it:
  1. If the session on screen is that race and finished, its order is F1's result without the decision.
  2. Otherwise it uses OpenF1's result, but only when OpenF1's race time for the car is the penalty more than Jolpica's (OpenF1 had Norris P5 the same evening).

  `applyFix()` then moves points and wins and reports `corrections` and who `moved`. When Jolpica catches up, nothing changes and `corrected` is false. Lawson's points are the reason team line-ups come from the race result (`teamsFrom()`): Jolpica lists every team a driver raced for in the season, not in order.
- **Cases settled.** `settledBy(state, stewards)` maps a stewards' case (`investigations.js`) to the document that decided it. The tower drops its INV badge, and the driver panel and results card show the decision.

`npm run check:standings` covers all of this against the Abu Dhabi recording and `tools/fixtures/abu-dhabi-2026.json`.

## 7. The front end

### 7.1 The store (`public/js/app.js`)

One object, `store`, is passed to every view. The useful parts:

| Member | Use |
| --- | --- |
| `state` | The merged F1 state (same shape as the feed). Read only. |
| `status`, `connected`, `replay`, `nextup` | Source status, WebSocket state, replay info, "up next" data. |
| `playNow()`, `dataNow()` | See [4.5](#45-time). |
| `selected`, `select(num, opts)` | The driver being followed. `select` with `{ reveal: true }` also opens the Driver panel. |
| `delay`, `setDelay(s)`, `sync(num)` | This screen's delay. |
| `dirty()` | Ask every view to redraw on the next frame. |
| `toast(text, cls, onClick)` | A pop-up message (`cls`: `'ok'`, `'red'`, `'rain'`, `'driver'`). |
| `notify(panelId)` | Put a dot on a panel's tab when it has news and isn't visible. |
| `history`, `circuit`, `schedule`, `map` | Lap history, circuit data (pit loss), season schedule, the map view. |
| `flagShow(key)`, `lightsOut()` | The flag and start-light animations. |
| `alerts` | Whether the followed driver gets pop-ups. |
| `fav`, `favNum()`, `setFavourite(f)` | Your favourite driver (`{ num, tla, name, team, colour }`), their car number in the session on screen (or `null`), and setting it (a record, a car number in this session, or `null`). |
| `favAuto`, `favAlerts`, `favRadio` | Follow them when a session starts; pop-ups for them while following someone else; play their radio as it arrives. Each has a `set…(on)`. |
| `standings` | The `/api/standings` answer, refreshed every 5 minutes (the server keeps Jolpica's for 30). |
| `showRound` | The round the How it ended page shows (`'last'` or a number), or `null` when it's closed. |
| `mascots` | The `/api/mascots` answer, or `null` when there are no pictures of your own. |

### 7.2 Views

A view is a class that takes `store` in its constructor and implements any of these:

| Hook | Called | Use it for |
| --- | --- | --- |
| `update()` | When something changed (at most every ~90 ms) | Redrawing from `store.state`. Compare with what you drew last time and skip when nothing changed. |
| `frame(now)` | Every animation frame (`now` = `playNow()`) | Smooth movement and ticking clocks. Keep it cheap. |
| `onMessage(t, topic, data, state)` | For every feed update, in order | Detecting events: "a car just pitted", "track status just changed". `update()` only sees the latest state, so anything about a change belongs here. |
| `reset(state, at)` | When a full state arrives | Clearing what `onMessage` built up. |

`onMessage` also sees `topic === '__init'`: a full state that arrived in the feed itself, after F1 reconnected (or, in a replay, where the recording has one). Whatever happened while the feed was away is only in that state. `moments.js` (`#catchUp`) adds the missed track status change, race control messages and retirements from it and then compares from the new state; without that, the lap-38 VSC of the 2026 Abu Dhabi race, which came only in such a state after a pause, never showed.

Register it in `app.js`: create it after the store and add it to the `views` array; if it has `onMessage`/`reset`, call them from `onMsgs()`/`onState()` like the others.

Full states also arrive on reconnects, delay changes and replay jumps. They are not events. The header compares `store.stateGen` (bumped on every full state) so it doesn't wave a flag or show a toast for them; do the same for anything that reacts to changes.

### 7.3 Panels and layout (`public/js/layout.js`)

- Each panel's markup is a `<section class="widget" id="w-<id>" data-w="<id>">` in `public/index.html`, optionally with a `<div class="w-tools">` for buttons shown in the panel's header. Sections start in `#parking` and the layout engine moves them into place.
- `WIDGETS` lists every panel: `id → { title, short, icon }`. `short` is used on phone tabs and preset thumbnails.
- `PRESETS` are whole layouts: columns (`w` = relative width) of groups (`h` = relative height) of tabs.
- The layout is saved per device in `localStorage.layout`. `#migrate()` adds panels that are new since the saved layout was made, so adding a panel never breaks someone's layout.
- Useful methods: `layout.reveal(id)` (bring a panel to the front), `layout.setFocus(id)` (single-panel view), `layout.show(id, on)`, `layout.placed(id)`, `layout.visible(id)`.
- Under 900 px wide the layout becomes one panel at a time with a bottom tab bar (`layout.mobile`).

### 7.4 Styling

- **All colours, fonts and sizes are tokens in `public/css/theme.css`.** Change a token and every panel follows. Dark is the default; `body[data-theme="paper"]` is the light theme. Data colours (purple/green times, flags, tyres, team colours) are separate from the greyscale interface on purpose.
- `body` carries the current choices as attributes: `data-theme`, `data-density` (`compact | comfortable | large`), `data-accent`, `data-track` (current flag: `green | yellow | sc | vsc | red | chequered | paused | none`) and `data-kind` (`race | quali | practice`). Style against these instead of adding classes from JavaScript.
- `public/css/app.css` is split into titled sections (`/* ===== map */` and so on). Keep new styles in the section they belong to, or add a new titled section at the end.
- Design rules the app follows: flat surfaces, hairline (1 px) rules, square-ish corners, one typeface (Inter, served locally), no decorative gradients. Motion is for things that happen (a position change, a flag, lights out), using the `--ease` and `--dur-*` tokens, and is turned off for `prefers-reduced-motion`.

### 7.5 Helpers worth knowing

- `format.js`: `esc()` (always escape text you put in HTML), `parseLap`, `fmtLap`, `fmtClock`, `sessionKind`, `sessionPhase`, `trackState`, `restartInfo`, `startProcedure`, `sessionOver`, `driverOrder`, `currentStint`, `stintList`, `teamColor`, `sessionLocalTime`.
- `history.js`: `store.history.of(num)` gives every lap of a car `{ lap, time, pb, purple, pit, sc, comp, pos, gap }`. `sc` marks a lap run at least partly under a safety car, VSC or red flag: leave those out of anything about pace (`crossover.js` does).
- `tracklimits.js`: `trackLimits(state)` reads race control into `{ [num]: { laps, strikes, bw, penalties } }`, each lap `{ lap, time, secs, turn, reason, limits, pit, next, strike, reinstated }` (memoised, so call it from `update()`). `deletionFor(car, lap, secs)` says whether a lap of the lap history was deleted, `describe(entry)` words it, `onFinalWarning(car)` is the black-and-white flag still standing, `summary(all)` is the whole session. The message formats it reads are listed at the top of the file; `npm run check:limits` shows any new wording in your recordings.
- `penalties.js`: `penalties(state, history)` gives each car's owed time penalty, drive-through or stop-go.
- `favourite.js`: `isFavourite(fav, num, tla)` for any row you draw, `favouriteNum(fav, driverList)`, and `STAR` (the icon). Match on the three-letter code first: a driver's race number can change between seasons.
- `classification.js`: `classify(state, { history, stewards })` is the result as it will stand, `{ order, feedOrder, official, extra, post, changed, dsq }`: unserved penalties added until F1 finalises the result, and the stewards' decisions after the feed (6.5). The results card, the championship and the server all use it, so they agree. Also `decisionPenalty()`, `afterFeed()`, `sessionGroup()`, `settledBy()`, `sameEvent()`.
- `championship.js`: `liveStandings(state, standings, schedule, { history, stewards })` adds the points each car would score from its place in `classify()`'s order (races and sprints, from lights out until the round shows up in Jolpica's standings, or later if a stewards' decision is missing there). `mode` is `live`, `provisional` or `corrected`; `pointsLeft(round, schedule)`, `titleRace(rows, left)`, `sessionRound()`, `ord()`. Change `RACE_POINTS` / `SPRINT_POINTS` if the points system changes.
- `trackgeo.js`: `projector(outline, { turn, mirror }, circuitKey)` turns MultiViewer's circuit coordinates (outline, corners, marshal sectors, GPS positions) into screen coordinates. F1's y axis points up and the screen's down, so the y flip after the rotation is what keeps circuits from coming out mirrored. It also checks the result against `DIRECTION` (which way each circuit runs) and puts a mirrored outline right.
- `media.js`: `avatar(driver)`, `headshot`, `teamLogo`, `carImage`, `img()`. Images that fail to load remove themselves.
- `tracker.js`: `EstimatedTracker` (positions from timing loops: `progress()`, `visible()`, `pace()`, `last()`) and `GpsTracker` (F1 TV positions).

### 7.6 Settings saved per device

All in `localStorage`: `layout, focus, mtab, towerCols, density, theme, accent, delay, selected, driverAlerts, flagAnim, mapFollow, paceMode, radarZoom, radioAuto, radioClean, teleA, teleB, favourite, favAuto, favAlerts, favRadio, favFollowed, champTab, mapView, podiumMascot` (`mapView` holds your turn and mirror for each circuit key; `podiumMascot` is `'0'` when the podium sloth is switched off). Clearing site data in the browser resets a device to defaults.

## 8. Recipes: common changes

### Add a panel

1. `public/index.html`: add `<section class="widget" id="w-mypanel" data-w="mypanel"><div class="mypanel" id="mypanel"></div></section>` inside `#parking`.
2. `public/js/layout.js`: add `mypanel: { title: 'My panel', short: 'Mine', icon: I('<svg path…>') }` to `WIDGETS`. Optionally add it to some `PRESETS`.
3. `public/js/views/mypanel.js`: a class with `constructor(store)` and `update()` that fills `#mypanel` from `store.state`.
4. `public/js/app.js`: import it, `const mine = new MyPanel(store);`, add `mine` to `views`.
5. `public/css/app.css`: a new titled section for its styles.

Existing layouts pick the new panel up automatically (see `#migrate()`).

### Add a timing tower column

In `public/js/views/tower.js`:

1. Add an entry to `COLUMNS`, in the position you want it: `id`, `label` (header text), `w` (its CSS grid width), `min` (pixels it needs), `prio` (higher = kept longer when the panel gets narrow), and optionally `off: true` (hidden until switched on), `race: true` (races only), `title` (tooltip).
2. Add its name to `LABELS`; that's what the **Columns** menu shows.
3. Add its cell to the row template in `#row()` at the same position as in `COLUMNS` (the row is a CSS grid built from the `w` values), and keep a reference to it in the object `#row()` returns.
4. Fill it in `update()` with `this.#set(row, 'myid', row.mycell, html, className)`. `#set` only touches the page when the value changed.
5. In `app.css`, add `.tower.hide-myid .c-myid { display: none; }` next to the other `hide-` rules, so it disappears when switched off or when space runs out.

The user's choice is saved per device in `towerCols`.

### React to something happening on track

Use `onMessage(t, topic, data, state)`: compare the incoming patch with what you remembered (see `moments.js`, which detects passes, pit stops, fastest laps, lights out and penalties). To show it in the Moments feed, add a case there with a `kind` and `cls` (style `.moment.<cls> .m-ico` in `app.css`).

### Change colours, fonts, sizes

Edit the tokens in `public/css/theme.css`. For the light theme, the `body[data-theme="paper"]` block. Text sizes per density are tokens too.

### Change or add a flag animation

`public/js/views/flagshow.js`: `FLAGS` maps a track-status key to a cloth (a colour token or `'chequered'`), optional printed text (`board`), how much it swings and for how long. The cloth is drawn strip by strip on a canvas in `ClothFlag.draw()`. `GLOW` sets the screen-edge colour per status. The header calls `store.flagShow(key)` when `trackState().key` changes.

### Change or add a podium mascot

`public/js/mascot.js`: `MASCOTS` maps a three-letter code to a mascot, `{ name, why, win: [lines], podium: [lines] }`. Verstappen's sloth is the only one; its picture is `slothSvg()`, in two poses: `'peek'` (head and paws over the top of a podium card, a crown for a win) and `'hang'` (on a vine, a medal for the place). A driver with a picture in `mascots/` but no entry in `MASCOTS` gets plain lines. `views/celebrate.js` decides when to show it. The winner is known when `SessionStatus` turns `Finished`, `Finalised` or `Ends`, and it waits 2.6 s so the chequered flag is seen first. P2 and P3 come when a car's `NumberOfLaps` goes up after that, i.e. when it crosses the line. It only reacts in races and sprints, never in the 1.5 s after a full state, and once per driver per session (`done`). The Layout menu's **On** calls `celebrate.demo()`. The podium cards on the results card and How it ended add `podiumPeek(code, place, store.mascots)`, and their redraw keys include `mascotsOn()` and `store.mascots`.

### Use another outside data source

Add a server endpoint (see [6.2](#62-adding-an-endpoint)) rather than calling the service from the browser: one place to cache, no CORS problems, phones on the Wi-Fi get it too. `server/weekend.js` is a complete example (spaced requests for a rate-limited API, a fallback chain, errors reported in the response, shorter caching when something failed).

### Handle a new F1 topic

Add it to `FREE_TOPICS` or `AUTH_TOPICS` in `server/f1feed.js`. It then arrives in `store.state.<Topic>` and in every view's `onMessage`. If its messages are complete batches rather than patches, add it to `REPLACE_TOPICS` in `merge.js`.

### Rules that change between seasons

A few regulation numbers are written into the code. Search for them if the rules change:

- Qualifying part lengths: 18/15/12 min, sprint qualifying 12/10/8 min (`header.js`, `sessionLen`).
- How many cars go through in Q1/Q2 when F1 doesn't say (`tower.js`, knockout zone).
- How long a formation lap may take before it reads "Waiting for the start" (12 min, `startProcedure()` in `format.js`).
- When a finished session counts as old (60 min after its scheduled end, `sessionOver()`).
- Track limits: three strikes for the black-and-white flag, then a report to the stewards (only shown in words; the app counts strikes and reads the flag and penalty from race control, so a change of rule needs no code).
- Championship points: 25-18-15-12-10-8-6-4-2-1 for a race, 8 to 1 for a sprint, no fastest-lap point (`RACE_POINTS`, `SPRINT_POINTS` in `championship.js`). The Q1 knockout count in the favourite's top-bar chip mirrors the tower's (`header.js`).

Drivers, teams, colours, photos, circuits and the calendar all come from live sources and need no changes. A new circuit is drawn the right way round without changes too; add it to `DIRECTION` in `trackgeo.js` (`'cw'` or `'anti'`, by F1's circuit key) so the map can check it, then run `npm run check:maps`.

## 9. Testing and debugging

There is no test framework; the app is tested by running it.

- **The demo** covers most of a race in 15 minutes at `--speed 6`, including the start sequence (countdown 20 s, formation lap, lights out at 50 s of demo time), VSC, safety car, pit stops, a 5 s penalty, track limits (one driver reaches three strikes, the black-and-white flag and a penalty; one lap is given back) and radio.
- **Recordings are real fixtures.** `npm run replay -- <file> --speed 10 --skip 900`, or the Replays list and player bar, replay any saved session with exactly what F1 sent: red flags, rain, qualifying knock-outs, reconnects. Keep interesting ones.
- **Run a second copy** with `--port 3111 --no-record` to test a change while the main one keeps recording.
- **Deleted laps**: `npm run check:limits` checks the race-control reader against messages F1 really sent (pit laps, next-lap pairs, laps given back, double yellows), then reads every recording and lists anything it didn't understand. Pass a folder to read other recordings: `node tools/check-limits.mjs <folder>`.
- **Penalties and the championship**: `npm run check:standings` checks the FIA document reader, `classify()`, `liveStandings()` and the server's `findFix()`/`applyFix()` against the 2026 Abu Dhabi race. Expected: Norris P5 and Russell P4, Red Bull 485 ahead of McLaren 484, Lawson's points with Racing Bulls, nothing added twice once Jolpica has the decision, and nothing from the documents mid-race. It needs that race's recording; pass its folder if it isn't in `recordings/`: `node tools/check-standings.mjs <folder>`.
- **Track maps**: `npm run check:maps` checks every circuit in `DIRECTION` is drawn the right way round (not as its mirror image), and that turning and mirroring behave. It uses `cache/circuits/` and downloads any outline it doesn't have.
- **Syntax check** everything quickly: `for f in server/*.js public/js/*.js public/js/views/*.js; do node --check "$f"; done`.
- **Pure functions can be tried in Node directly**, since `format.js`, `merge.js`, `history.js`, `penalties.js`, `tracklimits.js`, `classification.js`, `championship.js`, `crossover.js` and `trackgeo.js` have no browser dependencies:
  ```bash
  node -e "import('./public/js/format.js').then(f => console.log(f.parseLap('1:13.018')))"
  ```
- **Fake hub**: `F1_HUB_URL` points the live feed somewhere else (for example a small SignalR test server) to simulate outages or odd messages.
- **In the browser**: the page has no build step, so the developer tools show the real source files. Errors in a view are caught per view and logged to the console (one broken view doesn't stop the others).
- **Phones**: open the phone address from Settings, or use the browser's device emulation (under 900 px wide switches to the phone layout).

## 10. Outside services

Everything is free and needs no account. If one disappears, only its own feature stops.

| Service | Used for | If it's down |
| --- | --- | --- |
| F1 live timing (`livetiming.formula1.com`) | All timing, radio clips | No live data; replays and demo still work. |
| MultiViewer (`api.multiviewer.app`) | Circuit outlines, pit-loss figures | Cached outlines keep working; new circuits show no map. |
| F1 media (`media.formula1.com`) | Driver photos, team logos, cars | No pictures (cached ones stay). |
| OpenF1 (`api.openf1.org`) | Up next: sessions, starting grid, qualifying result, drivers, this weekend's session results; F1's result after the stewards' later decisions | Falls back to formula1.com's grid and the feed's own qualifying order; the favourite's card leaves out the weekend; a later decision is applied only while the race's own timing is on screen. |
| FIA documents (`www.fia.com`) | The stewards' decisions, including those made after F1's feed closed | Penalties given after the race wait for Jolpica; cases left "after the race" stay open on screen. |
| formula1.com results pages | Penalty explanation under the grid (and the grid itself as a fallback) | The grid still shows; drivers read "Down 5" without a reason. |
| Open-Meteo | Rain forecast on the radar, forecast for the start | No forecast. |
| Hugging Face (first run only) | Downloading the Whisper speech model into `cache/models/` | Transcription waits until it can download; once downloaded it works offline. |
| RainViewer | Radar frames | No radar frames. |
| Esri (ArcGIS) | Grey base map under the radar | Radar without a base map. |
| Jolpica (Ergast) | Season schedule, circuit coordinates, both championships, every round's result | No schedule-based countdown or weather location; no Championship panel, championship lines or How it ended. |

## 11. Conventions

- **No build step, no framework, few dependencies**: `ws`, `@microsoft/signalr`, `qrcode`, plus `@huggingface/transformers` and `mpg123-decoder` for radio transcription (loaded only when needed; Pit Wall runs without them). Keep it that way unless there is a strong reason: anyone can open a file and change it.
- **Comments say why**, not what. The feed has many traps (section 5); when you work around one, write down what F1 does.
- **Escape everything** that comes from outside before it goes into HTML (`esc()`).
- **Fail soft.** An outside service, a broken image or one view's bug must never take the dashboard down.
- **Per-device settings** go in `localStorage`; the laptop's own settings go in `config.json`.
- **Git**: work on a branch (`feature/...`, `fix/...`, `docs/...`), commit with one-line messages, merge into `main` with `--no-ff`, push both. Bump `version` in `package.json` for anything users would notice; it shows in Settings → About and in the terminal on start.
