# Design

Why the league site and the daily job work the way they do. MFL's own behavior is in
[mfl.md](mfl.md).

## Goals

The site is for about a dozen league members checking in on their phones, and it should be a
pleasure to use. That is the test every change faces. Speed matters a great deal, but it is one
part of how the site feels, alongside screens that are calm, clear and predictable. A screen should
appear the way it will stay: nothing jumps as the rest of it arrives, and nothing slides out from
under a finger. A change that makes the site faster but feels worse to use is not an improvement.
When a gain is large enough to be worth some cost, that is the commissioner's choice, made with the
cost in plain view.

- Works well in a **phone browser**; members can't be assumed to use an app.
- **Stable on every device members use** (Devices, below): a bug or an older browser costs a member a
  feature at most, never the page, and what members' browsers run is known from what they report,
  not from members telling us.
- **One navigation layer:** v2's five sections (Home, Lineup, League, Moves, Rosters) replace the
  custom tabs rather than adding to them; whatever they leave out stays reachable from MFL's own
  menu, inside v2's site menu (☰). A link in MFL's pages to a page one of v2's views draws instead
  (Live Scoring, Weekly Results, Standings, Power Rank, Rosters, Draft Results, a team's page) leads
  to the view, so a page goes by one name; MFL's pages that show more than the view (Fantasy
  Schedule, Future Draft Picks) stay MFL's, under no section. v1 keeps the custom tabs as members
  know them.
- **The site menu is MFL's site:** its reports (Live Scoring, Weekly Results, Standings, Power Rank,
  Rosters, Draft Results) open MFL's own page in v2's frame, not v2's view (`menu` in `ownHref`,
  `ui/nav.js`), so its Printer Friendly Page prints MFL's page; from a view drawn on the home page
  it would print the home page (mfl.md: Layout). v2 stays out of a printer page, so it prints as
  MFL draws it. Members print from it to take rosters, standings and projections into a
  spreadsheet. Its screens that write
  (Add/Drops, Drop Players, Trades, Injured Reserve) still lead to v2's, so a move goes through
  v2's checks; MFL's page for one is what v2 falls back to. The same page reached from a section is
  v2's view: a report can be in both places, the section's for reading and the menu's for MFL's
  version of it.
- **One Back, the browser's:** a page reached by a link (a team's page, All moves, the message board)
  lights the section and view it lives under, which leads up; a section's link always opens its
  first view. A page gets a link of its own only up to a parent the sections can't
  reach, named for it (the board's ‹ Messages). Steps of a move (Add, Trades on phones) and v2's
  dialogs are history entries, so Back steps back through them or closes them, Android's Back and
  an iPhone's edge swipe included.
- **Back returns to a view as it was left; any other way to it starts it afresh** (`ui/kept.js`:
  Scores' week, Season and Best; Players' filters, search and sort; Draft's open rounds; All moves'
  filters; Accounting's Summary or Detailed), as a browser has it: a section's link, a view's tab, the menu or a link starts it afresh,
  and Back returns to it as it was left, from its own history entry, even after another page. The
  frame's own Back and Refresh make it feel like a browser, so it keeps a browser's rule, the one
  members know from MFL's pages, rather than an app's, where each tab keeps its state however it's
  come back to. Paging (Scores' weeks, All bids' runs) isn't an entry of its own, so Back leaves the
  view rather than stepping back a page.
- **A view shown again shows what's true now** (`ui/back.js`): Home, and each of League's and Rosters'
  views, when its section is tapped, another view on the same page is left for it, the app or tab is
  come back to, or Back finds it in the browser's cache, refreshes its panels once what it shows is 2
  minutes old or older than the last write on this device, keeping them on screen until the new
  answers are in (unless drawn before a write, below), and what was set on it (Scores' week, Players'
  filters) as `ui/kept.js` has it. Lineup, Add, Drop, IR and Trades read MFL's page afresh on every
  arrival (below). A page of its own (All moves, Rules, a screen that writes on its own page) loads
  again instead, unless the member has tapped or typed on it since it loaded, so what they've started
  stays as they left it; MFL's forms v2 restyles (Franchise setup, the message board's pages) stay as
  left, as loading one again could send it again. Nothing runs while it's away, and in view it
  refreshes only as its own polling does (Chat; Scores while games are on). `tests/back.test.mjs`
  fails on a screen that doesn't take part.
- **A member's own change shows on the next screen they see** (`markWrite` in `ui/store.js`): the
  browser keeps the time of the last write on this device in this league. A write counts when what
  it changes is shown anywhere else on the site from a kept copy: a move (Rosters, Home, League), a
  lineup's save (Scores, My alerts), a post, edit or deletion on the message board (Home's board
  panel, My alerts), Franchise setup (team names and icons). A chat message doesn't (shown only in
  Chat, which reads itself every few seconds and after a post), nor a watch-list star (only on
  Players, which holds the change itself), nor a look or Full width (how the site looks, not
  data). v2's own sends mark it (`mflSend`, unless `changes: false`), MFL's board and Franchise setup
  forms v2 restyles as they're sent (a failed one costs only a read), and a reload the member asks
  for (not Moves' own as above, nor a discarded tab loaded again). Whatever was read, kept or drawn before it and is kept less than a
  day (`upToDate`) is out of date: the page's shared answers, those kept in the browser, panels'
  saved copies, Home's league and Scores' lineups, each as of when it was asked for. A panel or Scores' week drawn from one shows its
  placeholders instead, as on a first visit, until MFL answers (or what it showed, a panel's dated "As of",
  if MFL doesn't), so it's never shown as current; Chat is never outdated. What's kept a day is left, as a write
  doesn't change it, but for Franchise setup's: a team's name is in the league's settings, kept a
  day, so Basic's save outdates what's kept up to a day too (`markDayWriteSent`), and again on
  MFL's page after it, as a read between could be from before MFL saved. It costs that device a few
  reads once, a few times a season. A team's icon in a list is the still the daily job
  publishes (`jobs/team-icons.mjs`), so a new one shows there as uploaded until its next run makes
  the still, on the team's own page at once, and on Franchise setup's Customize as saved, at a list's size and a team page's,
  with a line saying lists follow within a day. A change on another device, or on an MFL page v2
  doesn't restyle, shows once those copies are 2 minutes old, a team's name once its day is up; MFL's
  own lag after a change is MFL's.
- **A member's screens that write are on the home page** (`ui/here.js`; `drawLineupHere`,
  `drawAddHere`, `drawDropHere`, `drawIRHere`, `drawTradesHere`; `rebuiltFor` in `ui/nav.js`): Lineup
  and Moves › Add, Drop, IR and Trades are home page views (`#lineup`, `#moves-add`, `#moves-drop`,
  `#moves-ir`, `#moves-trades`), so a tap loads no MFL page, its scripts or v2 again. Trades' proposal
  is a page under its list (`#moves-trades/0002`; a counter `/counter-1003`, kept in the address;
  Rosters' Propose a trade `/player-<id>`, taken out once read): a change between them is an arrival,
  and on a phone its steps are each a Back entry, which moving between keeps its picks. A proposal
  shown again after the member left starts afresh at its first step, and Send returns to the list, the
  proposal's steps out of Back, as on MFL's page. A screen that writes starts afresh however it's come
  back to, Back included, apart from Back between its own steps (a proposal's, Add's player list, drop
  and review, which keep the address): what the member had picked or typed and not sent goes with it,
  filters and search included, as the screen reads MFL afresh and a move half made on an older read
  could be wrong unnoticed (a player claimed meanwhile, a group gone). It costs a member who leaves by
  mistake a few taps; none of these screens has a link that leaves it mid-move to look something up
  (the player popup stays on the screen, and on Add has no links), so a member doesn't lose a move by
  following one. A link like that added to one, a team's roster from a proposal say, is a reason to
  look at this again. Each fetches MFL's page for it, its links made whole, and draws it as that
  page's own screen does, moves included. A Moves screen's own reads (the rosters, pending bids and
  the rest) start with that fetch, as the two in turn would cost a round trip or more on a phone;
  Lineup's depend on the week MFL's page shows. A screen that writes reads MFL's page afresh on every
  arrival (its section or view tapped, another view left for it, Back to it), showing placeholders
  meanwhile as on the first, so what the member changed and didn't save goes when they leave; coming
  back to the app reads it afresh too, unless they've started on it, and an arrival during a save or
  move waits for it. The last drawing isn't shown meanwhile, as it may no longer be MFL's; coming
  back to the app, where the member hasn't gone anywhere, keeps it, dimmed, and their place in it.
  A move (an add or bid, a drop, an IR save, a trade answered or withdrawn) reads the page afresh to
  show its outcome, where MFL's page reloads, its drawing dimmed and locked until then. If MFL doesn't answer, it says so
  with Retry rather than show the last drawing. A page it can't use, or checks that can't load, are
  replaced by MFL's page (so Back skips it), where the screen draws as its own page. Rosters' Drop and
  IR on a player open his row (`#moves-drop/player-<id>`), and its Add his move at the drop step
  (`#moves-add/player-<id>`), Back returning to Rosters. Add fills MFL's form as MFL's picker script
  would (`ui/add-form.js`), as the page isn't run: only the picker at the version v2 copies, set up on
  the page as v2 copies it, else MFL's page (Outside change). The commissioner's view and a logged-out
  one keep MFL's pages.
- Within **MFL's rules**.
- **As few chores as possible** for the commissioner, stable year to year.

## How it fits together

- **The code runs inside MFL's pages,** loaded by a home page message from GitHub Pages. MFL's data
  is only readable from its own pages, and running there means it sees the league as the viewer
  does.
- **Published as few files as possible:** on a slow phone the wait is mostly round trips, one per
  level of imports, so GitHub Pages gets v2 bundled into one minified `fuad.js` (its on-demand
  parts still run only when asked for) and a minified `fuad.css`, built by `tools/build.mjs` in the
  publish workflow; a stale cache then re-checks one file. v1 is published as written. CI fails a
  `fuad.js` over its budget, gzipped (`tools/bundle-budget.mjs`), which also reports `fuad.css`'s.
- **v2's fonts are Google's:** `fuad.css` `@import`s Barlow and Barlow Condensed from Google Fonts,
  whose font files a browser keeps a year. Copies on Pages would be kept 10 minutes and downloaded
  again after every deploy, and drawn in the system font until they arrive.
- **One folder per version, pinned per season.** MFL keeps each season's site and copies the
  messages forward at renewal, so a past season keeps the version its file names, and the rules it
  was played under. Rule changes and visible redesigns get a new version; small fixes go in place. A
  version offered only as the beta changes in place, redesigns included: only its testers run it. So
  does one only a past season names: FUAD's 2025 site, finished, runs v2 as it stands, its rules' values held
  in its settings file (docs/settings.md), not in the version.
- **The commissioner's results screen** (Home › Load auction or rookie draft, `ui/load-form.js`,
  `lib/load.js`) reads the league's sheet as pasted from the spreadsheet and sends only what differs
  from MFL, so a run that stops partway is finished by reading the sheet again. Rosters go through
  Load/Unload Rosters, the commissioner's tool: it skips the add rules, and its `LOAD_ROSTERS`
  transactions are neither adds owing a length within the hour nor drops owing a penalty, so auction
  buys and rookies get theirs with Home's form. Names are matched to MFL's ignoring periods,
  apostrophes, hyphens and suffixes; one still unmatched is picked from a list, never guessed.
- **League rules live once, in `lib/`,** shared by the page and the daily job, so League Alerts and
  the job's flags can't disagree. The job loads them from the version its league's settings file names
  (docs/settings.md), so a new version's `lib/` must keep the exports the job reads.
- **A version is code; a league is data** (docs/settings.md). Only a league that runs the daily job
  is listed, with its rules locked in its settings files. Any other league is a test league, set up from
  its own header, so trying a value takes no code change and no version, and can't reach a listed
  league. It works with defaults rather than stopping, and says so; the job refuses it, as assumed
  rules are too little to write to MFL by.
- **NFL data, which is no league's, is published once for all of them** (NFL data): by the NFL data
  hub, its own repository's Pages, apart from the leagues' daily jobs.
- **The job writes only to its league's `league-data` branch,** in the league's own repository
  (FUAD's: bborchardt/fuad-league), which calls this one's `chores.yml` with master's code: the code
  is reviewed here, and each league's data, schedule and secrets are its commissioner's.
- **A member's look is their MFL skin** (v2's team sheet, `ui/looks.js`): each look is saved as one of
  MFL's skins, which MFL keeps with the franchise, so it follows the member to any device, and v2
  reads it from the page's own stylesheet link, asking MFL nothing and drawing the look before the
  page shows. The default look is saved as Commish Choice (the league's skin) and shown for any skin
  no look names. MFL's own pages, v1's included, take the skin too, so each look saves a skin in its
  colors. A save whose form is the commissioner's (no Commish Choice) is refused, saying why: after
  Become Commissioner in another tab, a team's page would save the league's skin (docs/mfl.md: Skin),
  every member on the default changed with it. Browser storage would keep a look per device; a franchise's notes aren't in any export,
  and are saved by the form that also holds the team's logo.
- **Team pictures** (`ui/team-pictures.js`): each team's icon, cropped round, beside its name in
  Standings, Scores, Rosters and on the message board, from the still the daily job makes, so a list
  costs a few KB and nothing moves; a team's page shows the upload itself, moving if it moves, or on
  desktop the logo, beside the name, as there's room. Each picture is downloaded only at the width it shows.
  A list asks for the still of the upload its page names, so a past season's site shows the icons it
  had; where there's none (a new upload until the job's next run, one the job can't make a still of,
  one it has no still of) the upload stands in. A team with no icon, or whose still and upload both
  won't load, has its initials in a list's circle (its name's first two words, a leading "The" left
  out of a longer one), so the names line up; a league that publishes no stills shows neither. On a
  team's page a picture that won't load leaves the name, the logo giving way to the icon. The addresses come from
  MFL's page (`franchiseDatabase`), so nothing more is asked of MFL.
- **Owners on Rosters, for members and the commissioner:** each team's owner under its name in Teams, and on a team's page
  (My team too) their email beside it, from the league export MFL gives a logged-in member. MFL gives
  every owner's email there whatever their "let leaguemates see" choice; the league shares its emails
  anyway, so all are shown. They're filled in after a panel draws, never into what it saves, as a
  saved copy is shown to whoever opens the page next on that device, and Moves keeps its copy of the
  export without them. The export itself is kept a day per viewer (page-fetch.js), so they cost no
  request of MFL.
- **Three looks are team colours** (Vikings, Packers, Cowboys), for the league's fans of those teams,
  each saved as MFL's skin for that team, so MFL's own pages match.
- **The commissioner's view follows their team's look, marked in v2's colours:** the commissioner's
  skin is the league's (docs/mfl.md), so one saved for them would change the default look too, and MFL
  shows a team's skin only to that team. So v2 keeps the skin in the browser, per league, when it sees
  the commissioner's own team (the page with Become Commissioner), and draws it for team 0000. On a
  device that hasn't seen their team it's the default look, and the team sheet says so. A look a
  person picks is theirs, not a league's; a test league is told apart by its wordmark on any device.
  The accent is blue on a dark look and magenta on a light one, in place of the look's own, so the view
  is marked even scrolled past the header, with a bar along the top and a Commissioner tag by the wordmark.
- **The header's loading cover goes up at its top**, in a short script before its long one: MFL sends
  a page in parts (docs/mfl.md: Pages arrive in parts) and the browser draws what has come, so a cover
  raised at the end of the long script let MFL's page show first. The short one covers wherever a
  version other than v1 may run, from the settings, the stored choice and the address alone; the long
  one decides, and takes the cover down where none runs (a browser below the minimum, an ended beta).
- **The header's loading cover is in the member's look**, read from the skin as v2 reads it (for the
  commissioner, the team's skin v2 keeps), so a
  light look doesn't flash dark on a slow connection; the header keeps each look's two colours,
  which a test holds to the looks'.
- **A home screen app** (`ui/web-app.js`): v2 links a manifest, so a phone adds the league as an
  app that opens full screen, v2 and all, with the wordmark for its name (MFL's titles name the page
  too) and icon (`site/v2/app/`,
  drawn by `tools/app-icons.py`). As an iPhone's app starts, before MFL's page can be drawn, it
  shows a launch picture (`site/v2/app/launch-402x874.png`) in place of black: the frame's top bar
  and tab bar on the default look's page, with no week, team badge or panels, so Home fills in over
  it. iOS shows one only at its screen's exact size, from a file; there's one so far, for a 402×874
  screen, made from a screenshot of that phone on iOS 27. It's linked only where its wordmark and
  look are the page's (FUAD, the default look), so another league's pages and a member's on another
  look don't offer it. Not yet known, until it's tried on an iPhone: whether iOS shows a picture the
  page links at all, whether it keeps the one it took when the app was added (so a member who picks
  another look later would still see it), and whether the top bar is at the same height on other iOS
  versions, which give the page a different top inset. MFL serves the pages, so there's no service worker: nothing works
  offline and there's no push. The icon opens the season's home page on the league's host, with the
  whole host in the app, so the manifest is made in the page, as a blob: a file on Pages can't know
  the host or season. Its `id` names neither, so Android takes the next season's as the same app.
  Nothing offers it unasked: Chrome's own install bar is held back, so a page in the browser looks as
  it did. The team sheet (the team badge) has the way to it: Install app opens Chrome's install
  dialog while Chrome offers one (not once the app is installed, nor inside it), and in an iPhone's
  browser, which gives a page no way to start Add to Home Screen nor says whether the app is there,
  Install app shows the steps, in Safari's words (`wireInstall`; a Mac's Safari, which has no touch,
  gets none). Chrome's menu installs too.
  On Android, Chrome makes the app a WebAPK from the blob manifest, which Play installs (Android 16,
  Chrome 133); a phone with no Google account gets a shortcut that still opens full screen. Either
  shares Chrome's login and storage, so it opens the version chosen in Chrome, and logging out and in
  stays in the app.
  An iPhone's app takes Safari's login when added but starts with empty storage, then keeps its own:
  with v1 in the header, it opens v1 until the member joins the beta in the app, which then holds.
  An iPhone's app draws to the screen's
  edges, under a status bar coloured like the page: in the app only, `viewport-fit=cover` gives the
  page the status bar's and home bar's heights, which it clears, with room for the blur iOS 26 fades
  in below the status bar (upright, a fixed gap: iOS reports no top inset there). A heading pinned at
  the window's top (Players, Moves › Add) has a list scrolled under the status bar, which carries the
  blur further down than over the header at rest: upright, its letters start 6pt below where the
  header's do (`--fuad-pinned-text` in `fuad.css`, which each pinned row's offset comes from, less how
  far into the row its letters start), with a band of the page's colour over the strip above it.
  Measured from the maintainer's iPhone screenshots: aligned on the status bar's clock (the same place
  in every one), where letters start and how sharp their tops are against a row's below; the blur
  softened the top 4pt of a heading's letters starting 2pt above the header's, and at 6pt below
  (100–101pt from the screen's top) Players' and Moves › Add's letters are as sharp as the rows'
  from their tops, with the brightest buttons scrolled under the status bar. A new pinned heading
  takes the setting; a change to it is checked the same way. A link to another host (MFL's Dashboard and older seasons are on
  other servers, and the outside sites) opens with a browser bar, as the app's scope is the host.
  The iPhone's app has no Back and no pull to refresh, so in it v2 puts Back beside Menu whenever
  there's somewhere to go back to, and Refresh after Menu (not on a detour's screen, whose step
  a reload would lose), which loads the page again as a browser's reload does. Home, League and Rosters are views
  of one page, so that's Safari's `navigation.canGoBack` (iOS 26.2), which counts a view's entry too,
  but not a dialog's; before 26.2, only a page a link on the host led to (its referrer, and not a
  launch). Android's app keeps its own Back, so neither shows there.
