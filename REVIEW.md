# REVIEW.md: review charter for fuadmflsite

## Purpose and users
Custom features and a daily chores job for the Fuad Reveiz Fan Club Dynasty League on MFL, which
other leagues can fork or try.
Users: ~12 league members on phones (down to 320px, iOS 14.5, Chrome 88), using v2 (beta) or v1
(frozen); one commissioner who is also the only developer; other leagues' commissioners who fork
the site or try it on a test league (docs/settings.md: Test leagues, Forking); AI agents working
from AGENTS.md.

## Priorities
1. Never write wrong data to MFL (dry run by default, chores off until `apply`, per-run caps).
2. Members' pages keep working on old devices; a bug costs a feature, never the page.
3. Outside changes at MFL are caught before members hit them.
4. Keep the load on MFL low (it throttles by machine).
5. Simplicity for one maintainer.
6. Other leagues can use it through settings alone, without a code change.

## Human interfaces
- Member UI: sentence case, plain league terms. A failed move reads "Couldn't <verb> <player>:
  <MFL's reason>." Done lines use `role=status` and failures `role=alert`. State is kept through
  ui/kept.js. Contrast is tested per look (tests/looks.test.mjs).
- League settings (settings/<league>/<season>.json over site/vN/defaults.json, and a test league's
  settings line in its header): an
  interface for forks and test leagues, documented in docs/settings.md. Keys and their meanings stay
  stable; a change that would break an existing league's settings needs a new key or a new version.
- Daily job: repository variables in UPPER_SNAKE; a chore writes only on `apply`. What it raises
  is one of `jobs/run-log.mjs`'s three kinds (docs/design.md: The daily job): `needsAttention` only
  for what broke, which fails the run; `forCommissioner` for a rule broken or what's to do by hand,
  under a key that stays the same while its words change, saying what to do in MFL rather than on
  one of the site's tabs; `warning` for what needs nothing yet.
- MFL pastes: the whole file from master, tab messages first, header last.
- Dev CLI: Python argparse tools run through uv; `--built`, `--base`, `--ref`, and `--only` as a
  comma list.

## Architecture
- `site/vN/lib/`: rules and export helpers shared with the job; no DOM, no ui/ imports.
- `ui/*-model.js`: pure state and readers for its own feature, with no DOM or fetch. Other sections
  don't import a model for general helpers. `*-view.js`: HTML strings through `esc`.
  `ui/<feature>.js`: wiring and fetches.
- Shared display formatting (times, money, names) goes in `ui/format.js`. What Moves' sections share
  goes in `ui/moves-model.js` (no DOM or fetching, so models can use it) or `ui/moves.js` (fetches
  and forms). MFL's weekly waiver events (locks and blind bid runs), which Home and Add both read,
  are `ui/calendar.js`.
- `ui/page-fetch.js`: every request to MFL goes through it, `mflFetch` for reads, `mflConfirm` for
  the reads that confirm a move or finish one under way, and `mflSend` for moves, so a 429 holds reads on every page. A direct
  `fetch` is only for the site's own files on Pages, GitHub's list of the daily job's runs, and
  the NFL data hub's files (below). `ui/store.js`: localStorage.
- `jobs/daily.mjs` only sequences: it reads the environment, runs the chores in order, collects
  flags and writes the summary and outputs. The MFL transport and session (login, request spacing,
  timeouts, waiting out refusals) are `jobs/mfl-session.mjs`, the run's log and flags
  `jobs/run-log.mjs`. Each chore is `jobs/<chore>.mjs`, taking the context `jobs/chore-context.mjs`
  makes (lib, the MFL session, log, choreLog, needsAttention, dryRun, the shared reads and the
  import); a new chore starts that way. A value one chore needs from another is passed in
  explicitly. No chore module, nor the session or the run log, holds a run's state at module level. `jobs/<chore>.mjs` import no lib/:
  they take the version's from the context, as `const {names} = lib.<name>;`, the form
  `tests/guards.test.mjs` reads.
