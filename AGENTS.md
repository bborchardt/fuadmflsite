# Working on this repo

docs/design.md and docs/mfl.md explain why things are as they are; MFL behaves in surprising ways.

## Easy to trip over
- `site/vN/` runs live in members' browsers as soon as master deploys. Visible or rule changes go in
  a new version; ask the maintainer before changing a live one in place. A version no current or
  future season's settings file names (`rules`) changes in place: the beta, even where a finished
  season runs it (FUAD's 2025 runs v2).
- The daily job loads `lib/` from the version its league's settings file names (`rules` in
  `settings/<league>/<season>.json`), or the `JOB_BETA` variable's, which the season's file names or
  has a copy in its format for (docs/settings.md): A change there reaches the job's writes to MFL on its next run, and a new
  version must keep the exports it reads, or its flags silently stop. It stops for a league with no
  settings file, so `MFL_LEAGUE_ID` must have one; a dry run, the manual run's default, may name any
  league and version and writes nothing. A new chore
  that writes must go through `mflImport`, or `mflForm` for a commissioner's form the import can't
  replace; both refuse a dry run.
- Members' devices go back to Safari on iOS 14.5 and Chrome 88, 320 wide (docs/design.md: Devices;
  the list is `package.json`'s `browserslist`). v2 is one
  file (`tools/build.mjs`), so a syntax error anywhere in it breaks every tab: the build fails on
  syntax past ES2020, `npm run lint` keeps `site/` within it, and a regex lookbehind (Safari 16.4)
  isn't allowed outside the frozen v1, `mfl/` included (`tests/guards.test.mjs`). CSS or a browser API
  newer than the minimum may only add to a page that works without it (`@supports`, a feature check),
  with a lint disable comment saying why; the lint (ESLint's compat, stylelint) finds most, not all.
- Every change is checked as Devices says for its kind, the hand checks included: CI's checks don't
  draw as an old Safari does, nor see whether a page looks good. Run those checks yourself (the
  harnesses in tools/verify, screenshots before and after) and show the commissioner the screenshots
  where a person has to look, rather than handing them a manual check. Ask them only for what you
  can't do (a real device, MFL's live commissioner pages), and say why. Say in the pull request
  which checks were done, or why none applied.
- Members' browsers keep what v2 loaded across deploys (`site/v2/ui/store.js`). A panel's saved copy
  that its render throws on is loaded afresh, but a `cached()` value is used as found until it
  expires (a year for a bid run): a change to the shape one holds changes its key too, which
  `tests/stored-shapes.test.mjs` checks for what v2 builds from MFL's pages.
- MFL throttles by machine and doesn't say how much: test against saved exports, make one live run
  at the end, and never send the job's registered User-Agent from a dev machine.
- A script that loads the real league's pages (48571, not the harnesses' clone) sends rows to the
  commissioner's devices form as a member's browser does: block the form's address, as
  `tools/verify/header.py` does, so its rows aren't read as a member's.
- The repo is public: a page saved from MFL goes in only through the capture bookmark (`site/capture/`)
  or the daily job's saved pages (its cleaning), which take out emails, phone numbers, owners' names,
  private messages, the apiKey and the board's `auth` token. Clean a page saved any other way the same
  way; a run's saved pages are public too, so the commissioner's own team's (pending bids and offers),
  and its saved exports, come only from the test league. `tests/saved-pages.test.mjs` fails on
  what it can recognize, but only that.
- Changes in MFL's header or tab messages are made by the commissioner by hand: give the exact lines
  to paste, tab messages first and the header last.
- `verify.py` can report "no differences" for an area it doesn't see: prove it notices a change first.
- A reader of an MFL page or feed returns null (the job: throws) on a page it doesn't recognise, never
  an empty result that reads as "none" (docs/design.md: Outside change); add it to
  `tests/readers.test.mjs`, which fails until it's listed, and to `jobs/mfl-check.mjs`, which tries it on
  MFL's page each morning. An export a chore, check or form relies on
  gets its fields in `lib/shapes.js`, and v2's read of it `check: strict`: `tests/export-shapes.test.mjs`
  fails on the job's read of an export with no rules, `tests/checked.test.mjs` on v2's without the check.
  A change that adds what v2 reads from MFL, or relies on a member's setting, puts it on one side of
  docs/design.md's Outside change lists, checked automatically or by hand, and says when.
- Python tools run through uv (`uv run --no-project --with playwright …`), never global installs.

## Conventions
- A view that holds state a member sets (a week, a filter, a search) keeps it through `ui/kept.js`:
  Back restores it as it was left, and any other way to it (its section's link, its tab, the menu, a
  link) starts it afresh (docs/design.md). A screen that writes starts afresh even on Back.
- Before merging, a reviewer pass focused on functional breakage, repeated until no blockers. If
  the third still finds blockers, reevaluate with the commissioner before a fourth: go on while the
  passes find real breakage, and stop when they're spinning (narrower edge cases each time, or fixes
  breaking what an earlier pass fixed). Run `/code-review` at medium, not high: high's findings
  churn the change and overengineer it.
- Comments only where the code is non-obvious, saying why. Docs describe the current state, with no
  history.
- With the commissioner: present options one at a time and wait for approval; verify claims against
  the live site rather than assuming.
- Any visible change, wording and labels included, is shown to the commissioner (the exact text, and
  screenshots where it's drawn) and approved before it's built or committed; so is the text of a post
  or message they're to make.