- **Projections are the live scoring page's everywhere** (`ui/projections.js`): Scores', Lineup's,
  Add's and Players' come from MFL's projected stats feed scored by the league's rules, not the
  Fantasy Sharks points MFL's Lineup and Add/Drop pages show (docs/mfl.md), so a player has one
  projection. Scores and Lineup run MFL's simulation, Lineup's starters together in MFL's order as
  Scores does, so the two match; Add's and Players' lists of hundreds score each player's average
  stat line, which is within a point of it (mostly 0.2) and quick on a phone, where the simulation
  takes a second or two. A player MFL's injury report has out, suspended or on IR projects 0 in all
  four, as MFL's Fantasy Sharks figures have him and the feed doesn't, so Scores differs from MFL's
  live scoring page for a team starting one. Before kickoff only: in a game Scores' moves with the
  stats, the others' don't. For a player the feed has none of, and without the feed, a page keeps
  MFL's own figure.

## Devices

Items marked *(to do)* are the plan, not yet built.

- **Supported: back to Safari on iOS 14.5, Chrome and Edge 88, Samsung Internet 15 and Firefox 79,**
  one minimum for both code and looks, set low on purpose and listed in `package.json`'s
  `browserslist`, which the lint reads. Every iPhone still in use updates to iOS 15 or later (the 6s,
  7 and first SE stop at 15.8), and v2's CSS needs 14.5 (flex `gap`) and Chrome 88 (`:where()` and
  `:is()`, whose rules an older one drops whole). Android and desktop browsers update themselves. Widths
  from 320 (the first iPhone SE) to desktop, either way up, in the home screen app too, and with
  larger text.
- **The minimum moves on what members' browsers report, never on a guess.** The header sends the
  commissioner's devices form a row from each browser: the day's first, then one for each page with
  errors, at most 20 a day. A row is the team (`guest` logged out), what ran (`v1`, `v2`, `-fallback`
  when a beta couldn't start, `-old` below the minimum, `none` when no version could, `loading` when
  the page was left first), the user agent, the screen and window widths and whether it's the home
  screen app, the page, and the errors v1's and v2's code logged (`[fuad] couldn't draw Home: …`) or
  threw, each counted, and how long the member waited (Timing, below). It comes from the header so
  that a browser no version runs on is counted too. It's this league's only. The team is as MFL gives it, so the commissioner's rows say 0000, or the
  team their Become views as: the device and errors are theirs either way. The rows are read once a
  season: a minimum nobody is near doesn't earn the slow checks (below), and an error in them is a
  bug no member had to report.
- **How long members wait is measured on their phones** (Timing, in the same row): the view, when
  the cover came down on it (shown), when it had nothing left loading (ready: no placeholder, held
  figure or busy panel showing), when MFL's page arrived (page), so MFL's slowness is told from the
  site's, and, where the browser reports them (Chrome), how far the screen moved between shown and
  ready and the connection, e.g. `home · shown 3.6s · ready 6.0s · page 1.9s · moved 0.02 · 4g`.
  A day's first row waits for its screen to be ready, up to 30 seconds in, so it has them; one sent
  sooner, as the page is left, has what was known. It's how a change meant to make the site faster
  is seen to work on members' phones (docs/commissioner.md: The devices form): a dozen members on
  their own networks tell a second or more, and `speed.py` the rest.
