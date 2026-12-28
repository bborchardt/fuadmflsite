# Commissioner's guide

What the commissioner does, on MFL and GitHub, to run the league site from this repo. How the code
works is in `README.md` and `docs/`.

## Pasting into MFL

The site reaches members through MFL home page messages. Their text lives in `mfl/`:

| File | MFL message | Used by |
|---|---|---|
| `message-header.html` | The header: a message set to appear on all league pages. It loads the site's code. | v1 and v2 |
| `message-contracts.html` | The Contracts tab's message | v1 only |
| `message-commish.html` | The Commish tab's message | v1 only |
| `message-links.html` | The Links tab's message | v1 only |

v2 draws everything from the header and ignores the three tabs. They stay while v1 is in use: on 2026's
site, anyone outside the beta, or falling back from it, gets v1. The 2025 site runs v2, so it needs only
the header. Once v1 is retired, the three tab messages can be
deleted from MFL.

MFL copies the messages forward when the league renews, so a message needs pasting only when a pull
request changes its file in `mfl/`, and that PR says which.

To paste one:
1. Open the file on GitHub, on `master`, and copy all of it.
2. In MFL, League › Setup › Messages Setup: open that message, replace its text with what you copied,
   and save.
3. When more than one file changed, paste the tab messages first and the header last. The header
   loads code that looks for the tabs' messages, so the tabs need to be in place before it.
4. Reload the league's home page and check that the site loads and the changed tab looks right.
   For the header, open it again in Messages Setup and check that it still ends as the file does,
   with the `start.js` script tag and the short script after it: MFL doesn't say how long a message
   may be.
   A change to the site's code shows a few minutes after its pull request merges; browsers keep the
   old copy up to 10 minutes more.

## Betas and versions

Each page runs the version its season's settings file names (`rules` in
`settings/<league>/<season>.json`, docs/settings.md): the header loads `site/start.js`, which picks
it, published with the site. A browser older than the minimum (docs/design.md: Devices) gets v1, for
FUAD only (v1 is FUAD's code), and MFL's own pages elsewhere, with a note that the league's tools are
unavailable; so does every member when the version can't load.

The beta is set at the top of the header (`mfl/message-header.html`), in `window.fuadVersions`:
`beta` is another version offered to some or all members, or `null` for none. They switch to it
themselves from the invitation on the home page (League Alerts in v1, Home in v2), and can switch
back. Change it in a pull request, then paste the header (Pasting a change, above). A `beta` that
names no version is offered to no one.
- **Offer a beta:** set `beta`. Two settings, commented out below it, narrow it:
  - `betaTeams: ["0001"]` offers it only to those franchise ids; `"guest"` includes visitors who
    aren't logged in. Without it, everyone is offered it, the commissioner (0000) included.
  - `betaFeedback: "<link to a board thread>"` links members to the thread for comments.
  - A member left out keeps the choice they made, so you can be in the beta as your team without
    being in it as the commissioner.
- **End a beta:** set `beta` to `null`. Members in it go back to the default, with nothing for them to
  do.
- **Try a version yourself, without offering it:** add `?fuadPreview=v2` to any league page's
  address. It lasts in your browser only, until `?fuadPreview=off`.
- **Make a version the default:** name it as the season's `rules` in a pull request, its copy of the
  season's file taking the file's place (docs/settings.md), then set `beta` to `null` and paste the
  header, and remove `JOB_BETA` if it named the version. Move `UNLISTED` in `site/start.js`, test
  leagues' version, to it too. Past seasons keep the version their files name.
- **Retire v1:** remove FUAD from `OLDER` in `site/start.js`. A browser older than the minimum then
  gets MFL's own pages with the unavailable note, instead of v1.
- MFL's app draws most screens itself, so members using it see MFL's own screens there, whichever
  version; a page it opens as MFL's web page runs the header (docs/mfl.md: MFL's app).

## The daily job

GitHub runs it every morning at about 07:40 UTC, as the "Daily chores" workflow under the Actions
tab of FUAD's own repository, [bborchardt/fuad-league](https://github.com/bborchardt/fuad-league),
which holds its schedule, secrets, variables and data. It:
- snapshots each franchise's salaries at the trade deadline;
- copies the day's trade values (FantasyCalc's, from the NFL data hub) as the season's, published
  with the site, so once the league renews the finished season's Rosters and player popup show the
  values it turned over with. A commit and a publish most days; nothing for you to do;