- Writes to MFL go only through `jobs/mfl-import.mjs` / `jobs/mfl-form.mjs`. No import cycles.
- Outside services: members' pages depend only on MFL and GitHub Pages (v2's reads checked by
  requests.py, a member's Home among them). The exceptions are the
  devices form (Google Forms), which only receives error reports after the page has run, and
  GitHub's API, which only the commissioner's Home asks, after My alerts first draws. The NFL data
  hub is GitHub Pages too, but another site's, which only the player popup, as it opens, Rosters ›
  Players, Teams and a team's page, League › Power, and Moves › Add and Trades ask. The daily job depends on MFL, GitHub, the NFL data hub's values file, and, for backup starters and the anti-tanking check, nflverse's weekly rosters
  and DynastyProcess's player IDs; the NFL data hub's run on nflverse's contracts, DynastyProcess's
  player IDs, FantasyCalc's values, nflverse's and ffverse's stats files (the usage stats) and the hub's own Pages. Any new outside service is a decision recorded under Accepted decisions, saying what
  happens while it's down.
- Design docs: docs/design.md, docs/mfl.md.

## Complexity budget
- Defending against outside change at MFL (readers that return null, shape checks, saved pages,
  fallbacks) is accepted cost.
- A settings mode for another league is welcome, with tests for each mode, run under it through
  `tests/fixtures/settings.mjs` (`withSettings` for what's read when called, `underSettings` for
  what lib/ fixes on import). It stays in lib/ where
  it can, so ui/ reads computed results rather than branching on the mode.
- The old-device minimum (ES2020, one bundled file) is a fixed constraint.
- New runtime dependencies are rare (today jsdom, sharp and hyparquet, the job's reader of nflverse's contracts).
- One DOM parser outside a real browser: jsdom, the one the job reads MFL's pages with, while the
  job needs it. Tests use it too, through `tests/fixtures/dom.mjs`.
- Cost is measured in one maintainer's reading time.
- Logging for the devices form is to see that something fails, where, and roughly how often. Exact
  counts aren't worth code: a failure logged more than once, or logged by each caller, is left as it
  is (the header merges identical labels into one, with a count) unless it takes rows or labels
  another error would need (the header's limits: `mfl/message-header.html`, `report` and
  `noteError`).

## Performance
- Hot paths: the first view of Lineup and Home on an old iPhone on a slow connection, the direct
  path (v2 as the main version) first.
- Most important: the number of requests to MFL, guarded in CI by requests.py against the base
  branch. Then round trips, hence one bundle.
- Budget: v2's fuad.js at most 200 KB gzipped, raised only on purpose, as "more requests" is
  (`BUDGET_KB` in tools/bundle-budget.mjs, which fails CI's build over it).
- Nothing a member waits on comes from a third party: before v2's screen is drawn, v2's requests go
  only to MFL and GitHub Pages (no outside stylesheet, `@import`, font or script), but for
  fuad.css's Barlow fonts from Google, kept there for Google's year-long cache (docs/design.md:
  v2's fonts are Google's). MFL's own page loads its fonts and scripts from elsewhere,
  which v2 doesn't change.
- The job's speed doesn't matter; its request count does.

## Testing strategy
- Node unit and DOM tests (`npm test`), parsing pages with jsdom.
- tests/daily.test.mjs: end-to-end runs of the job against a fake MFL (tests/fixtures/fake-mfl.mjs);
  end to end is preferred over mocks.
- Guard tests for the repo's own rules (readers, export shapes, stored shapes, saved pages, the
  regex guard).
- Playwright browser checks: pages, header, requests and layout run in CI on site/mfl/tools
  changes; screens, phases, speed and skins are run by hand.
- TZ pinned, no network, no skipped tests.
- The highest-risk code is the job's writes to MFL. Each condition that decides a write has a test
  that fails without it, and each deadline or limit that decides one is tested on each side of it,
  not necessarily at the exact second. The per-run caps are exempt: a slip there only makes the job
  refuse to write.