- **Below the minimum, the page still works:** a browser without `WeakRef` (Safari 14.1, Chrome 84 and
  Firefox 79 brought it, each with all of ES2020 and flex `gap`) or without `:where()` (Chrome 88) gets
  v1 (`OLDER` in `site/start.js`, FUAD's only), with no beta offered. The header and `start.js` are
  ES5, so they run in any browser to decide. Once v1 is retired, it gets MFL's own pages with the
  unavailable note.
- **Newer than the minimum only as an extra:** a feature the minimum lacks may make a page better but
  must never be needed to use it. Layout holds without newer CSS, or the rule sits behind `@supports`
  (Rosters' draft board's `subgrid`), and a newer browser API sits behind a check whose absence
  leaves a feature out, not the page. Each such use carries a lint disable comment saying why it
  fails quietly, which the lint requires. A newer selector gets a rule of its own, as a browser that
  can't read one selector in a list drops the whole rule. Syntax can't fail quietly: v2 is one file,
  so one error stops every tab, and syntax is held to the minimum exactly.
- **Checked automatically, on every pull request:**

  | Check | Catches | Blind to |
  |---|---|---|
  | `npm run lint`: ESLint (ES2020, `.at()`, `eslint-plugin-compat`) | JS syntax and built-ins past the minimum; browser globals past it (`structuredClone`, `BroadcastChannel`); the header's and capture page's scripts held to ES5 | Many browser methods (`AbortSignal.timeout`, `dialog.showModal()`): the plugin sees globals better than methods |
  | `npm run lint`: stylelint (caniuse at the minimum, and a hand list) | CSS past the minimum in `site/` and the header's `<style>`: selectors (`:has()`), at-rules (`@container`, `@layer`), units (`dvh`), and the properties and functions the hand list names (`aspect-ratio`, `accent-color`, `color-mix()`) | Newer CSS neither caniuse's data nor the hand list knows; what's only partly supported at the minimum |
  | `tests/guards.test.mjs` | Regex lookbehind (needs 16.4) in `site/` and `mfl/` | Anything else |
  | `header.py` (Chromium, WebKit) | The header loading, falling back and covering as it should; a browser below the minimum (no `WeakRef`, or no `:where()`) getting `OLDER`; the cover up unless the season last ran v1 in that browser; the device rows; the header placed in a member's home page tab too, running once; MFL's page never drawn uncovered while the page waits partway through the header | Old engines: below the minimum is simulated |
  | `pages.py`, `requests.py` | Which screen takes each MFL page, a member's own home page layout included; v2 asking MFL for more; v2 reading from anywhere but MFL and Pages, but GitHub's runs on the commissioner's pages | How it looks; what MFL's own modules do under v2, as their scripts aren't saved |
  | `layout.py`: WebKit at 320, 360, 375, 390, 412 and 440 upright, 780 to 1280, and the app sideways; Chromium and Firefox at 360 and 1280 | Squeezed, offscreen, clipped or overlapping parts, and a control mostly past the edge of a box that scrolls sideways (`cut`), in v2's screens, the message board's pages it restyles and the moves fallen back to MFL's page; a row's text off its middle (`offcentre`); heights left wrong after the phone turns; a control that moves on screen when tapped (`moved`: Lineup's start boxes) | Old engines; whether it looks good; Android's text scaling (iOS's page zoom is a narrower width, which 320 stands for). Drawn in Barlow, served by the harness (`tools/verify/fonts/`), so a Mac and CI measure what members see |
  | `layout.py --minimum` (WebKit at 320, 390 and 1280) | A page that needs an extra: the stylesheet drawn as a browser at the minimum reads it, what it marks as newer taken out as such a browser drops it (`tools/minimum-css.mjs`) | Newer CSS that isn't marked (the lint's to catch); what an old engine draws differently, not just lacks |

  Playwright's engines are current ones, so no automated check draws as an old Safari does: the
  minimum is held by the lint and the quiet-failure rules above, and the slow checks below. These
  checks are kept within 10 minutes; past that, the slowest move to the manual checks, for the
  changes that risk what they cover.
- **Checked by hand,** where a person has to look or no free tool reaches:
  - before a version becomes the header's, and after any header change: the screens in the oldest
    Safari members' reports show, in Xcode's simulator (served by the screen harness *(to do)*), or on
    an iPhone that old
  - a visible change: `screens.py compare` and `layout.py --shots`, since a check sees broken, not
    ugly: run by whoever makes the change, the screenshots before and after shown to the commissioner
  - a change to the app's manifest or launch: installing it on Android, in the Android SDK's emulator
    with a Google Play image and a Google account (`adb` reaches Chrome's DevTools for
    `Page.getInstallabilityErrors`), and on an iPhone
  - `skins.py`, for a change to v2's colours or to what MFL's skins could reach

## Outside change

What changes without a change here: MFL's pages, exports and feeds; a member's own settings (their
skin, Responsive View, Full width, time zone, their own home page layout); the commissioner's setup;
the season's calendar; outside services (nflverse, DynastyProcess, FantasyCalc, GitHub); and the member's browser (forced dark
mode, translation, content blockers, password managers). Items marked *(to do)* are the plan.

- **A reader tells "not recognised" from "none":** it returns what it read, a "none" it has proof of,
  or null (a throw, in the job), never an empty result for a page it found nothing on, which would
  read as "no bids" or "no posts". Its proof is the page MFL drew, which MFL names on every page's
  body (`mflProgram` in `lib/mfl.js`: `options_101` for Power Rank, `login` for its login page), or
  what only its page has (the Add page's `pdb_add` list, the chat feed's `<messages>`, the stats
  feed's `DATE` line); the message board's pages share one name, so a topic also needs a post.
  `tests/readers.test.mjs` holds every reader of MFL's pages and feeds to it, on its own page,
  another page, the login page and an empty one, and fails on an exported reader it doesn't list.
- **Not recognised, v2 steps back and says so:** a screen leaves MFL's page as MFL draws it, a panel
  shows it couldn't load, or Scores, without a stats feed it can read, draws the week from liveScoring
  alone (MFL's points and seconds left, no game clocks, stats or win chances, and a note saying so),
  and logs `[fuad] MFL's … has changed` as an error, which the header's
  devices form counts (Devices), so an MFL change is seen without a member reporting it. A move's
  screen adds the first part of MFL's page it didn't find as it knows it (`no player lists`,
  `picker.js VERSION=2.07`), which tells a page cut short from one MFL changed. A page MFL
  draws in place of the one asked for, for an ordinary reason, is recognised and not logged: Lineup's
  refusal ("You may not set your lineup at this time because …": a roster to fix), another team's IR
  page, MFL's answer to an add made on its own form. MFL's refusal when the commissioner has taken a
  right from the teams ("Franchise Owners Do Not Have Player Add Rights In This League") on Add/Drop,
  IR or Trades draws a line in the screen's place instead: "Adds are closed.", "IR is closed.",
  "Trades are closed." (`ui/closed.js`). Drop can't, as MFL refuses it only once sent (docs/mfl.md:
  A right taken from the teams).
- **A season that can't be used says so first** (`ui/closed.js`): on a season the league has renewed
  from (its league export lists a later one under `history`, `ui/context.js` newerSeason), Lineup
  and Moves › Add, Drop, IR and Trades are a line, "The 2025 season is over. Moves are made on the
  2026 site." (Lineup's "Lineups are set"), linking the newest season's home page; and Lineup is "The
  2026 season is over." once the season's championship week has ended (by the last copy of
  `seasonFacts`, not waited for, `seasonEnded`; where MFL refuses the lineup, by the day's read, as
  a browser's first page has no copy yet),
  while Moves stay open for the offseason's drops and trades. It's asked before MFL's page or the
  screen's reads (on the home page in `drawHere`), so a finished season's site doesn't read a dozen
  exports for nothing or draw MFL's refusals. The league export is the one the line under the
  wordmark reads as the page loads, kept a day, and one that can't be read counts as open. The
  commissioner's view stays MFL's.
- **Moves that can't check fall back to MFL's page:** when Add, Drop, IR or Trades can't load what
  its checks need, for any reason (MFL unreachable, MFL asking us to wait, an export changed), the
  member gets MFL's own page, so a move is never held up by v2, with a line above it: "Error loading
  cap and roster data. Rule checks are disabled; please ensure this transaction follows league
  rules." and Reload Page, which tries v2's again (`mflFallback` in `ui/moves.js`). MFL's page is
  fitted to the window below 72em, so every control shows without scrolling sideways: Add's and
  Drop's side-by-side layout stacked, a list scrolling in its own box with Add's filters moved below
  it, Trades' offers and Add's claims as wrapping rows; `layout.py` draws all four fallen back, in the
  league's skin, whose responsive stylesheet MFL's page relies on. It's logged as
  an error with its cause (`[fuad] Drop couldn't load, so MFL's page was shown: … HTTP 429`), which
  the devices form counts: a fallback that happens is a design issue to fix, not a member's to work
  around. A move made there that breaks the league's rules is the daily job's to flag, its
  penalties and contract years held.
- **Views v2 rebuilds offer MFL's page when they fail:** Scores, Standings, Power, Teams, a team and
  Draft replace MFL's page (MFL's links to it, but the site menu's, open v2's, `ui/frame.js`), so one that can't load
  would leave no way to it. Its "Couldn't load standings." has Basic view beside Retry, a link to
  the MFL page it replaces (`basicHref` in `ui/nav.js`) that the link rewriting leaves be, and is
  logged as an error. A panel showing a copy kept from before only warns.
- **A first load cut off is tried once more:** a panel with nothing shown yet, a Scores week and
  Lineup's backups try again 3 seconds on when a read was cut off before MFL answered (`retryCutOff`
  in `ui/panel.js`: an iPhone's "Load failed", a signal dropping), with a warning; only a second
  failure says it couldn't load, and is logged as an error. A failure MFL answered is shown at once.
- **A check My alerts can't make is logged, not shown:** trade offers, bids, the lineup, the draft
  or contract lengths MFL can't give leave that check's alerts out, as the member sees the same on
  its screen, and log `[fuad] My alerts couldn't check trade offers` as an error, so the header's
  devices form shows how often. So does the daily job's last run when GitHub can't give it, or gives
  something that isn't its list of runs (`readLastRun`), which is asked for again an hour on.
- **The season's facts are kept only whole:** the line under the wordmark, Moves' phase and Lineup's
  draft check go by week 1's kickoff, the season's end, the draft results and the calendar
  (`seasonFacts` in `ui/context.js`), read again each day per viewer. Lineup's draft check doesn't
  wait for the day's read once a copy of any age says the draft is done or week 1 has kicked off
  (`settledPastDraft`), neither of which becomes untrue within a season. A part MFL fails to give (an error, a
  refusal) is left out so the line still draws, logged as an error (`[fuad] the season's facts
  couldn't read the season's end: …`), and the result isn't kept, so the next page asks again for what
  failed, and for the draft results before week 1. Without week 1's kickoff, MFL's page says whether
  the season has begun. What MFL hasn't published yet (the schedule before it's out) counts as none
  and is kept. So is an export MFL has changed, which fails every time until the code follows and is
  logged once a page. A guest's calendar, which MFL always refuses, isn't asked for.
- **Not recognised, the job flags and writes nothing from it:** a chore stops with a flag, and the
  others go on.
- **The job tries what v2 reads each morning** (`jobs/mfl-check.mjs`), after its chores: each export
  v2 reads that the chores don't, through `lib/shapes.js`, and each of MFL's pages and feeds v2 reads,
  through v2's own reader, as the commissioner's login sees them, which is a member's view of the team
  it owns (the commissioner's own pages need MFL's switch, which the check doesn't make). One MFL has
  changed, or no longer has (HTTP 404), fails the run, naming the page, or the item and field,
  usually before a member opens it. One MFL didn't give this time (a refusal, an error, its home
  page) is a warning, as most clear by the next morning; missed by the last real run too, it fails
  the run, as a lasting refusal (a feed answering 403) is a change v2 would meet. It only reads, and nothing of a page goes in the run's
  log, which is public. Out of season it leaves out what's of a week (live scoring, projections, the
  stats feed); Lineup, Add/Drop, IR and Trades pass as v2 takes them, MFL's refusals included (the
  season over, a right taken from the teams). Pages are
  parsed with jsdom, not a browser, and MFL's scripts aren't run: Add/Drop's fields are found by their
  place in the page (`ui/add-form.js`), as v2's home page finds them, MFL's form being inside a table,
  which a parsed page doesn't give them to. MFL's picker script, which Add copies, is checked against
  the saved copy (`tools/verify/screens/picker.js`): its pick and its bid rule.
  `tests/readers.test.mjs` fails on a reader of MFL's pages that neither the check nor a chore tries
  on MFL's page. Not seen: how a page draws, what MFL's other scripts give, the message board's pages
  (restyled, with no reader), and what only a member's own settings change.
- **The job keeps MFL's pages as it finds them,** for `tests/fixtures/pages/`: a page the check flags
  as v2 can't read is saved on the run, so its fix starts from MFL's new page, and a dry run with
  "Save pages" saves every page the check reads, so the saved samples can follow the season (its
  draft, playoffs and offseason). They're cleaned as the capture bookmark cleans them
  (`site/capture/capture-model.js`), with the owners' names from the league export (none saved
  without them), into `<league>/member/` with the bookmark's manifest. A run's files are public, as
  the repo is, so a page with what only members see or the commissioner's own team (pending bids and
  offers, its settings, the chat) is saved only from a league other than the real one: a dry run of
  the test league, where the commissioner owns a team too. A flagged one of the real league's says
  so in the log.
