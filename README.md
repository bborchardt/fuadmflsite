# FUAD league site

Custom features for the Fuad Reveiz Fan Club Dynasty League on MyFantasyLeague (MFL), and a daily
job that does the commissioner's routine chores. The site code is published to GitHub Pages and
runs inside MFL's own pages, loaded by a home page message.

## What it does

**For members**, on the league site: the version the header loads (`site/v<N>/`).
- **v2**, the beta, and the version of FUAD's 2025 site: MFL's pages redrawn for phones, in sections (Home, Lineup, League, Moves,
  Rosters), with a team sheet, a player popup and a choice of looks. Home has the alerts (cap, roster
  limit, IR, contract lengths due), the commissioner's results screen, and the form
  members send their contract lengths with; Moves keeps add, drop, IR and trades within the rules.
  A phone can add it to its home screen as an app.
- **v1**, the main version this season: the Contracts tab (salaries, contract years, a cut calculator, rookie and
  franchise salaries), League Alerts on the Main tab, and the Commish and Links tabs.

**For the commissioner**, a job every morning (about 07:40 UTC) that does the routine chores:
salary snapshots, cap penalties, contract years, payouts, RFA salaries and backup starters. It also
checks the league's rules, and checks what v2 reads from MFL before a member meets a change. The
[commissioner's guide](docs/commissioner.md#the-daily-job) lists each chore and what's left for you.

A rule a team is breaking, or something for the commissioner to do in MFL, goes on the league's
"Needs the commissioner" issue, and GitHub emails each new one. Only something broken (a chore's
error, a change at MFL, a setup mistake) fails the run. Chores that write to MFL only log what they
would do until they're switched on.

## How to use it

The [commissioner's guide](docs/commissioner.md) covers pasting into MFL, betas and versions, the
daily job's settings and runs, each season's steps, and what to do when something breaks.

## Developing

A second league can try the site with no code change, and any setting can be tried on one: see
"Test leagues" and "Forking" in docs/settings.md.

- After `npm ci` (Node 24+): `npm test` runs the unit tests, and `npm run lint` runs ESLint's
  standard rules and checks that what runs in members' browsers stays within ES2020 (Safari since
  iOS 14).
- `npm run build` makes `dist/` as GitHub Pages publishes it, v2 bundled into one minified file.
- `uv run --no-project --with playwright python tools/app-icons.py` redraws v2's home screen icons.
- `python3 tools/dev-server.py`, then `?fuadPreview=local` on a league page, runs your working copy
  on the real site, unbundled.
- `uv run --no-project --with playwright python tools/verify/verify.py compare --local v1` renders the
  live league page with and without your working copy and compares every area.
- `uv run --no-project --with playwright python tools/verify/screens.py compare` uses v2's screens,
  the message board's included, loaded from pages saved from the clone league, on master and on your working
  copy, and lists every step whose HTML or moves to MFL differ, and every move whose message doesn't
  match how MFL answered it (lands, fails, refuses, lags, can't be reached); `--built` uses the
  working copy as Pages publishes it, and `check` checks the messages alone. It asks MFL for nothing but
  the skin stylesheets the fallback screens use, fetched once into `tools/verify/mfl-skins/`, as
  `skins.py` fetches them; `layout.py` draws those screens too, and `speed.py` does when you name one.
- `uv run --no-project --with playwright python tools/verify/layout.py` draws the same screens in
  WebKit at phones' widths from 320 to 440, just past where the desktop layout starts, an iPhone's app
  turned sideways, 1024px and a desktop's, and lists text squeezed to a few letters a line, anything
  past the window's edge or cut off, a control left past the edge of a table that scrolls sideways,
  controls drawn over each other, a row's text off its middle, and
  heights left wrong after the window turns; `--engine chromium` or `firefox` and `--widths` draw in
  another engine, `--minimum` draws with the stylesheet as a browser at the minimum reads it (the
  newer CSS taken out), `--shots DIR` saves a screenshot of each screen with a finding. About a
  minute and a half; the pull request's Browser checks run it in all three engines.
- `uv run --no-project --with playwright python tools/verify/phases.py` draws every view on nine dates
  through the league's year (offseason, draft, cut-down, preseason, season, trade deadline, playoffs,
  season over), from the same saved pages reshaped for each date, with and without the trade
  deadline's franchise snapshot, on master and on your working copy, and lists every view that
  differs; a request no saved page answers fails it.
- `uv run --no-project --with playwright python tools/verify/requests.py` walks a member through every
  view twice, first with nothing stored and then again, on master and on your working copy, and
  fails if a step asks MFL for more than it did, listing what it adds. When a pull request adds a
  read on purpose, label it "more requests" and say in its description why each is needed: the check
  then lists them and passes.
- `uv run --no-project --with playwright python tools/verify/speed.py` times Lineup and Home from the
  same saved pages over a simulated slow phone connection, pictures, fonts and third-party scripts
  at typical sizes: when the page shows, how long MFL's own page shows first, when v2's screen is
  drawn and when its data is in; `--cache nextday` times a visit a day after the last, `--built`
  times the bundle, `--no-lookbehind` makes a `new RegExp` with a lookbehind throw, as on iPhones before iOS 16.4.
- `uv run --no-project --with playwright python tools/verify/header.py --built` loads saved pages with
  `mfl/message-header.html` as their header, in Chromium and WebKit, through each beta, fallback and
  failure case, before the commissioner pastes it; `speed.py` times it, with that header by default.
- `uv run --no-project --with playwright python tools/verify/pages.py` loads every page the capture
  bookmark or the daily job's "Save pages" saved (`tests/fixtures/pages/`, each season stage's in `stages/`, with the test
  league's exports, which `tests/stage-exports.test.mjs` reads), as the guest, a member or the commissioner got it, with
  the working copy built and v2 as the main version, and checks which of v2's screens takes each one,
  or that MFL's page stays.
- `uv run --no-project --with playwright python tools/verify/skins.py` draws v2's screens in each look,
  with the look's MFL skin and without it, and lists every style the skin changes on v2's parts. MFL's
  stylesheets are fetched on the first run into `tools/verify/mfl-skins/`, which git ignores; `--refresh` fetches them again
  and updates their fingerprints in `tools/verify/skins.json`, so a skin MFL changed shows in git diff.
- On a pull request that touches the site, the header or the harness, GitHub runs `pages.py`,
  `header.py --built`, `requests.py --built` against the pull request's base, and `layout.py` in
  WebKit at every width, in Chromium and Firefox, and with `--minimum`
  (`.github/workflows/browser-checks.yml`, and `requests-check.yml` for `requests.py`, which a label
  change runs again); the others list differences to read, and are run by hand.

## What's where

| Path | What it is |
|---|---|
| `site/v<N>/` | One version of the site: `fuad.js` (entry point), `loader.js` (which version runs), `fuad.css` |
| `site/v<N>/lib/` | League rules and logic, shared with the daily job |
| `site/v<N>/ui/` | v1: League Alerts on the Main tab, and the Contracts, Commish and Links tabs. v2: its sections (Home, Lineup, League, Moves, Rosters), the frame (site menu, team sheet) and the player popup |
| `mfl/` | What goes in MFL's home page messages |
| `site/capture/` | A bookmark that saves MFL's pages as the viewer gets them, private details taken out, for tests |
| `jobs/` | The daily job (`.github/workflows/chores.yml` runs `jobs/daily.mjs`, called on a schedule by each league's own repository: FUAD's is [bborchardt/fuad-league](https://github.com/bborchardt/fuad-league)) |
| `tests/` | Unit tests |
| `tools/` | The build for Pages, local preview server, the live-page comparison, and the offline comparison and timing of v2's screens with its saved pages |
| `docs/` | [Design decisions](docs/design.md), [MFL facts](docs/mfl.md), [league settings](docs/settings.md) and the [commissioner's guide](docs/commissioner.md) |

A league's own repository's `league-data` branch holds what the job writes: franchise salary
snapshots, the team icons' stills, each season's copy of the trade values and its chore log, published on that repository's Pages.