- Each outside service the job uses has a test for it being unreachable.

## Documentation
- README: an overview plus a reference for the developer tools. docs/commissioner.md: the
  commissioner's how-to, and the one full list of the job's chores. design.md and mfl.md: the
  reasons for the design, and MFL facts. settings.md: the settings reference. AGENTS.md: rules and
  traps for agents.
- Each fact has one home doc; other docs give a line and link to it, never a second copy.
- docs/settings.md is the contract for league settings: a change to a settings key, default or
  meaning changes it in the same PR.
- Voice: the present state, no history, plain words, the UI's own names; the guide speaks to "you".
  Comments give the why only.

## Accepted decisions
- Reviews report real problems: something that breaks, writes wrong data, misleads a member or the
  commissioner into a wrong action, or costs real time. The wording of the job's flags and messages
  (whether one names MFL's exact page) and a doc sentence that is imprecise without leading anyone
  into a wrong change or action aren't findings. Dismisses the flags in jobs/backup-starters.mjs
  (lineup not set), jobs/drop-penalties.mjs (unpriced drops) and jobs/payouts.mjs (the per-run cap)
  naming no page, and docs/design.md's sentence on which lib/ files hold the rules.
- Settings modes for leagues not listed in settings/ (forks, test leagues) are accepted, each
  covered by tests, while supporting forks is a goal. Dismisses the complexity finding on
  `playoffs.rounds`, `allPlayTop`/`placeAmounts`, `rookieScale.firstPickFromRank` and
  `allPlayThenPlayoffFinish`.
- Devices form (Google Forms): members' error reports go there after the page has run. While it's
  down, reports are lost and the page is unaffected. (mfl/message-header.html: the devices form,
  `DEVICES`)
- GitHub's API (the daily job's last scheduled run): only the commissioner's Home asks, after My
  alerts first draws and when Home is shown again, at most once in 6 hours (hourly while the alert
  shows; an hour after a failure), for the alert that the job hasn't run on schedule in 36 hours.
  While it's down, the alert isn't shown and the failure is logged; the page is unaffected.
  (ui/home.js: `lastRunOf`, `checkRun`)
- The NFL data hub (`https://bborchardt.github.io/fuad-nfl-data/`, its own repository's Pages): the
  player popup asks for the NFL contracts once a page, as it first opens, as Pages' cache allows (10
  minutes). While it's down, or the file isn't as the source writes it (logged), the popup leaves the
  section out and is otherwise unaffected. Not this site's Pages (docs/design.md: NFL data).
  (ui/nfl-contracts.js: `loadContracts`) It asks for the usage stats the same way; while they're down,
  or not as the source writes them (logged), the popup leaves the Stats section out. Drawing them for
  the file's own season asks MFL for the league's `rules` export, kept a day and shared with Scores,
  for the expected points beside each week; without it they're left out. (ui/nfl-usage.js:
  `loadUsage`; ui/popup.js: `showStats`) Rosters › Players asks for the usage stats as it draws, even
  for a member who never picks Stats, to know whether to offer it: 138 KB compressed, downloaded once
  a day after the hub's update and otherwise a check Pages answers without the file, from GitHub, not
  MFL. While they're down it offers no Stats. It asks for the `rules` export only once Stats is shown,
  not again that page if it fails, the Exp pts column dashes without it. (ui/rosters.js: `askStats`,
  `askRules`) The popup, Rosters › Players and Moves › Add and Trades ask for the players' values
  once a page too, a league's `tradeValues` setting naming the file, which the browser keeps until the
  hub's next morning run (a season renewed from: its copy on the league's own Pages, a year); while
  it's down they show the file kept, however old, or with none leave the values out (Players, Add and
  Trades draw without them, and with them once they're in). (ui/nfl-values.js: `loadValues`,
  `seasonValues`) Teams and a team's page draw the same way with the teams' values, which in season
  need the next draft's order: Draft's standings and brackets, and its tanking posts (the board, and a
  request per "tanking" topic, once a page), which Teams then asks MFL for, only with
  values to show, and again as Draft does when it's shown again (ui/back.js). (ui/rosters.js: `teamWorth`)
  League › Power's dynasty value asks for the same values and picks, not the draft order (ui/team-values.js), with the
  page's league load, only in a league whose `tradeValues` names a file, its copy kept an hour; while
  the hub is down it's drawn from the file kept, and with none it's hidden, the panels above it
  unaffected. (ui/league.js: `power`)