- **Exports the job, and v2's checks and forms, read** are checked as they come (`fetchExport`: a section missing fails), and
  then item by item (`lib/shapes.js`): an item without a field a chore relies on, or with a number
  that won't read, fails the export, and the chore that read it flags, naming the item ("franchise
  0002 player 14800 has no contractYear"); a check that only skips without its export (the injury
  reports, the calendar) flags too. An empty list passes, as MFL leaves one out; a field only some
  items have is needed only of those (the team of a lock or a waiver run), and one that may be blank
  (a charge's description) only has to be there. Its rules are fields every saved export
  (`tests/fixtures`, and the clone's in `tools/verify/screens`) has where it's needed;
  `tests/export-shapes.test.mjs` takes each out in turn, and fails on an export the job reads that
  has no rules. In v2, the checks and forms that rely on an
  export (Moves' checks, Home's alerts and forms, Lineup's backups, IR's eligibility, Trades'
  withdrawals and locks) pass `check: strict` (`ui/checked.js`): a changed export fails as one that couldn't load,
  and is logged once a page; one they do without when MFL can't give it (the calendar, the injury reports) they don't do
  without when MFL has changed it. The log names the first item and field, as a display panel's does. `tests/checked.test.mjs` fails on a read in v2's screens without
  the check, the display panels' aside.
- **A display panel shows what it can of a changed export:** League's, Rosters', All moves' and Home's display panels' reads, Scores' included, pass `check: lenient`
  (`ui/checked.js`). An item missing a field has it set to null (`markMissing` in `lib/shapes.js`),
  which reads as not known (`numberOf`: NaN) and shows as "—"; so does anything worked out from it,
  never a total of the rest: a week's score that won't read leaves every team's all-play and weekly
  winnings unknown, and the prizes with them, and seeds that go by a record not known aren't drawn
  (the playoff picture's "Couldn't load", with Basic view). In Scores, a side with a player MFL
  didn't say starts or sits, or whose points won't read, has its score as "—" and the card no leader
  or win chance; a game with no kickoff goes by the stats feed, or shows "—" for its time; a past
  result whose score won't read shows "W" alone. Rosters' and the player popup's reads are lenient
  too, but not the contracts and cap: those come from the page's league load (`lib/league.js`, as
  the job and Moves' checks build them), held to `lib/shapes.js`, so a change fails the panel with
  Basic view rather than show a cap figure that leaves one out (the popup's "Cut now" goes without
  its cap used). A player's points or projection that won't read is "—", sorted last; without the
  points export every player's are "—", not 0; without the future draft picks, or with one
  that doesn't say its year, round or first owner, every team's picks are "—" and the draft order
  says its traded picks aren't known; a playoff game without points isn't a result. All moves lists
  a move whose kind or players MFL left out as "—", and one whose time it left out last, under "—";
  All bids' voided bids go by a win's transaction not being there, so they read the transactions
  strictly and, on a change, show the run as MFL has it. All moves' Basic view stands v2's view
  aside for MFL's list on the same page. Home's message board reads the board's own page, guests'
  and members' alike (`ui/home-feeds.js` pageTopics), for the topics and, for a member, which they
  haven't read: MFL's export doesn't say, and the page's icon does ("Old/Unread"), drawn as the
  board's page draws it, a dot. One read serves the panel and My alerts' contracts link. Coming up's dates are worked out across the calendar's events
  (free agency closes with the last waiver run), so a calendar or league settings MFL has changed
  leave them all not known: the season's own dates show, then "Other league dates —". My alerts,
  whose checks read the same exports, fail on the change as checks do. An export with no item whole, or an item
  without the field that says which it is (an id, a team, or a rule's own `keys`: a draft pick's
  round, number and player), fails as "Couldn't load", even where the
  panel goes without the export when MFL can't give it (Winners' accounting, whose absence reads as
  no pot yet). Accounting shows an entry without a time MFL gives as a number with no date, and one
  without an amount as "—", its team's total "—" too. Either is logged
  once a page, naming the first item and field. A panel's saved copy keeps NaN as not known
  (`ui/store.js`), where JSON would make it null, which reads as none.
- **A member's own home page** is a viewer of its own in `pages.py` (`member-custom`: every module MFL
  offers, the header in a tab too).
- **Checked automatically:**

  | Check | When | Catches | Blind to |
  |---|---|---|---|
  | `tests/readers.test.mjs` | every pull request | A reader that takes another page, the login page or an empty one for "none"; a reader no check or chore tries on MFL's page | MFL's live page |
  | `tools/verify/picker.py` (Chromium, WebKit) | every pull request | v2 filling Add's form otherwise than MFL's picker script does, on every saved Add/Drop page: any field, and which moves are bids | Pages not saved; MFL's live script (the daily job's) |
  | Add's read of MFL's page (`readAddPage`, `ui/add-form.js`) | each time Add opens | MFL's picker at another version, or set up otherwise on the page: Add gives way to MFL's page, which runs MFL's own | A change to the script that keeps its version (the daily job's) |
  | `tests/export-shapes.test.mjs` | every pull request | A rule that doesn't fail without its field; an export the job reads with no rules | MFL's live exports |
  | `tests/checked.test.mjs` | every pull request | A read in v2's screens without `check: strict` or `lenient` | Whether the chosen one is right |
  | `tests/team-icons.test.mjs` (page and export icons) | every pull request | A page's `franchiseDatabase` giving a team's icon at another address than the league export does, on each saved stage, which would have v2's lists ask for stills the job didn't name so | Pages not saved |
  | `tests/stage-pages.test.mjs` | every pull request | A reader that no longer reads a season stage's saved page | Stages not saved |
  | `pages.py` | pull requests that touch the site, header or harness | Which screen takes each saved page, each season stage's and a member's own home page layout included | Pages not saved; what changed since they were saved |
  | The daily job's check (`jobs/mfl-check.mjs`) | every morning | An export, page or feed v2 reads that MFL changed or removed, as the commissioner's team sees it; MFL's picker script's pick or bid rule changed from the saved copy Add follows | How a page draws; MFL's other scripts; the message board's pages but its topic list; what only a member's own settings change; the commissioner's own pages |
  | `lib/rounds.js` (`roundPlaces`), in a league with `playoffs.rounds` | each time League › Winners or Rosters › Draft loads in the playoffs | The commissioner's playoff-week matchups not fitting the rounds: a round's weeks not MFL's, a week with none, a team back after going out, a head-to-head round's winners not going on, or a ranked round's top scores, or its `advance`, not going on; all but the last two show a note in place of the places | Matchups that fit the rounds but aren't what the league decided; on League › Scores, a ranked round's card is left out when a round's team has no matchup that week, with nothing said |
  | The NFL data hub's contracts (`jobs/nfl-contracts.mjs`) | every morning | nflverse's contracts file without a column the job reads, DynastyProcess's ids without MFL's or the NFL's, or the two matching under 300 players: the run fails, emailing the hub's owner, and the hub keeps the last file | A contract OverTheCap has wrong or late; a player the id list gives the wrong MFL id |
  | The NFL data hub's usage stats (`jobs/nfl-usage.mjs`) | every morning | A file of nflverse's or ffverse's without a column the job reads, DynastyProcess's ids without MFL's, the NFL's, PFR's or the position, or under 300 players matched: the run fails, emailing the hub's owner, and the hub keeps the last file | A play nflverse has charted wrong; a column whose meaning changes with its name kept (PFR's drop rate is a fraction, its pressure rate a percentage); a player the id list gives the wrong MFL id |
  | The NFL data hub's values (`jobs/nfl-values.mjs`) | every morning | FantasyCalc's answers without a field the job reads, or under 300 players with MFL's id (its redraft answer: 50): the run fails, emailing the hub's owner, and the hub keeps the last file, or for the redraft answer publishes the dynasty answer with the last file's redraft trends; DynastyProcess's ids without MFL's id or the birthdate, or giving under half of FantasyCalc's players one: the run fails and publishes the values with the last file's birthdates | A value FantasyCalc has wrong; a player it gives the wrong MFL id; a birthdate DynastyProcess has wrong; a change to its terms |
  | The devices form's rows (Devices) | each page with errors | A fallback, a "Couldn't load" or an "MFL's … has changed" a member met | What no member opened |

- **Checked by hand,** each when it's due:
  - at each season stage: new saved pages and the test league's exports, taken as
    docs/commissioner.md says ("New saved pages for the tests"). Each stage's folder is kept:
    `tests/stage-pages.test.mjs` reads every page in each with the reader the daily check tries on it, `pages.py` checks which screen takes each, and `tests/stage-exports.test.mjs`
    reads every export with the rules the job read it by (`lib/shapes.js`), so a change that stops
    reading an earlier stage's MFL page, or a rule that turns down an export MFL gave then, fails. The other saved pages stay as they are, for the tests of what
    a screen draws
  - at the next season stage's saved pages: MFL's accounting report (`accounting_report`), which
    Accounting draws over and which no saved page has yet, taken with the capture bookmark for each
    viewer and added to `pages.py`'s EXPECTED; until then, by hand on the live site, that the page
    still has its `.pagebody` and `franchiseDatabase` (without it, "Couldn't load", logged) and Accounting takes it
  - once a season, in week 2, for a league with MFL's own weekly high score credit on: the daily
    job's log records no "Most Points Week 1", as it counts MFL's "Credit for week 1 high score of …"
    as paid; MFL renaming that entry would have the job pay the week again
  - once a season, once the regular season's last week is final and again in the playoffs' first
    week: Standings' Playoffs panel against MFL's Playoff Brackets page (`options?O=79`), as MFL fills
    in a bracket's teams only as the playoffs go, which the saved brackets (2025's finished, 2026's
    before week 15) don't show, and the panel shows from `completedWeek` reaching the last regular
    week while `liveScoringWeek` stays on it; League › Scores then reaches the first round's week,
    its games from MFL's liveScoring for it
  - once a season, after the league renews and before MFL publishes the NFL schedule: the
    `liveScoringWeek` and `completedWeek` MFL's page gives, on a page saved then (that stage's
    saved pages). Without week 1's kickoff, `seasonStarted` (`ui/context.js`) goes by them, and it
    isn't known whether they still show last season's week then: `tools/verify/phases.py` takes them
    as 1 and 0, the context line's tests as 17
  - once a season, after the commissioner's first tanking post: Rosters › Draft takes the loss off,
    as it relies on MFL marking a post made as Commissioner franchise 0000 and on a lost week's
    `result` being "L" in the weekly results; either changed, the row says nothing
  - once a season, midweek in the regular season: League › Scores' next week shows each team's
    lineup and projections, as MFL's liveScoring lists starters for the week after
    `liveScoringWeek` (docs/mfl.md). Without them it shows only the pairings, logging nothing
  - once a season, after the league renews: the finished season's Lineup and Moves show the line
    sending members on to the new season (`ui/closed.js`), and its Rosters and player popup show its
    copy of the values rather than today's, as its league export
    lists the new season under `history` (`ui/context.js` laterSeason; FUAD's saved 2025 export
    does). The popup's copy of that export is kept a day, so it can take a day after renewal. The
    daily job's values copy stops then too, and goes by the same `history` (its `year` checked in
    `lib/shapes.js`; a `history` left out altogether reads as not renewed, so it's this check's): the
    league's `league-data` holds no new commit of the finished season's copy after renewal
  - once a season, in February: the NFL data run's log still gives about 200 players a redraft trend,
    as FantasyCalc's redraft answer under 50 fails the run each morning (the dynasty values still
    publishing); its size out of season isn't known
  - once a season, after the league renews and before the NFL draft: whether the new season's
    `players` export still marks last year's class as rookies (docs/mfl.md: Rookies), which
    Rosters › Players' Rookies chip would then list as the class; say so in docs/mfl.md
  - once a season, after the NFL draft and before the league's own: Rosters › Players shows the
    Rookies chip, and with it the new class, as it relies on MFL's rookie mark (docs/mfl.md: Rookies).
    With no mark the chip isn't drawn, with nothing said; marking last year's class, it lists them
    instead
  - once a season, after the championship week: Lineup shows "The 2026 season is over.", as it goes
    by the season's end in `seasonFacts`; and once the commissioner takes the teams' add or IR right
    away, Add or IR shows its line, as it relies on MFL's refusal (docs/mfl.md: A right taken from the
    teams)
  - once a season, after the championship week's scores are final: League shows the season as over
    (no "If the season ended today" on Winners), as it goes by MFL's `completedWeek` reaching the
    championship week (`ui/league.js` seasonOver)
  - once a season: the devices form's rows read for errors, fallbacks and the oldest browsers
  - when a member reports a team name with stray characters: what MFL's `league` export sends. v2
    puts back only doubled text with a C1 control character (`undoDoubleEncoding`, docs/mfl.md), so a
    doubled `é` or `ñ`, or Windows-1252's `â€™`, still shows as sent; MFL's occasional bad load can't be
    caught ahead
  - before a version becomes the header's, and after any header change: the oldest Safari (Devices)
  - once a season, and after a change to v2's colours: `skins.py --refresh`, so a skin MFL changed
    shows in git diff

## The daily job

- **Dry run first:** each chore that writes to MFL only logs until its repository variable is
  `apply`, so the commissioner can check its decisions first.
- **A test run is a dry run of the same job,** started by hand: `DRY_RUN` overrides the variables
  above, so nothing reaches MFL, `league-data` or the site. It can name another league, host, settings,
  version, season or time, and only a dry run can: unticked, a manual run given any of them stops
  before it starts, naming them, rather than run the real league with them ignored. It fails and
  emails like the real job, and shows what it found on the run's summary page, what's for the
  commissioner included; it leaves the commissioner's issue alone. MFL's
  writes aren't exercised. A league the login isn't in gets no session, so it reads public data and the
  summary lists what that leaves unchecked. Only the real league's run sees `league-data`'s snapshots
  and icons, as they're all that branch holds.
- **Apply what's deterministic, flag what's risky, log everything.** What a run raises is one of
  three kinds (`jobs/run-log.mjs`), so a red run always means something broke:
  - **Broken** (`needsAttention`): a chore's error, a login refused, MFL changing what v2 reads (or
    not giving it two runs running), a page the job reads not as it expects, a setup mistake. It
    fails the run, and GitHub emails the commissioner.
  - **For the commissioner** (`forCommissioner`): a rule a team is breaking, the same rules League
    Alerts shows, or what the job leaves to the commissioner in MFL. The run stays green, and the
    league repository's "Needs the commissioner, <season>" issue (`jobs/commissioner-issue.mjs`,
    which the league's `daily.yml` grants `issues: write` for) tells the commissioner instead. Its
    list is the current state: each run sets it to what it found, "Nothing needs you right now" when
    that's nothing. Its comments are the season's log: a run comments with what wasn't on the list,
    so GitHub emails when something is new and not each morning an item stands; what's settled leaves
    the list without a comment. One issue a season: it opens, assigned to the repository's owner,
    with the season's first item, stays open all season, and is closed by the next season's first
    run. An item is known by its key, not its
    words, where they change from run to run: a team over the cap or the roster limit, a week's
    lineup, a team's missing lengths, a drop it can't price. Something raised once (a week settled) is emailed then and is off
    the list the next run, as its comment holds it. The list keeps its keys as hashes, so nothing a
    member wrote is read back; an item's words are cut at 1,000 characters, and a list past GitHub's
    limit on an issue's length ends with how many more the run's page has. A run that broke leaves
    the issue as it was, as what it found may be short of what stands, and its failure emails anyway.
  - **A warning** (`warning`): on the run's page, no email; today only an MFL page not given once.
    The reads not given are kept in `league-data`'s `mfl-check-missed.json`, so the next real run
    flags one missed again. Each real run rewrites it, with none when the check didn't run in full
    or at all (no login, a failure), so it's always the run before's; a dry run neither reads nor writes it.