- makes small stills of the team icons for v2's lists, published with the site; an icon it can't
  make one of ("Team icons: … can't be made into a still") shows as uploaded, and is the owner's to
  change;
- charges cap penalties for dropped players;
- sets contract years for players added after the cut-down date, from the bid comment or a message
  board post within the hour;
- before the season, sets the lengths members send with v2's form (Home › My alerts), and from week
  1's kickoff 1 year for any still missing. Left for you: a length posted by hand in a "contract" topic (flagged), and the
  $5 a day for teams it flags as late past the cut-down (bylaw 12.6);
- records the payouts in MFL's accounting, as League › Winners works them out: "Most Points Week N"
  once the next week has kicked off (split between the teams tied for it), "All-play (W-L)" once week 14's
  scores are, and "1st Place", "2nd Place", "3rd Place" once the championship's are. Left for you:
  the pot's league-wide entries, before the championship (the places need them);
- after your contract-year rollover, sets the new RFAs (1 year to 0) to $0.01, once a season, so a
  salary you set later stays. Left for you: nothing, unless it flags that too many look like RFAs;
- puts in the backup starters members give in their lineup's Optional Message, or post in the
  "Conditional starters" thread (bylaw 16.5): a starter who was on his team's inactive list gets his
  backup, in the first run once both their games are over, or at the week's end if anything about it
  could still change. Once the week's games are over, the lineup is also put back where it changed
  after a pair's deadline, and the week's standings are recalculated if a lineup changed then (no
  email to the owners); nothing is posted, and the chore log says what changed. Left for you: what it flags (a name it can't place, an
  inactive starter who scored);
- flags rule problems (cap, the roster limit, IR) and anything it can't decide;
- once the championship week's games are over, moves every player on injured reserve back to his
  team's active roster, each run until the league renews, so you can turn off the teams' Injured
  Reserve right for the offseason (After the championship, under Each season). A team it puts past
  30 active is noted in the chore log, not flagged, as the limit starts again at the cut-down date;