- nflverse contracts and DynastyProcess player IDs: the NFL data hub's run reads both each morning,
  once for every league, as nothing in them is any league's. While either is down, or they match
  under 300 players, the run fails (emailing the hub's owner) and the hub keeps the last file, which
  the popup goes on showing; the next run tries again. A hub that can't be read publishes nothing.
  The values' run reads DynastyProcess's IDs too, for players' birthdates (League › Power's dynasty
  value): while they're down, or give under half of FantasyCalc's players one, the run publishes the
  values with the last file's birthdates and fails, emailing the hub's owner.
  (jobs/nfl-data.mjs, jobs/nfl-contracts.mjs, jobs/nfl-values.mjs)
- nflverse's play-by-play, snap counts, depth charts, Next Gen Stats, PFR's advanced stats and FTN's
  charting, and ffverse's expected stats: the NFL data hub's run reads them each morning for the
  usage stats, once for every league. While any is down, or one isn't as the source reads it, or
  they match under 300 players, the run fails (emailing the hub's owner) and the hub keeps the last
  file; the next run tries again. In September, while a new season's files come out, a missing or empty
  one has last season's file made again, unchanged, rather than fail, until the hub has the season's. (jobs/nfl-usage.mjs)
- FantasyCalc's dynasty and redraft values: the NFL data hub's run asks for each league format's two
  answers once each morning, within its terms (docs/design.md: NFL data). While it's down, or answers
  under 300 players with MFL's id (its redraft answer: 50), the run fails (emailing the hub's owner)
  and the hub keeps the last file, or for the redraft answer publishes the dynasty one with the last
  file's redraft trends; the next run tries again. (jobs/nfl-values.mjs)
- The NFL data hub's values file, for the daily job: each run copies it as the season's
  (jobs/values-copy.mjs). While it's down the copy stays as it was, logged, and the next run catches
  up; a file not as the hub's job writes it flags. Only the copy's last days before the league renews
  matter, so a short outage then leaves that season a day or two older.
- nflverse weekly rosters and DynastyProcess player IDs: backup starters reads them, and only when a
  week has backups waiting, and the anti-tanking check once a week, when a week is ready. While
  either is down, the run flags, nothing is written for unsettled weeks, payouts wait, the week stays
  unchecked, and the next run tries again. (jobs/backup-starters.mjs: `loadNflverse`, and daily.mjs
  giving payouts the chore's first open week; jobs/anti-tanking.mjs)
- v2 is bundled into one file, for round trips on slow phones; code splitting measured no faster on
  "slow" and slower on "3g". (design.md)
- v1 is frozen with its own lib/. (AGENTS.md)
- The morning check (jobs/mfl-check.mjs) loads the version's ui/ readers, so it catches an MFL
  change to a page or feed before a member meets it, judged by the same code members' browsers run.
  (design.md: Outside change)
- An import to MFL is sent once per run, never retried: one that timed out may have landed, so the
  next run re-reads MFL and does only what's still due. A failed import waits for that run. A
  commissioner's form (Submit Lineup, Recalculate Standings) that MFL turns away is asked again
  after a wait, as a form posted twice comes to the same (jobs/mfl-session.mjs `REFUSAL_WAITS_MS`);
  a form whose repeat would do harm passes `waits: []`, as the import does.
- The Moves fallback line keeps its own wording ("Error loading cap and roster data. Rule checks are
  disabled; …", Reload Page): a warning that the rule checks are off, louder on purpose than v2's
  routine failures. (site/v2/ui/moves.js: `FALLBACK_TEXT`; the commissioner's wording)