- **Injured reserve is emptied after the season** (`jobs/ir-activations.mjs`; what it does:
  docs/commissioner.md, The daily job), from the end the roster checks go by (`seasonOver`), so the
  commissioner can take the teams' Injured Reserve right away for the offseason. It runs each day
  rather than once, so a player put on IR before the right is off goes back too. A team past 30 is
  only noted, not flagged, as the limit is off until the next cut-down date (2.5) and IR salaries
  already count against the cap. It goes a team at a time, so one team's refusal leaves the others.
  Its per-run cap is a quarter of the league's rostered players on IR: past that the rosters export
  was misread, so it moves no one and fails the run. The cap doesn't catch a wrong end of season,
  whose players on IR are within it.
- **Nothing is reversed automatically.** A team over the cap or 30 players has its drop penalties
  and contract years held, so the commissioner can reverse the move cleanly.
- **Franchise salaries are snapshotted at the trade deadline,** because MFL reports today's salary
  for every past week.
- **Team icons are stills the job makes** (`jobs/team-icons.mjs`), published with the site: MFL
  serves the picture an owner uploaded, often hundreds of KB and sometimes animated, for a spot about
  30px wide, so a list of ten would cost a phone over a megabyte and keep moving. Each is its first
  frame, cropped square, a few KB. A re-upload keeps its address, so the job asks each day with the
  picture's validators and remakes it only on a change; one it can't read leaves the team's stills as
  they were, as a picture is its owner's to fix. Nothing of the job's goes with those
  requests, since a picture can be anywhere on the web. A still is named for its team and its
  upload's address (`site/icon-still.js`, outside the versions, as the job and each version's lists
  must agree on it). Every still is kept, as a past season's page names the icon a team had then. A
  picture the job can't make a still of is a warning, as it may pass; failing a second run in a row
  (`failed` in `icon-sources.json`), it's on the commissioner's issue for as long as it lasts. Lists
  show the upload meanwhile, or the earlier still of a re-upload at the same address.