- checks each regular season week, once its games are over and its backups are in, for a losing
  team's starter on bye or out after being on the injury report the day before his game. Left for
  you: each one found, and each starter who didn't play with no designation on the report the job
  kept the day before (or none kept), for you to check against that day's final report, as the run
  may have come before it, and each who didn't play because he was off his team's game-day roster
  (injured reserve, the practice squad, released), which no injury report lists. Each is on the issue for a week with the line to post if the loss shouldn't count
  (A loss that doesn't count, under Each season); the backup exception is yours to judge from the
  backups it lists;
- keeps the NFL injury report each run finds through the regular season (`injuries/` on `league-data`), for the
  anti-tanking rule's game-day exception: what a starter's status was the day before his game;
- tries what v2 reads from MFL (its exports, pages and feeds, as a member sees them), and flags one
  MFL has changed, usually before a member meets it, or didn't give that morning. Left for you:
  nothing in MFL (see An "MFL check" flag, under When something breaks).

It records what it did in the chore log (`chore-log.md`, on fuad-league's `league-data` branch).
fuad-league's Pages publishes `league-data`'s `data/` folder, the address FUAD's settings name as
`data`.

A payout you enter by hand isn't recorded again if it's worded as the job words it, under any team:
"Most Points Week 4" pays that week to that team, and a list of weeks, "Most points weeks 3,8",
counts as those weeks paid; "All-play (…)" under that team; "2nd Place…". Other wording ("weeks 2-4", "All Play")
gets it recorded twice.

- **The workflows:** fuad-league's `daily.yml` holds the schedule, grants the run `contents`,
  `actions` and `issues` (for the "Needs the commissioner" issue) to write, and passes the league's
  variables and secrets below to this repository's `chores.yml@master`, which does the chores with master's
  code on fuad-league's `league-data` branch; its `pages.yml` publishes the data. Another league
  starts from a copy of fuad-league (its README), once its settings file is here (docs/settings.md:
  Forking): without one, its runs stop. A run that writes starts from the default branch.
- **A branch's code:** this repository's "Dry run chores" workflow runs `chores.yml` from the branch
  it's started from, as a dry run, with this repository's copies of the secrets and variables, on
  fuad-league's `league-data` and published data (variables `DATA_REPOSITORY`, `bborchardt/fuad-league`,
  and `PAGES_DATA_URL`, its Pages address with `data/`).
- **Settings:** fuad-league's Settings › Secrets and variables › Actions.

  | Name | Kind | What it is |
  |---|---|---|
  | `MFL_USERNAME`, `MFL_PASSWORD` | secret | your commissioner login; without them it reads only public data |
  | `MFL_USER_AGENT` | secret | the client name registered with MFL; only for the job, never from your own computer |
  | `MFL_LEAGUE_ID` | variable | the league's id |
  | `MFL_HOST` | variable | the league's host, as `https://www44.myfantasyleague.com` |
  | `JOB_BETA` | variable | a version to run in place of the one the season's settings file names, as `v2`: the job's beta, so new code writes to MFL before members move to it. The season MFL is on must have a file that names it or a copy of its file for it (docs/settings.md), or the run fails with a flag saying so. The run's log names the version it ran. A dry run of a past season needs its `version` given while it's set. Unset, the file's version runs |
  | `DROP_PENALTIES`, `CONTRACT_YEARS`, `PAYOUTS`, `RFA_SALARIES`, `BACKUP_STARTERS`, `IR_ACTIVATIONS` | variable | `apply` to write that chore to MFL; `log` or unset only logs what it would do, each line saying which variable kept it from writing. `BACKUP_STARTERS` is the exception: unset, the chore doesn't run at all, as a league without bylaw 16.5's backups handles them itself. Any other value (`Apply`, `true`) fails the run with a flag naming it, and the chore only logs (backup starters: doesn't run). The run's summary lists what each is set to |

- **What it tells you** comes in three kinds, so a failed run always means something broke:
  - **The "Needs the commissioner, <season>" issue** in fuad-league, assigned to you, one a season:
    its list is what needs you as of the last run (rules a team is breaking, what's to do in MFL),
    and its comments, each emailed, log what came up new (docs/design.md: The daily job). The run
    itself stays green. A failed run leaves the issue as it was, since it may not have checked
    everything: what it found for you is on its page, and the first green run after the fix comments
    with whatever is new.
  - **A failed run** (GitHub emails you): something broke, such as a chore's error, a login MFL
    refused, MFL changing what v2 reads, or a setup mistake in the variables. It needs a fix, a code
    change, or only the next run (When something breaks).
  - **A warning** on the run's page, with no email: MFL didn't give a page this morning (An "MFL
    check" item, under When something breaks).

  The run's summary lists all of it. Its last line is how many requests the run sent MFL: a count
  that grows from one day to the next means a chore reads more than it did.
- **Run it now:** fuad-league's Actions › Daily chores › Run workflow, unticking **Dry run**. Left ticked, it only
  reports what it would do, on the run's summary page, and can try another league or settings: fill
  in only what to change (league, host when that league is on another server, settings as a header
  line's for an unlisted league, version, season, time). Unticked, a run given any of them stops
  before it starts, naming them. Each run reads as much from MFL as a daily one.
- **A missing franchise snapshot:** v1's Commish tab (as 0000, outside the beta) has a **Show
  franchise snapshot** button that shows the snapshot as text. Save that text as
  `franchise-<season>.json` (e.g. `franchise-2026.json`), commit it to fuad-league's `league-data` branch's
  `data/` folder, and the next run publishes it. It has each position's top 5 salaries; a league
  whose rookie scale is set by rank (`rookieScale.firstPickFromRank`, docs/settings.md) needs them
  down to the deepest rank, added below in the same form, or a rank past the list pays $1.

## NFL data

The "NFL data" workflow, under the Actions tab of the hub repository (bborchardt/fuad-nfl-data),
runs every morning (docs/design.md: NFL data) for every league at once: it publishes the NFL contracts the
player popup shows (OverTheCap's, from nflverse) and FantasyCalc's dynasty and redraft values, which Rosters ›
Players, Teams, each team's page, Moves › Add and Trades and the popup show, and the usage stats
for the popup (nflverse's play-by-play and other stats files, ffverse's expected stats), to the hub's Pages,
with a page crediting each source. Run it by hand to have a change
show at once; ticking Dry run reads and checks everything and publishes nothing. A run within 3
hours of the last one that published the values (even one that failed only on FantasyCalc's redraft
values) keeps them rather than ask FantasyCalc again, and a dry run doesn't ask it (docs/design.md:
NFL data).

## The devices form

The header sends a Google Form of yours rows saying which browsers members use and what errors they
hit (docs/design.md: Devices). Its responses sheet is the record; nothing reads it but you.

- **Setting it up (once):** a new Google Form with seven Short answer questions, named Team, Ran,
  Browser, Screen, Errors, Page and Timing, with no sign-in and no emails collected. From its ⋮ menu, Get
  pre-filled link: type each question's own name as its answer, Get link, and put the form id and
  each `entry.` number into `DEVICES` and `FIELDS` in `site/start.js` through a pull request.
- **Reading it, once a season and before a version becomes the default:** Ran says which version each team
  runs, so whether the league has moved to the beta; the oldest iOS in Browser says how far back the
  hand checks need to go (Safari's line reads `iPhone OS 18_7` on any iOS from 26 on, so its iOS is the
  `Version/` after it, e.g. `Version/26.4`; Chrome's, with `CriOS`, still gives it as `iPhone OS 27_2_1`); any row with Errors is a bug to look
  into; `-old` in Ran is a member below the minimum, getting v1. Timing says how long the screen
  took on that phone (docs/design.md: Devices says what each part means). Before and after a change
  meant to speed the site up, compare the middle (median) shown and ready of the day's first rows,
  iPhones and Android apart. Your own browsers send rows
  too, as 0000 or the team you Become, so loading a league page shows the wiring works. A row whose
  Browser says `HeadlessChrome` is a script's, not a member's: leave it out.

## Each season

The league renews in mid-March or later, never on a fixed date. The daily job moves to the new
season by itself.

**At renewal**, in order:
1. If MFL moved the league to another server, update the `MFL_HOST` variable.
2. Do the contract-year rollover in MFL: lower every player's contract years by 1.
3. Run the job by hand (Run it now). It sets the new RFAs (1 year to 0) to $0.01, since MFL won't
   take $0; the roster report shows it as $0.
4. Check the run's summary for that list.
5. Add the season's events to MFL's calendar (below).

**After the auction and the rookie draft:** as the commissioner (Become Commissioner), Home's My
alerts has **Load auction or rookie draft**. Copy the whole Franchises tab (or the Rookie tab) from
the league's sheet and paste it in; it lists, team by team, who is unloaded, loaded and set, and
asks about any owner or player name it can't place. **Send to MFL** goes through MFL's Load/Unload
Rosters, so no add rules or locks apply, then sets the salaries and years, clearing those of
players unloaded to no team; the rookie draft loads
the picks through MFL's draft import at the rookie scale, 0 years. Afterwards it reads MFL back and
lists anything still different; reading the sheet again sends just that.

**On MFL's calendar:** Home's Coming up, and the alerts that date members' deadlines, read these
events from the calendar. Add each season's as soon as its date is set; the title words are what the
site looks for:

| Event | Title must contain | Notes |
|---|---|---|
| The rookie draft | "draft" | |
| The final cut-down | a word starting "cut", e.g. "Final cut-down" | A one-time event at a set time, not a week. The roster limits (23–30) start then; without it, from week 1's kickoff. |
| The rollover | "contract year ends" | Members' last chance to cut players so the penalties clear before next season. |

No event is needed for the trade deadline or the blind-bid and waiver times: MFL puts its own on
the calendar from its trade and waiver settings. Without MFL's trade deadline event, the site uses
week 12's kickoff.

**At the trade deadline:** nothing to do. The daily job snapshots each franchise's salaries.

**After the championship:** the first run after the championship week's last game moves every player
on injured reserve to his team's active roster (with `IR_ACTIVATIONS` at `apply`, which reaches the
job only once fuad-league's `daily.yml` passes it to the chores as `ir_activations: ${{ vars.IR_ACTIVATIONS }}`;
the run's summary says what it got). Once its chore log
says so, turn off the teams' Injured Reserve right in MFL. Turn it back on before next season's week 1.
If that run fails with "MFL refused moving …", MFL wouldn't take the move from the commissioner: move
those players off IR yourself on MFL's Injured Reserve page before turning the right off. If it fails
with "… more than the quarter expected", the job moved no one: check MFL's rosters, and move the
players who are really on IR off it yourself on the same page.

**A loss that doesn't count (anti-tanking):** post it on the message board as Commissioner (Become
Commissioner), in a topic with "tanking" in its subject, one line per loss:

> Week 12: We Made a Kicker started Bhayshul Tuten, who was on the injury report the day before the game and didn't play.

Each line starts "Week N:" and the team's name as MFL has it, then "started"; the rest is as you like
("who was on bye"). The team's row on Rosters › Draft then says which losses don't count; a line
that names no team, or a week the team didn't lose, doesn't show there. Editing or deleting the post
undoes it. What counts and how the order changes: docs/design.md (Anti-tanking).

## When something breaks

- **The site doesn't load** (GitHub Pages down, or a bad deploy): MFL's own pages keep working. Where
  v1's custom tabs would be, members see "League tools are temporarily unavailable. MFL's own pages
  still work." A page still hidden behind "Loading…" shows MFL's page after 30 seconds. Nothing needs
  doing on MFL. Check the "Publish site" workflow under Actions: a failed run can be re-run from its
  page ("Re-run failed jobs" deploys again what was built), and a GitHub outage clears on its own.
- **The beta fails to load or start:** that member gets the default instead, with a bar that leads
  out of the beta. To take the beta down for everyone at once, set `beta` to `null` in MFL's header,
  then reload a league page and check that it loads: a slip in that block (a lost quote or comma)
  stops every version, not only the beta. Then make the same change in `mfl/message-header.html`
  through a pull request, so the next paste doesn't bring it back (Betas and versions).
- **A failed "NFL data" run** (Actions in the hub repository, bborchardt/fuad-nfl-data; GitHub
  emails you): nflverse's contracts file or stats files, ffverse's expected stats, DynastyProcess's id
  list or FantasyCalc's values couldn't be had, or have changed, or the hub's Pages couldn't be read. The hub keeps each failed source's
  file from the last run that published it (the popup's contracts included), so one that clears on
  the next run needs nothing; one that keeps coming back is a
  code change.
- **An "MFL check" item** is one of three kinds:
  - **A warning ending "Nothing to do if the next run reads it":** MFL didn't give that page, feed or
    export this morning (an error, a refusal, its home page, the network). The run stays green.
  - **A failed run, "as on the last run, so MFL may have changed it":** the same read missed two
    mornings running. A refusal that lasts (a feed answering 403) is a change, as below; one that
    clears the next morning needed nothing.
  - **A failed run for anything else:** MFL changed a page, feed or export v2 reads; the flag names which, and the
    item and field for an export. Members see "—" or MFL's own page there until v2 is changed to
    read it again, which is a code change, with nothing to do in MFL. When the flag says "MFL's page
    is saved on the run", the run's page has it under Artifacts (`mfl-pages`, kept 14 days),
    cleaned, to fix v2 against. A page of your own team in the real league isn't saved, as the
    run's files are public: run a dry run of the test league with **Save pages** ticked to get it.
- **New saved pages for the tests:** at each stage of the season (preseason, the draft, the regular
  season, the playoffs, the offseason), a dry run with **Save pages** ticked puts every page the
  check reads on the run, cleaned. Run it on the test league (league `50965`) for the team pages, and
  on the real league for history, rules, settings and Power. Each run's `mfl-pages` download goes
  into the tests as that stage's folder (`tests/fixtures/pages/stages/<year>-<stage>/`), by pull
  request, as the run has it. The test league's run also holds its exports (every one the job read,
  cleaned, the players' whole list aside for its size); only the test league's go in, as a logged-in
  export may hold what only members see.
- **The daily job failed:** something broke (The daily job, "What it tells you"): the email and the
  run's summary name it. One that's outside (MFL down, a login refused) clears on the next morning's
  run, or you can run it by hand; one that comes back is a code change. A league rule or a decision
  for you never fails the run: it's on the "Needs the commissioner" issue.
- **"The daily chores haven't run on schedule since …" in My alerts:** the schedule hasn't started a
  run in 36 hours, which GitHub doesn't email about. On fuad-league's Actions › Daily chores:
  - a banner saying the workflow is disabled (GitHub turns off a public repository's schedule after
    60 days without activity): **Enable workflow**
  - runs marked as failing to start, or none at all since that day: the workflow file may be broken
    (the run's page says why), or Actions may be down (githubstatus.com)
  - Run workflow by hand, with **dry run** off, does the day's chores, but the alert stays until the
    schedule runs again, as it's the schedule that's at fault. It clears within an hour of a
    scheduled run. Why it's read from GitHub: docs/design.md, "The commissioner is told when the
    job hasn't run".