- **Contract lengths:**
  - before the season (bylaws 4.4, 12.4–12.6), every player at 0 years with a salary owes one by the
    cut-down date, whatever brought him; an unsettled RFA's $0.01 marks him out. Members send them
    with Home's form, which posts them to the newest contract topic as `Name, First TEAM POS: N
    years` lines under a fixed heading, read the same with or without MFL's line breaks
    (`lib/lengths.js`). It needs every one at once and the roster within the limit, since every player
    kept needs a length; once posted it gives way to "sent" until the job sets them. There are no
    adds before the cut-down date (the first blind bid run is after it), so a player added after it
    owes his within the hour, as in season. A length sent before a trade holds after it. From week
    1's kickoff a draft player still without one gets 1 year.
  - blind bids: read from the bid comment on MFL's Previously Processed Waivers page, the only
    place comments appear (the commissioner judged reading their own league's page within the
    spirit of MFL's terms)
  - free agent and waiver adds: from the team's posts in any thread, since the contract thread's
    name changes yearly
  - the latest post within the hour decides, so owners can correct a length; a later unreadable
    post flags rather than keep the earlier length
  - a post or comment that offers a player more than one length ("3 or 4 years", "3 years, no
    wait 4") flags; a correction belongs in its own post
  - a last name is ambiguous only with another add waiting for years, not a player under contract
  - nothing stated in time: 1 year, applied on sight; the commissioner adjusts by hand for leniency
  - anything unclear is flagged, never defaulted
- **Payouts** (`lib/payouts.js`, shared with League › Winners) are recorded once a week's scores
  are final, taken to be when the next week kicks off, after the NFL's stat corrections usually
  are, and its backup starters have gone in. The job reads the accounting first and matches by description, so an entry the commissioner
  made by hand, or a run that failed partway, is never doubled; a later correction is left to the
  commissioner.
- **Backup starters** (bylaw 16.5; `lib/backups.js`, `jobs/backup-starters.mjs`) are read from each
  team's lineup messages (the Optional Message MFL keeps with every lineup, on Lineup Details) and
  from the "Conditional starters" thread, once a week's games are over and nflverse's weekly rosters
  have every team that played (a team still missing four days after flags); a week without either
  doesn't wait for nflverse. The job takes, for each starter, the team's latest request before the
  pair's deadline, five minutes before the earlier kickoff of the two, and the lineup MFL had then,
  from Lineup Details. A starter who was inactive (nflverse's `INA`) and scored 0 gives way to his
  backup; a locked starter the team benched afterwards is put back (16.5.5). It fills the
  commissioner's Submit Lineup form for the past week, as MFL's lineup import refuses one,
  recalculates the week's standings, checks the saved result, and writes what it changed in the
  chore log; it posts nothing. A name it can't match, a swap that wouldn't fit MFL's position ranges,
  or a backup claimed twice flags, never guessed, as is a late request in a post naming no week (it
  may have meant the next); a name of a player no longer on the team is logged, as a lineup message
  carried forward can name one.
  - While the week goes on, each run after its first game puts in the backups that are already certain
    (`earlyChange`), so MFL scores them as it does any lineup and nothing is recalculated. A pair is
    looked at once both its games are over and nflverse has both teams' lists; its swap is made only if
    the week's end would make it however the team's other locked pairs turn out (a backup claimed
    twice, the last place at a position). Anything else waits for the week's end, which checks every
    lineup afresh: a locked player to put back, a flag, or why a pair did nothing. The rest of the
    lineup stays the member's: the job submits theirs with the one change and their last message, and
    leaves it for the next run if MFL's form shows another lineup than the one it read. A lineup saved
    later that undoes the swap is swapped again by the next run.
  - A lineup message counts only when it reads as backups ("If … is out, start …", "No backups"), so
    one an app leaves empty or writes for itself changes nothing. It's the lineup's week's, unless it
    names another week, when it's one carried forward and changes nothing either; one the same as
    the lineup's before it is that one carried forward, as MFL's own page refills the box.
  - A post's week is from when it was posted, its deadline from its last edit.
  - A week is settled once, in `league-data` (`backup-starters.json`): one the chore only logged is
    the commissioner's to settle by hand, as are the weeks before its first run of a season. A week
    that fails is flagged and left for the next run, the others going on. A team that submitted
    nothing all week keeps the lineup MFL scored. Whether a week was recalculated is judged from
    MFL's saved results, so a run that fails between the lineup and the recalculation is finished
    by the next.
- **League Alerts (in v2, the owner's My alerts) confirms a free agent add's length** with the job's
  own reader while the hour is open, so owners see what will be set.
- **The commissioner is told when the job hasn't run:** GitHub emails a run that fails (or the
  commissioner's issue, opened or commented), not one that
  never starts (the schedule turned off, an Actions outage). My alerts, as 0000 or as the
  commissioner's own team (whose pages have MFL's Become Commissioner link, `isTeamOfCommish` in
  `ui/looks.js`), shows "The daily chores haven't run on schedule since …", linking to the workflow,
  once the last scheduled run that ran its jobs (not cancelled, skipped or failed to start) started
  more than 36 hours ago (a failed one ran, and GitHub emails it; one started by hand doesn't mend the
  schedule). The page asks GitHub's API for the last 10 (`runsUrl` in `ui/home-model.js`, the
  repository read from the Pages address) after My alerts first draws and when Home is shown again,
  at most once in 6 hours (once an hour while the alert shows, so it clears soon after a run), or an
  hour after a read that failed.
  The answer is kept in the browser and used for 6 hours, added to My alerts as it's drawn, so it
  isn't in My alerts' saved copy; a fresh one that changes the alert draws My alerts again from what
  it shows, with nothing more asked of MFL. GitHub answers a browser without a login 60 times an hour. No other member's
  page asks. A file the job published on Pages would have every member download v2 again each day,
  as each deploy gives every file a new ETag, whatever its content (the times the build gives its
  files aren't kept).

## NFL data

- **NFL data is published once, for every league, by the NFL data hub**: data the site reads that
  no league owns. It's served from its own repository's GitHub Pages
  (`bborchardt/fuad-nfl-data`, `https://bborchardt.github.io/fuad-nfl-data/`), so publishing it never
  redeploys this site, which would have every member download v2 again (GitHub's API, above). A
  fork reads the same hub.
- **The hub holds data; the code that makes it is here** (`jobs/nfl-data.mjs`, a source a file
  `jobs/nfl-<source>.mjs`, `.github/workflows/nfl-data.yml`): the hub's own workflow holds only its
  schedule (every morning at 11:10 UTC, after nflverse's play-by-play update at about 10:00) and calls this repository's, which
  runs master's code and publishes to the hub's Pages with the hub's own permissions. So a change to
  a file's format and the site's reader of it go in one pull request.
- **Each file is versioned** (`contracts/v1.json`): a change its readers can't take writes the next
  version beside it, and a source stops writing the old once nothing reads it. After merging such a
  change, run the hub's workflow by hand, as the site deploys at once and the hub not until morning.
- **A run republishes the whole hub**, as a deploy replaces it: it reads the hub's `index.json` and
  files, has each source make its files, and publishes only when one changed (the values each
  morning, as each holds when it was asked for). A source that fails
  keeps its files as the hub has them, the others still publish, and the run fails, emailing the
  hub's owner; a hub that can't be read publishes nothing, rather than lose what's on it. A file no
  source writes any more is dropped. `index.json` lists each file with its source and when it last
  changed (for the values, when they were last asked for).
- **NFL contracts are OverTheCap's** (`jobs/nfl-contracts.mjs`, `ui/nfl-contracts.js`): nflverse
  republishes them each day, as Parquet, which the source reads with hyparquet; DynastyProcess's id
  list matches them to MFL's players, as it does for backup starters. It keeps each fantasy
  position's active contract, with its cap hits from last year on (a league's season may still be
  last year's until it renews; the popup shows its season's on), a player a line. The player popup
  asks for the file when it first opens on a page, beside MFL's player page, so it's usually in when
  the player draws; then as Pages' cache says (10 minutes). A file that isn't there is none for the
  page; one that can't be had leaves the section out; a player not as the source writes him is left
  out, and a file with none whole is logged.
- **Dynasty and redraft values are FantasyCalc's** (`jobs/nfl-values.mjs`), from its values endpoint, the one its
  terms let a site call: free under 1,000 monthly users, with "FantasyCalc" linked to fantasycalc.com
  beside the values, or anything made from them, wherever they show, and each answer asked for at
  most once in 3 hours and shared by every user, as the hub's daily file is: a file holds when it was
  asked for, so it's published with each answer, and a run within 3 hours of one keeps it, as does a
  dry run, which doesn't ask. Its terms rule out
  anything that stands in for its trade calculator. FantasyCalc gives MFL's id itself. A file is a
  league format (`values/v1/sf-half-tep.json`: superflex, half PPR, TE premium), as only the QBs and
  the TE premium move its values much (team count and PPR about 1%, December 2026), so leagues
  share one until one needs another. Each player's dynasty value, 30-day trend and tier, and redraft
  value, from the dynasty answer, null where it gives none (a trend's 0 would read as no change); each
  player's birthdate, from DynastyProcess's id list (null where it has none), as FantasyCalc gives
  no ages: a birthdate stays true, so a season's copy gives each player's age when it was kept; and
  each draft pick's value by FantasyCalc's name for it ("2027 1st (Early)"). The redraft value's 30-day trend is the trend of FantasyCalc's redraft answer, a second
  call with the same settings: that answer's own values come within about 1% of the dynasty answer's
  redraft value for most players (over 11% for 1 in 10, December 2026), and it covers only about 200
  players, so it's read for the trend alone and the rest have none. It's asked for only once the
  dynasty answer reads; if it then fails, the dynasty answer is published with the last file's redraft
  trends, as it was asked for, and the file's `redraftAsked` still says when they were.
- **v2 shows the values as FantasyCalc gives them** (`ui/nfl-values.js`), not turned into dollars,
  in the format a league's `tradeValues` setting names (docs/settings.md), on Rosters › Players,
  Moves › Add and Trades and in the player popup, credited and linked beside them, with the day they
  were asked for (Players', Add's and Trades' credits name the format too). The league's newest season
  shows today's; a season whose league export lists a later one under `history` shows its copy (below)
  on Rosters and in the popup, as it stood when the league turned over, and none on Add and Trades,
  where nothing is decided any more. Players
  adds Redraft and Dynasty after Years, under one Value heading, each sortable; a phone shows two
  number columns, and its Show row picks points, values or the contract (salary and years), or Stats
  (below), kept as the filters are. Add puts them after Pts in its free agents' list as Players does;
  a phone's Show swaps the projection for them, sorted by dynasty, and like the rest of Add's list
  starts afresh each visit, as Add writes. Add also has % Added after Pos: MFL's most added across
  its leagues (`topAdds`, docs/mfl.md), each sortable, a dash for a player it doesn't list, those
  after when sorted by it; on a phone, Proj's side of Show pairs it with the projection. It's asked
  as Add opens and kept 3 hours, and the list doesn't wait for it. Players, Add and a Trades proposal
  ask for the values' file (Players for the usage stats too, both lists for the watch list) beside
  MFL's reads (Trades' list once it has an offer made to the member), and
  draw once they're in, waiting at most a second past MFL's answer (`ui/panel.js` atMost), so the
  columns and chips they add are there from the first drawing rather than moving the list when they
  arrive; one later than that is drawn in when it comes. Trades shows each player's two and each pick's one, with no
  totals. A proposal's sides add Redraft and Dynasty after Salary from 1024px; narrower, each side
  shows two headed columns, Years and Salary or with Show the two values (starting afresh, as Trades
  writes), since a line of both under each name was busy. An offer to the member and the phone's
  review, with no columns to head, give a quiet line under each player's contract ("Redraft 2,214 ·
  Dynasty 4,927"; a pick's "Dynasty 2,931"), so both sides of a trade see them. A pick's is FantasyCalc's for its round, this year's draft's by its third, as its
  slot is known, a later one's without, which would need the Draft tab's order. The popup shows
  the two with their 30-day trends; a redraft trend kept over two days (the redraft answer failing)
  isn't shown. Each loads the file once a page, beside what they draw from MFL, and draw again once it's
  in; one that can't be had leaves the values out, logged. The browser keeps the file (store.js) until
  a day and two hours after it was asked for, the hub's next morning run, as the values change once a
  day and a few hours late is no matter; one kept an hour is used even past that, so a late run isn't
  asked after on every page.
- **A season keeps the values it ended with** (`jobs/values-copy.mjs`): each league's daily job copies
  the hub's file in its format to `league-data` (`data/values-2026-sf-half-tep-v1.json`) on each run
  that finds it changed, and publishes it with the snapshots. Once the league renews (its export lists
  the next season, as v2 goes by, even in December, while the run's season is still the year's), the
  copy is left alone, so the last is the season's values when it turned over, whenever its league does
  that (FUAD's in March, at the NFL's new year; others at their own), with nothing to set. A
  season's values move until then, for the drops before penalties clear and offseason trades. v2
  reads a past season's copy once and keeps it a year (one had within two days of its values, the
  job's last perhaps not yet published, is asked for again hourly until a later one is, and a final
  one monthly, for a copy mended by hand), without its trends (Teams values its picks
  by round, without asking MFL for that season's standings), which are the 30 days
  before the turnover; its credit's date says when it's from. A season from before the job kept them,
  or a league without the job's data, shows none, its 404 kept a day so it isn't asked on every page.
- **A team's value by season is in cap dollars** (`ui/team-values-model.js`), beside its cap used:
  Rosters › Teams gives each team a Cap row and a Value row under the five seasons shown, and a team's page each
  season box both, with each player's two values at the roster's end and each pick's value (a phone
  picks the salaries or the values with Show, until 1024px, as the columns don't fit an iPad upright).
  This season counts the players' redraft values, later seasons the dynasty values of the players
  still signed then, and the picks, each counted for its draft's season and the four after. Each kind
  is priced so today's rostered players are worth the league's whole cap: one redraft price, one
  dynasty price, from the players alone, as a full league's rosters stand for what a full league is
  worth. Dollars, not points, as FantasyCalc's redraft values fall off faster than its dynasty
  values (about two thirds of their sum), so raw sums would rise from this season to the next as
  contracts end; and as dollars can't be mistaken for a sum of the players' values beside them. The
  next draft's picks are valued by their third of it (Early, Mid, Late) once the order is known (in
  season, Draft's standings, brackets and tanking posts; before the draft, the board), else by round; a draft MFL
  doesn't list yet counts each team's own picks, and one FantasyCalc doesn't value yet its latest
  draft's values; without MFL's picks, no values show. Working them out waits on the draft order's
  reads, so a drawing holds their place, laid out as it will be with them (a quiet bar over each
  figure, the credit's line blank), and fills them in when they're in, nothing on the page moving;
  where they don't come, dashes take the bars' place. A team's owner (for a member) and record lines
  are held the same way while they load. The teams' values are kept in the browser for a day
  (`ui/rosters.js` worthKept, read with the values file kept beside them), so a later visit draws
  them at once and refreshes them in place; a write on the device outdates them as it does a
  panel's copy, and a visit that finds the season has no values at all (not one that couldn't reach them)
  keeps that, so the next holds no place.
- **League › Power ranks each team's dynasty value** (`ui/dynasty-model.js`), under Starter points by
  position: what its roster is worth under its contracts, an estimate for fun, not explained on the
  page, as MFL's Power score beside it isn't. "Dynasty value by position" draws each team's value by
  the league's lineup positions (one FantasyCalc values no player at, as PK, left out) and its
  picks, with its uncommitted cap as a second bar beneath on the same scale, best first; a phone
  lists the numbers under the bars. A straight sum of FantasyCalc's values would count each player's
  whole career, where a team owns only his contract:
  - A player counts `dynasty value × (1 − d^N)`. N is the seasons his contract has left after this
    one plus this season's share still to play: all of it before week 1, then the regular season's
    weeks left over its weeks, none after it, so a contract ending this season counts nothing once the
    regular season is over. d is how much of his value is in his next season: 0.80 for a QB or a
    player 24 or younger, 0.50 for an RB 28 or older or anyone 31 or older, else 0.70 (an age not
    known too), his age on the day the values were asked for.
  - A pick MFL lists counts FantasyCalc's value for its round (the coming draft's by its slot once
    the board has it) × (1 − 0.8^5), as a young player on a five-season rookie deal. Not by third
    from the draft order, as Teams does: the order's reads (standings, brackets, tanking posts) are
    three or more requests a view, to move a team's total by at most a few percent.
  - The cap is priced once a team, not per player: the cap less its cap used (penalties included)
    for this season's share, and less the salaries still signed for each of the four seasons after
    (as far as a contract signed now can run), at what a dollar buys at the league's auction: the contracts over
    the most the rookie scale pays ($10 in FUAD; a scale by rank, from salaries as they stand, as
    Draft's before the trade deadline), each `dynasty value × (1 − d^years)` over its whole term,
    this season's included, over their salary times years. Overpaid players and dead money show as
    cap a team can't spend.
  - A player whose length is still due (a drafted rookie, an add's hour) counts as the longest
    contract he can be given (`contracts.maxYears`) for his value, the auction's rate and the cap
    committed; an RFA, with no contract, counts nothing.
  - Left out on purpose: matching rights, the franchise tag, replacement level and positional scarcity,
    and per-player salary pricing; a full surplus model moved too much on single players.
  It's this season's rosters whichever season the panels above show (last season's final before
  week 1), with the values Teams uses (a season the league has renewed from, its copy and picks by
  round), from the page's league load and Teams' loader (`ui/team-values.js`): MFL's picks and the
  draft board, not the draft order. Without values (a league with none, which asks MFL nothing for it, or a
  file that can't be had, logged) it isn't drawn. Its copy is kept an hour: the values change daily,
  so between updates only another team's move changes it, and a move on the
  member's own device outdates the copy at once.
- **Usage stats are counted from nflverse's files** (`jobs/nfl-usage.mjs`): its play-by-play (this
  season's and last), snap counts, depth charts, Next Gen Stats, PFR's advanced stats and FTN's
  charting, with ffverse's expected stats, matched to MFL's players by DynastyProcess's ids. The
  file (`usage/v1.json`) holds counts, not shares: each player's week (snaps, targets and their air
  yards, carries, pass attempts, red-zone targets, carries and attempts, goal-line carries, third-down
  touches, deep and end-zone targets, and the week's expected stats) beside his team's (plays,
  dropbacks, snaps, targets, air yards, carries, red-zone targets and carries), so a week's share and
  the season's are one division, the season's of the totals, as nflverse and fantasy sites give it.
  The expected stats are their parts (receptions, yards, TDs, two-point tries, interceptions), for
  the site to score by the league's rules. The regular season only (ffverse's weeks run into the
  playoffs), two-point tries left out; a play nflverse gives no EPA or yard line for isn't counted
  for either. Each
  player's advanced figures for this season and last (QBs: EPA per dropback, CPOE, aDOT, time to
  throw, aggressiveness, pressure and bad throw rates; RBs: rush yards over expected per carry, yards
  after contact per carry, broken tackles, EPA per carry, share of carries against 8+ in the box;
  WRs and TEs: separation, YAC over expected, RACR, EPA per target, drop rate, broken tackles,
  catchable and contested target rates; expected TDs and yards beside the actual) carry a rank among
  the players at the position who meet the NFL's leaderboard minimum per team game for what the
  figure measures (14 pass attempts, 6.25 carries, 1.875 catches), fewer first for drops, pressure
  and bad throws; a player under it has his figure without a rank. aDOT, time to throw,
  aggressiveness, contested targets and 8+ in the box have none: each is a role, a style or what he
  faced, not better or worse, and a rank beside it would read as a grade. Next Gen's season figures cover
  only its own qualifiers, so others have none. The season is the year's from September, last
  year's before; in September, until each of a season's files is out (or has rows), and while the
  hub has no file of the season's, last season's is made again, unchanged, so the run doesn't fail
  each morning. As the NFL's leaderboards do, the minimum is over every game his team has played, whether he played or not: a week he played counts each team he played for that week, and one he didn't, his latest team's game (before his first, his first team's).
- **The player popup shows the usage stats** (`ui/nfl-usage.js`) for a QB, RB, WR or TE, in a Stats
  section under the two columns (on a phone, after the season by week), headed with the file's
  season: on a league's season the file is for, or the one after (the offseason, and September before
  the hub has the new season's). A line names his depth chart spot and his latest team's plays a game
  and pass rate. Usage is a table of every week with the stat names and the season pinned as the
  weeks scroll sideways, starting at the latest; each position has its own rows (QBs: snap %, pass
  attempts, carries and share, red-zone attempts and carries; RBs: snap %, carries and targets each
  with its share, red-zone touches and share, goal-line carries, third-down touches; WRs and TEs: snap
  %, targets and share, air yards share, WOPR, aDOT, deep targets, red-zone targets and share,
  end-zone targets). Advanced is the season's figures beside last season's, his place under each one
  ranked. Standard names, with no explanations, as members can look them up; a credit line names the
  sources. Each played week of the season by week has its expected points beside its points ("exp
  18.4"): the week's expected stats scored by the league's `rules` export as MFL scores a stat line
  (`live-scoring.js`), its whole points per full 30 passing yards included, on the file's own season
  only. The popup asks for the file as it opens, as it does the contracts, and Pages' cache keeps it
  10 minutes; one that can't be had or read leaves the section out, logged, and rules that can't be
  had leave out the expected points.
- **Rosters › Players on a desktop** (past 1024px) has each player's position, NFL team and bye on a
  line under his name, not in columns of their own, so a row's figures stand apart from who he is;
  there's no sort by bye. Its figures are right-aligned, unlike the other desktop tables' centered ones,
  so places line up down a column and each heading, which wraps to its right edge, sits over its
  figures. The sorted column is the brightest, the other figures softer, the years and team muted, so
  the eye finds what the list is in order of, with no color added (each has one meaning, fuad.css).
- **Rosters › Players has a Stats view** of the same figures, to sort across players: a desktop's Show
  row picks the whole table (Contract) or Stats, a phone's (to 1024px, as the values' columns) its two
  number columns or Stats (a desktop's Contract going back to the phone's last pick). Stats keeps the
  player (his position and team under his name), Proj and Pts, then the season's expected points (each week's, scored as the
  popup's, summed; none before week 1, as the popup has none for last season) and the usage and advanced figures
  under their headings ("2026 usage · WR"): with one position picked its popup rows, each pair
  (expected and actual TDs and yards) split in two, and with none or several the usage every position
  has, the Show row saying "Pick a position for more detailed stats." It scrolls sideways inside
  itself with the player pinned; a phone keeps only Pts and the
  figures, the rest under the name. The Players list scrolls with the page, with a copy of its
  headings at the window's top laid over the table's own (which a screen reader and the keyboard
  use), and a desktop's Stats' sideways scrollbar at the window's foot, both kept in step by
  `ui/rosters.js`: a box that scrolls sideways can't have headings that stay in the window's sight.
  A phone's or tablet's other table, too wide for its box, keeps its headings in the table. An advanced figure under the hub's minimum is dimmed and sorts
  after the ranked ones, told by whether the hub ranked his EPA (a QB's per dropback, an RB's per
  carry, a receiver's per target or RACR), which every player over the minimum has. It's offered once
  the file is in, only when its season is the one Pts counts (last season's before week 1), and the
  rules are asked for once it's shown (their dashes until then, or if they can't be had); a sort on a
  column not shown sorts as the view starts until it's back.
- **Rosters › Players downloads its list** as a CSV file (`ui/players-file-model.js`), for members who
  take rosters and projections into a spreadsheet: a quiet icon beside the search box, labelled with
  the count ("Download these 855 players"), saves the players listed, in the list's order, so the
  filters, search and sort choose what's in it. Stats shown saves the Stats table's columns after
  who each player is (his position, NFL team and team); any other Show saves the desktop's whole
  table, as a phone's Points, Value and Contract each show only two of its columns. Figures are
  plain numbers (no $, commas or "yrs") so a spreadsheet sorts and sums them, with a byte order mark
  so Excel reads a name's accent as written; a name starting with =, +, - or @ (a team's, which a
  member types) gets a leading quote, so a spreadsheet keeps it as text rather than running it. It's
  made from what's drawn, asking nothing more of MFL. The file is named for the league, season and week (`fuad-players-2026-week-15.csv`, with
  `stats-wr` for Stats), so a week's doesn't overwrite another's. Beside the search box rather than
  in the Show row, as it saves every column whatever Show picks, and the Show row has no room left
  at 320px.
- **Draft, All moves and Accounting download what they show** the same way (`ui/csv-model.js`,
  `ui/csv.js`), the icon at the right of the board's heading, the page's heading and the
  Summary/Detailed toggles. Draft saves a row a pick: after the draft, who was taken and his salary
  now; before it, the pick's team, the team it came from and the lowest and highest the scale pays
  there. All moves saves the moves its team and kind list, a row a move: its day, kind, team and the
  sentence the page shows, as a trade or a bid with a drop doesn't fit one column a player. The
  filters are in the file's name (`fuad-moves-trades-golden-ratio-2026.csv`). Accounting saves
  Summary's totals or Detailed's entries, whichever shows, debits negative. A date is the league's
  day, written 2026-12-16 so a spreadsheet reads it as one. Rosters › Teams has none: its figures
  are on each team's page, and a member hasn't asked.
- **The hub's page credits each source** (`index.html`, no script), as FantasyCalc's terms ask for
  one link to it anyone can follow without JavaScript or a login.

## Previews and the beta

- The header carries only the beta and the cover; `site/start.js`, which it loads as a blocking
  script, picks each page's version from its season's settings file. A season keeps its version
  without a paste, past seasons included, and a fix to the loading reaches every league on deploy.
  A blocking script costs a round trip before the version's files start, about none in
  `tools/verify/speed.py`: the browser starts fetching it as soon as it sees the tag, where an
  inline script waits for MFL's stylesheets above it, and within Pages' 10 minutes it's cached.
- Previews and the beta swap the whole version in one browser, so the commissioner and members can
  try a version on the real site before its season's file names it.
- `start.js` loads a member's stored beta itself, not through the season's version: on a slow phone
  that would be a second download before the beta's. A choice being made or changed (`?fuadBeta=`,
  `?fuadPreview=`, a stored preview) still goes through the season's version, which decides.
- A beta that can't load or start falls back to the season's version, with the bar that leads out of
  the beta drawn by `start.js`, so the way back never depends on the beta's code. When the season's
  own version can't, members get MFL's own pages, not an older version, which would likely fail the
  same way (Pages down, MFL changed) and cost another download.
- League Alerts is the toggle both ways: it invites members to the beta, and in the beta it leads
  back to the classic site. A beta can hide the bar while it runs well, so v2 does, and shows it once
  anything fails, including a home page whose League Alerts couldn't be drawn.
- A beta choice holds only while the header offers that version, so ending or promoting it needs no
  member action. Viewing as a team the offer leaves out (the commissioner as 0000) keeps the choice
  without loading the beta, so switching back needs no new opt-in.
- The header hides the page behind "Loading…" whenever a version other than v1 may run (v1 draws
  only its own tabs). Before `start.js` arrives it can't know, so it's up unless that browser last
  saw the season run v1, which `start.js` saves; a season that moves off v1 can show MFL's page
  briefly on a browser's first page after, before `start.js` covers it. The cover lasts at most 30
  seconds, so MFL's page doesn't show before the version draws;
  whichever version runs shows it again, v2 once its frame and any view it draws over MFL's page have
  first drawn.
- Whether the league has moved to a beta before it's promoted is in the devices form's Ran (Devices):
  `v1`, the beta's version, or `-fallback` when the beta couldn't load or start. MFL's app draws most
  screens itself, running none of this, so a team with no rows may just be using the app; a page it
  opens as MFL's web page runs the header (mfl.md: MFL's app).
- A beta changes how things look, not the rules: the job follows the version the league's settings
  file names, never v1 (v2's `lib/` holds v1's rules); only a dry run may name another.

## League rules the code relies on

The rules the daily job shares are in `lib/rules.js` and `lib/violations.js`; those only the screens
check are in each feature's `ui/*-model.js` (Moves' in `add-model.js`, `drop-model.js`,
`trades-model.js` and `ir-model.js`, League's in `league-model.js`). The league's numbers are in its
settings file (docs/settings.md); the numbers below are this league's. A rule change means a new version.

- **Salary cap:** $300, counting adjustments and drop penalties not yet charged. Cap used counts
  this season's drafted rookies whose length is still due, though bylaw 4.6 counts them only once
  it's set (one picked up as a free agent since counts at once, 4.5). A team over only by them is
  told to get under by the cut-down date, not that a move will be reversed, and the daily job notes
  it without a flag or holding its chores; Moves still block as for any team over. The rookies are
  this season's draft results, which v2 reads before week 1 and the job when such a team, or a cut
  whose length was due, needs them.
- **Roster:** 23–30 active players (IR doesn't count), from the final cut-down date (2.5; the
  commissioner's first one-off calendar event, at a set time in the season's year (a renewed
  league's calendar can still hold last season's), with a word starting "cut" in its
  title, unless it says "contract year end(s)"; without one, from week 1's kickoff) until the
  championship week (MFL's last) is over, the same for the daily job. Going over 30
  voids the move, as going over the cap does; under 23 must be fixed but voids nothing.
- **Injured reserve:** only players the NFL lists on IR (and its variants). One who comes off must
  move back to the active roster. After the championship week the daily job moves everyone back
  (The daily job).
- **Anti-tanking:** the daily job checks each regular season week once its games are over, its
  backup starters have gone in and nflverse has its inactive lists (`jobs/anti-tanking.mjs`, after
  backup starters). Each team that lost is checked for a starter on bye, or one who didn't play
  (nflverse's status other than `ACT`) after being on the NFL injury report the day before his
  game, in the league's zone, with any designation: clear then, it's a game-day decision the rule
  excuses, whatever earlier days said. A starter who didn't play with no designation on the last
  report kept that day, or none kept, is an item too, for the commissioner to check against the
  day's final report: the report kept is the run's, which GitHub starts hours late at no fixed time,
  so it may come before the final one (a Thursday game's, out Wednesday afternoon). So is a starter
  off his team's game-day roster (nflverse's `RES`, `DEV`, `CUT` and the like rather than `INA`),
  whom no injury report lists, saying why. Each is an item
  on the "Needs the commissioner" issue with the score, the designation and the report's time, the
  team's backups at the position with theirs ("not on the report" when the report doesn't list one; the rule's backup exception, which turns on cap space
  too, is the commissioner's to judge), and the line to post (lib/tanking.js), standing a week. A
  starter whose status isn't had is logged as not checked. Each week is checked once (`league-data`'s `anti-tanking.json`), from the
  first whose earliest game was a day or more after the first report was kept. A starter's NFL team
  that week is nflverse's (a team on bye has no rows that week: the nearest week's), never MFL's,
  which is today's: one it has none for is logged, not taken to be on bye. A game nflverse never
  lists inactives for (one cancelled) holds its week four days, then the rest is checked without its
  teams. A week MFL gives no games or results for stops the check, left for the next run, and a
  season whose first report came too late for any week is recorded so, asking MFL nothing again. v1's League Alerts
  still show its own injured-starter flag; v2's and the job's don't. For the day before, as MFL keeps one report a
  week, taken the Monday after its Sunday games, the daily job keeps the report each run finds
  (`jobs/injury-reports.mjs`: `league-data`'s `injuries/<season>/<date>-<time>.json`, the league's
  time, unpublished), from a week before week 1's kickoff until the playoffs, where the league has
  the rule. None is replaced: GitHub starts the run hours late on no fixed schedule, so which is a
  day's last word, and a day with none, are for the check to see: it reads the day's last. It's the report the IR check reads, so it costs MFL no request. A report it
  couldn't have is warned of in the run.
  A loss stops counting toward next year's draft order when the commissioner posts it on the
  message board (how: docs/commissioner.md, Each season); the board is the record, so editing or
  deleting the post undoes it. Only posts made as Commissioner in the season count, read by
  `lib/tanking.js`. The draft order (Rosters › Draft, and the pick numbers Teams and a team's page
  go by) reads the topics with "tanking" in their subject once a page, a request each, as MFL gives a
  topic's posts only by itself. By the standings' order, a team out of the playoffs with a loss off
  moves later, past the teams after it that its winning percentage without it, then regular season
  points, put it above (never earlier: a loss off can't earn a better pick); the others keep the
  standings' order, and the row says which weeks' losses don't count. A playoff team's picks go by
  its finish, and all-play's order has no head-to-head losses, so neither changes. A line naming no
  team, or a week MFL's results don't have the team losing in the regular season, is passed over:
  the row is how the commissioner sees what was taken off. Posts it can't read (an export MFL has
  changed, a full list of topics that may have left one out) leave the order as the standings have
  it, logged as an error, as a check My alerts can't make is; the next view asks again. A guest,
  whom MFL doesn't give the board's export though it shows the board, gets the order as the
  standings have it, with nothing asked or logged.
- **Drop penalty:** `max(ceil(max(1, 0.4 × salary × years)), years)`. A player whose length is
  still due (0 years, $1 or more: draft day, or an add's hour) costs the 1-year penalty, except a
  rookie from this season's draft cut before the final cut-down date, who costs nothing
  (`lengthDuePenalty`, for v2's pages and the daily job alike). One at $1 isn't charged by the job:
  it can't be told from a player already charged and cleared, whom MFL reads at $1 / 0 years. 0 years at under $1 is
  an RFA after the rollover.
- **Rookie salaries:** first pick QB $6, RB $10, WR $10, TE $4, PK $1; each later pick 80% of the
  one before, never under $1.
- **Franchise salary:** the average of the position's top 5 salaries at the trade deadline (the first
  kickoff of week 12).
- **Rookie draft:** offline, on no fixed date; the week 1 kickoff stands in for "after the draft".
- **Pending blind bids** that could take a team over the cap, or past 30 active, void that owner's
  bids (5.5). "Could" counts each claim group's costliest claim winning: groups have no priority
  and each awards one claim.
- **Moves › Add** (v2, `ui/add-model.js`) blocks a move that takes cap used or the active count
  past its limit, or further past it, with every pending group's costliest claim counted; bids
  already over a limit stay "Current bids invalid" until fixed, without blocking a move that leaves
  them as they are. Over 30 active in season no adds at all, and under 23 no add drops an active
  player (10.5); a player the team dropped can't be re-added for 48 hours (9.4). Adds are closed
  before the draft and once free agency closes (the calendar's last waiver lock, or a bid run after
  it) or the championship week is over, whichever is first; after the last bid run, bid-only players can't be
  picked. The roster limits here, in Drop, Trades and IR apply from the
  cut-down date.
- **Moves › Drop** (v2, `ui/drop-model.js`) blocks a cut whose penalty takes cap used past the
  cap, or further past it, with every pending group's costliest claim counted (a claim dropping the
  same player counts as no drop after it); in season, an active player's at 23 active (9.2) and any
  under 23 (10.5); and a player whose game has started (MFL's mark).
- **Moves › Trades** (v2, `ui/trades-model.js`) blocks a trade, proposed or accepted, that leaves
  either team over the cap (10.3; a team already over may trade back under, not stay over). Taking
  a team past 30 or under 23 active is allowed with a notice, once the roster limits apply (10.5).
  The member's own pending bids are checked as for a cut: a notice if the trade lets them break a
  limit (5.5). Proposing closes at the deadline (10.1). "Locked" comes from the NFL schedule;
  MFL decides whether it still holds.
- **Moves › IR** (v2, `ui/ir-model.js`) saves moves to IR, activations and a drop together, as
  MFL's one form does, and blocks a save that takes cap used, or the active count once the roster
  limits apply, past its limit or further past it, with every pending group's costliest claim
  counted (5.5). A player the NFL no longer lists on IR must be activated (11.1): he's in every save
  until he is. Who can go on IR, and whose game has started, is MFL's own page's say.
- **Contract length on adds:** 1 to 5 years, in the bid comment or a post within an hour of a free
  agent add; none in time means 1 year.
- **Best in League › Scores** (`bestLineup`, `bestCard` in `ui/league-model.js`, display only): each
  side's best lineup by MFL's own method (its live scoring page's `get_best_lineup`) on the points so
  far, from the league's lineup rules; it gives MFL's recorded best score for every team in weeks
  1–5 of 2026. Ties go to the players who started (MFL breaks them by name), so the lineup changes
  only for points. Players on IR can't start. Off until the week's first kickoff.
- **All moves and All bids** (v2's Home, `ui/all-moves.js`, display only): MFL's Transactions and
  Processed Waivers pages with v2's view over them. Other bids count only claims MFL tried, one per
  team at its highest; a win with no won-bid transaction for that team and player shows "Voided",
  since the commissioner voids a bid by removing the player and deleting its transaction.
- **Backup starters** (16.5): a starter declared out is one on the NFL's game-day inactive list, for
  any reason; a backup must be on the bench, on his team's game-day roster, and keep the lineup
  within MFL's position ranges.
  The commissioner's posts and lineups count for no team.
- **Lineup's backups** (v2, `ui/lineup-backups.js`, `ui/lineup-board.js`; on with the
  `backupStarters` setting): each starter whose game is more than five minutes off, and whom someone
  on the bench can back up, gets a "+ Backup" button, which opens the bench players who keep the
  lineup within MFL's ranges with every pair out at once; Out, IR and Suspended players are listed but
  can't be picked. The pairs are read as the job reads them, by the same code in `lib/backups.js`, from the team's Lineup Details and the
  thread. Save writes them in the lineup's Optional Message, in the same submission as the lineup, so
  nothing goes on the board; it changes the message only when the backups changed, so a member's own
  note stays otherwise. The message restates every pair, the locked ones too, so the week's latest
  message has them all, and takes back each unlocked pair the member dropped, which
  an older message or a post may have made. Benching a starter or starting his backup sets the pair
  aside: it isn't shown and still stands, and counts again if the lineup changes back, as the job takes
  the lineup at the deadline. From its deadline a pair that counts shows locked and both players'
  boxes are disabled (16.5.5); one past its deadline that the lineup MFL has sets aside isn't shown,
  though the job restores the lineup if it was changed after the deadline. Save refuses backups that
  no longer hold (locked since they were picked, now out, or too many at once), and reads them back
  after, to check MFL kept them.
- **Scores' backups** (v2, `ui/scores-backups.js`; with the `backupStarters` setting): an open card
  reads both teams' Lineup Details and the thread, as Lineup does, from the week's first deadline,
  and again once another deadline has passed; a closed card mostly reads nothing (below). A pair shows from its
  deadline, to everyone, if it counts (its starter starting and its backup sitting in the lineup at
  the deadline): "If out → B" under a starter still starting, "in for A" on a backup starting in his
  place. It stays shown once the week is over, used or not. Best's lineups show none.
  - In the current week, once the injury report lists the starter as Out, the note reads "Out → B" and
    B counts in the side's projection, win chance and players left (`comingSwaps`, `cardWithBackups`): his
    projection until he plays, on the starter's line, where it stays once the starter's game is over.
    The score stays MFL's until the job makes the swap, so with every game over the side shows its
    projection in place of "Final". The swaps are worked out with the job's `weekLineup`, so one it
    wouldn't make (the backup ruled out too, the position ranges broken) isn't counted; nor is one
    for a starter on IR or suspended, whom the job leaves to the commissioner, or who has played. A
    ranked playoff round's cards don't count them.
  - So that a closed card shows what it shows open, it reads the backups of a team starting a player
    listed as Out, and no other. Until they're read, the card's projections and win chance are blank,
    rather than change once shown; if they can't be, it shows them without the backup.
  - The injury report is read again when Scores is shown again or goes to a week, as the lineups and stats are, but not
    while it stays open.
- **Watch list** (v2's player popup, Moves › Add and Rosters › Players, `ui/watch.js`): MFL's own My
  Watch List, so it follows a member across devices and MFL's app, read with its export and changed with
  its import from the member's own page. A star in the popup changes it; a Watching chip filters Add's
  free agents and Rosters › Players to it.
- **Rosters › Players' Rookies chip**, after the Watching star on the Owner row, keeps the players MFL
  marks as its season's rookies (docs/mfl.md), with the other chips still applied: with Free agents
  before the draft, the class still to be picked, sortable by its values. It shows only while the
  season's export marks any (or it's left on); between the league's renewal and the NFL draft, if MFL
  still marks last year's class, it lists them, as it isn't known whether MFL does. The
  player list keeps the mark in each row, under the key `fuad.playerList2`.
- **The member's own team** (`fuad-row-mine`: Standings, Power, Winners, Rosters' Teams, Players and
  the draft board): its rows in `--fuad-quiet`, bold, and a leading rank, year or pick number in the
  accent where it's otherwise muted (the seeds' already are). Quiet rather than the pill, as caution and
  bad text on it stay at 4.5:1 on the light looks; a Teams row keeps it on hover.
- **Chips** (Rosters, All moves, Moves › Add, Trades' expiry, Scores' Season and Best, and the
  commissioner's Load form): filled, `--fuad-pill` off (it shows on every look's page and panel, which
  `tests/looks.test.mjs` checks) and white on, lime kept for a screen's main action. Chips that choose
  any stand apart; a row that chooses one (`fuad-chip-one`) is joined, 2px apart with only its ends
  round; Add's Contract length is five tiles, as each shows its cut cost. On a phone they're 32px tall
  (each tap area 44px tall). Players' have 8px sides (a digit chip 32px wide), so its rows fit one line
  from 375px, Rookies included. All moves' Kind, Add's Position and Trades' expiry fill their line from
  a 4px side, so each fits one line from 320px, and wrap rather than squeeze a label when the text is
  wider; Add's star stands 8px beside Position, as it narrows whichever position is chosen. Scores' week
  arrows are 32px on a phone too, beside Season and Best. On desktop a row keeps its own width. Under
  360px Players' Show puts its name on a line of its own rather than break the joined row, and Trades'
  Date takes 12px from Time so its year shows.
- **League history** (v2's League and Rosters, `ui/history-model.js`, display only): a title belongs
  to today's team holding the champion's franchise number, if MFL links that team to that year;
  franchise numbers MFL moved are the `renumberedFranchises` setting.
- **Playoff seeds and payouts** (v2's League, `ui/league-model.js` and `lib/payouts.js`): the division
  winners are seeds 1–2, the other four the best all-play records, ties by standings order (1.1–1.3);
  $15 to each regular season week's high score, ties split; all-play pays $0.75 × (wins − losses),
  never below $0 (1.6–1.7); what's left of the pot goes 55/30/15 (1.8). All-play counts weeks 1–14
  only, from the weekly results, since MFL's standings keep counting it through the playoffs. Another
  league's payouts can be dollar amounts (docs/settings.md: `allPlayTop`, `placeAmounts`,
  `divisionWinner`). The
  pot is the accounting's league-wide entries; before they're recorded the prizes show their shares
  without amounts. A team's own entries (a credit carried over, the commissioner's bookkeeping) aren't
  shown: the panel's heading links MFL's accounting report for the season shown, which has them all, and which v2 draws over as Accounting (`ui/accounting.js`), under League › Winners, from the accounting export, the league-wide entries included, which MFL's report leaves out: Summary, the league's and each team's total, and Detailed, every entry by them, a card each on desktop; the league first, then the teams best total first. The commissioner keeps MFL's report. Once the regular season's last week is final (before MFL's current week moves on: docs/mfl.md, Weeks) and for a past season, Standings shows the playoffs as they stand
  (`ui/bracket-model.js`) in place of the seeds: MFL's championship and 3rd place brackets round by
  round, or a `playoffs.rounds` league's rounds ranked on their totals; the seeds show when neither
  can be read.

## Ruled out

- **A separate companion site:** a second destination is a new navigation layer, and it can't tell
  who's viewing.
- **A proxy for MFL's API:** against MFL's terms.
- **Leaving MFL:** it would give up the custom rules.

## Accepted limits

- An iPhone keeps the address its icon was added with, so after renewal a launch opens last season's
  site, which goes on to the newest season's: one more page load. From the new year, a launch asks
  MFL for the next season's league export, behind the page, which moves on if there's a site and the
  member hasn't yet tapped or typed. A season found is kept a year, so last season's page is drawn
  first only on the first launch after renewal; none is kept a day, and no answer (a refusal) an
  hour. This needs the phone to have read the manifest: an icon added from a page with a phone that
  didn't opens that page, with no launch to tell, and stays on its season. A league moved to another
  host is left on the old one: its icons are added again.
- Chores run once a day (about 07:40 UTC): snapshots, penalties and contract years land up to a day late.
- The commissioner's own moves aren't in the history the job reads, and a hand-entered penalty must
  spell the player's name as MFL does to be recognized.
- The over-cap flag lists the last 7 days' moves, so a team over for longer shows none.
- The Commish tab's penalty form pre-fills penalties already charged whose contracts aren't cleared yet.
- Contract years:
  - before the season only the form's posts are read: this year's cut-down posts by hand named
    players by nickname, misspelling or "all rookies", which no reading gets right
  - a form post's line is matched by MFL's name for the player, by NFL team and position only when a
    team has two of that name; a renamed player stays due, and the form shows again
  - after the cut-down date, a player added and traded before the job runs stays at 0 years,
    unflagged
  - an add before the cut-down date would be taken as the form's, and its bid comment or post not
    read: the league has none
  - another team's form post counts for a player only with his name, NFL team and position: one
    who changed NFL teams between the post and a trade stays due, and the form shows again
  - a length without a digit or "year" ("Hill for two") isn't read
  - before reversing an add for a team under the cap, set the player's years to 0, or the drop is
    charged a penalty
  - a length edited after the hour still counts: MFL keeps an edited post's original time
  - blind bid readings aren't shown in League Alerts
- IR: MFL doesn't say when a designation changed, so an add made after a player came off NFL IR
  isn't caught as a void.
- While an add's hour is open, each Main tab view reads the message board once.
- To stay within MFL's limits, v2 keeps what it reads in the browser, shared by every page
  (`ui/page-fetch.js`): the NFL schedule, the league's settings, its season's matchups and the
  calendar for a day; last
  week's injury report for a day, today's for 5 minutes on a game day and an hour otherwise; the
  week's results for an hour; rosters, adjustments, transactions, free agents, pending bids and
  trades, and the message board for 2 minutes, which a write on this device outdates (above), as
  does reading a topic for Home's board (its unread marks); MFL's League History
  pages until the next week's results or a week, League Champions for a day; a processed bid run,
  for good. A page left open holds what it read no longer than that, and what it doesn't keep for
  2 minutes. So a move made on
  MFL's own pages, or by another team, can take 2 minutes to show. Moves' checks and who starts in
  League › Scores always ask MFL. MFL's player list (`ui/player-list.js`) is kept a day as bare
  rows; where it's only shown (League, Recent moves, a player's card), a copy up to two days old
  draws the page and a fresh one is asked for behind it. Moves' checks and Home, whose forms write to
  MFL, wait for a fresh one. On the home page, MFL's hidden chat module stops reading the chat every
  few seconds, as Home reads its own.
- Every request v2 makes to MFL goes through `ui/page-fetch.js`: reads through `mflFetch`, an
  action's first among them (a form read before its save, a bid's edit page before the edit), the
  reads that confirm a move or finish one under way (a form's reads once it has written) through
  `mflConfirm`, and moves (a move's form,
  the lineup, a chat post, the watch list, a skin or width saved) through `mflSend`. The lint
  (`npm run lint`) refuses `fetch` in `ui/`, called or passed on, but for the site's own files on
  Pages, and `fetchExport` (`lib/mfl.js`) has no fetch of its
  own to fall back on. After MFL refuses one (HTTP 429), whichever it was, v2 holds its reads for 30
  seconds, on any page; a panel with nothing to show says "Server is busy. Try again in a few
  seconds.", with Retry off until then, and Moves' screens fall back to MFL's page (Outside change).
  Moves and the reads confirming them aren't held, as a move made but not confirmed would show as
  failed, and one half made shouldn't stop there; a move's read-back stops at MFL's refusal rather
  than ask it again. A read held back fails as `HTTP 429, held by v2 after MFL's 429` in what's logged, so the
  devices form's rows tell MFL's refusals from the reads v2 held after one.
- A read MFL hasn't started answering in 20 seconds is given up as one cut off (`ui/panel.js`
  `cutOff`): a panel tries it once more, then says it couldn't load, rather than wait on its
  placeholders; a move's confirmation that times out fails as one MFL couldn't answer. Reading the
  answer isn't timed, and a move never is, as one cut off may still be made.
- What v2 keeps in browser storage (`ui/store.js`) says how long it's read. Once a page, just
  before the first thing is kept, what's past that goes, and so does an entry with no time of its
  own (a panel's saved copy) once it's a year old, as keys carry a season or week and would pile up
  beside MFL's own. Storage that's full or blocked keeps nothing, with one console warning a page.
- The popup's NFL contracts are OverTheCap's as nflverse republishes them, so a day or more behind a
  signing, and only for players DynastyProcess has MFL's id for (about 95% of active QBs, RBs, WRs,
  TEs and kickers in December 2026; those without are mostly on practice squads).
- The hub's run counts FantasyCalc's 3 hours from the values it last published: a run that asks but
  publishes nothing (its deploy failing, or a hub with no index and a source failing) lets the
  next run ask again sooner. Both are rare, and the next run is usually the next morning's. Runs
  don't overlap: the hub's workflow queues each behind the last (its `concurrency`).
- League › Scores previews lineups one week ahead only: the week after MFL's current one draws as
  the current week does before kickoff, from the lineups MFL lists for it (docs/mfl.md: This week's
  lineups); a later week, or the next one without starters, shows only its pairings, which for a
  playoff week are the games MFL's live scoring has (the schedule lists the regular season only; a
  `playoffs.rounds` league's are left out, not being games). Its
  picker goes as far as the schedule's last week, or once MFL's current week is final the one after
  it, as MFL stays on a final week until about the next one's first kickoff (docs/mfl.md: Weeks), so
  a playoff round shows from the day after the last one is final; a round whose teams MFL hasn't
  named yet shows no games.
- League › Scores runs MFL's own win probability on the same feeds, but its numbers can differ from
  MFL's page by a point or so: MFL's simulation carries a random value across every lineup it has
  shown since the page loaded.
- Moves › Trades' "Locked" note shows for the rest of the NFL week once a traded player's game has
  kicked off, after MFL's own lock has lifted: Accept stays on, so MFL takes or refuses it.
- The commissioner viewing as another team (MFL's Become) is that team to MFL, so a look picked then
  is saved as that team's skin.
- A preview or beta whose features fail after starting shows their errors, with its bar there to
  leave. The beta is per browser, and the pages MFL's app opens as web pages are a browser of their
  own.
