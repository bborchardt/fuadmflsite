# MFL facts

How MyFantasyLeague behaves, as the code relies on it, or v2 will. Checked against the live site;
MFL documents little of this.

## Pages and data

- **Same-origin only:** league data can only be read from MFL's own pages. Scripts and styles can be
  loaded from GitHub Pages; the league page sends no CSP.
- **Pages arrive in parts:** MFL sends a page gzipped, in pieces with a pause between them (the home
  page: about 27 KB, then 48 ms before the rest, 28 Nov 2026), and a browser draws what has come in
  the pause. The first break fell inside the header's long script, after MFL's nav bar and title.
- **Nothing in the header is read before MFL's stylesheets load:** MFL's head has an inline script
  after its stylesheets (Google's fonts, the skin, the chat module's), and a browser stops reading the
  page at it until they've loaded. The header, in the body, is reached only then, so a hint there (a
  `preconnect`) starts no sooner than the header's own script, which asks for the version at once
  (Chrome 156, 29 Nov 2026: the stylesheets done at 744 ms, the version asked for at 773 ms, and no
  preconnect made).
- **Connections close after a second idle:** MFL's hosts (www44 and api, Apache, HTTP/1.1) close a
  connection left idle about a second after an answer (reused after 0.5 s, closed by 1.2 s; 29 Nov
  2026), so reads more than a second apart each set up a new connection, several round trips on a
  phone. Reads sent together share the connections that are open.
- **Hosts:** league exports go to the league's host (`www44.myfantasyleague.com`); league-independent
  ones (`players`, `injuries`, `nflSchedule`, `myleagues`, `login`) to `api.myfantasyleague.com`.
- **Rookies:** the `players` export marks a rookie `status: "R"`, the field left out for anyone else,
  and its season's NFL draft class is the one marked: every one of 2025's 376 and 2026's 334 was
  drafted that year, by DynastyProcess's `draft_year` (14 Dec 2026). When MFL marks a new season's
  class, and whether the last one's mark stays until then, isn't known.
- **Most added** (`topAdds`): across MFL's leagues, only from `api.myfantasyleague.com` and without
  `L` (with it, the API host sends it to the league's host, which refuses it: "This API request must
  go to api.myfantasyleague.com"), answered to a league host's page (CORS) with no login. Each player
  is `{id, percent}`, most added first; it gives 51 by default and with `COUNT=1000` about 150, down
  to 1% (11 Dec 2026). `DAYS` changes nothing, and it doesn't say what period it covers.
- **JSON:** a one-item list comes back as a bare object, and an empty one is left out. An unpublished
  season's `nflSchedule` returns 404.
- **Double-encoded text:** MFL sometimes sends text with each of its UTF-8 bytes as a character of
  its own ("there’s" as `thereâ\u0080\u0099s`): its message board and `draftResults` comments always,
  the `league` export's team names for an occasional load. v2's `fetchExport` puts the `league`
  export back as it's read, page-fetch's kept copy included (`undoDoubleEncoding`, lib/mfl.js), where
  the text holds a C1 control character, as a real name never does; a doubled `é` or `ñ`, which holds
  none, is left as sent. `franchiseDatabase` in MFL's page holds the names as typed.
- **Weeks:** `weeklyResults` reports the last week with results: a week behind in season, and week 17
  all offseason. `injuries` with `W` is that week's report; without it, today's.
  A finished season's pages set `liveScoringWeek` (and `completedWeek`) past the league's `endWeek`:
  2025's are 22 of 17 (5 Dec 2026), a week nobody played.
  In season `liveScoringWeek` stays on a week after it's final (`completedWeek` the same) until
  about the next week's first kickoff: both 14 on 15 Dec 2026, MFL's week 15 brackets and
  `liveScoring` already holding the wild card games.
- **This week's lineups:** `liveScoring` with `W` lists each matchup's `franchise` entries, their
  `players.player` marked `starter` or `nonstarter`, before kickoff too. The week after
  `liveScoringWeek` has its lineups already (each team's submitted one, or last week's carried
  over); the one after that marks every player `nonstarter` (2 Dec 2026, `liveScoringWeek` 12).
  That day the projections feed had week 13's and answered 404 for week 14's.
- **Rosters by week** keep membership but report today's salary: a player cut later reads $1.
- **The player page** (`player?L=<league>&P=<id>`, public) has in one request what the exports spread
  over many (`playerScores` takes one week per request): the biography (height and weight, born and
  age, college, drafted, experience, jersey), the status (owner as "Team - S" or "- NS" logged out,
  though it didn't match the team's name for a logged-in member, so v2 takes the owner from the
  rosters; MFL's team list can have spaces around a name, as "The Obliterators "; injury as
  "Out (Ankle)", expected return, bye, salary, contract year), the latest five headlines linking to
  `view_news_article?L=<league>&ID=<article>`, and the season by week (`#player_stats_table`: points,
  opponent as "at Colts" or "vs Saints", "Bye", and the week's lineup status with an injury mark such
  as "( O )"). The article page has the published time, the source, the update and "Analysis:".
- **MFL's player popup** is `launch_player_modal(league, player)`, called from `javascript:` links on
  its pages.
- **The calendar export** needs a logged-in member. Each `event` has `id`, `type` (`CUSTOM` for the
  commissioner's own, `TRADE`, `WAIVER_BBID`, `WAIVER_LOCK`), `title` (empty on MFL's own),
  `start_time` and `end_time` in seconds, and `happens`: for a weekly event, how many weeks it
  repeats after the first (the form's "each week for the next N weeks"), empty for one time only.
  The trade deadline's `start_time` is its week, `12`, not a time; its `end_time` is when trades
  reopen.
- **Renewal:** MFL keeps past seasons' sites and copies home page messages forward. The league renews
  in mid-March or later, never on a fixed date; until then the next season's home page and exports
  answer 404 (`/2027/home/48571`, `/2027/export?TYPE=league`, 8 Nov 2026). There's no league address
  without the season (`/home/48571` is 404).

## Scores and standings

- **MFL's live scoring page** (`ajax_ls`) computes in the browser, from two feeds on the league's
  host, `fflnetdynamic<season>/live_stats_<WW>.txt` and `live_proj_<WW>.txt` (`WW` the week, two
  digits): the scoring rules compiled into the page (the same rules as `export?TYPE=rules`), then
  `mfl_win_prob.js`, 400 simulations of what's left to play, seeded by player and week. One random
  value carries from player to player, so the result depends on the order it walks the lineups
  (position, then name).
- **The stats feed** is a line per player (`12860|EA 1|EP 1`) and per NFL team (`HOU|QUARTER 2|
  REMAINING 15:00|POSSESSION 2|…`), then `DATE|<seconds>|…` and `REFRESH|40000`. A team's game is
  over when `QUARTER` is empty or `F`; `H` is halftime, `O` overtime. Lines carry stray carriage
  returns inside them (`DIF 7\r|EA 1\r`). It answers 403 without a referrer from MFL's pages. A
  past week's file stays readable. A week with no games played yet has its file, with only the
  `DATE` and `REFRESH|3600000` lines (week 11, 17 Nov 2026), while its projections are already in.
  A player who was on the field has a line even with no stats (`|DIF 7|Team TEN`); one who sat has none
  (none of the 211 QBs, RBs, WRs, TEs and kickers listed as Out in weeks 13–15, Dec 2026).
- **The projections feed** is a line per player: `16619,WR,RA=0.18,CC=1.92,ARY=3.44,…`, stats only.
  It changes during the week (week 12's file last changed Tuesday afternoon), and it projects players
  ruled out or on IR. `projectedScores` did too on the Wednesday of week 12, but by the Sunday of week
  6 MFL's Lineup and Add/Drop pages showed none for a player Out or on IR (Questionable kept his), and
  the feed missed a player they projected (A.J. Brown). Scored by the league's rules, it doesn't
  agree with `projectedScores`, the Fantasy Sharks points MFL's Submit Lineup and Add/Drop pages show
  (their "Use projections from" select, `PROJSRC=mfl`): for week 12 (25 Nov 2026) the feed's were
  higher by about 1.3 points for a QB, 2–2.6 for an RB, WR or TE and double for a kicker. MFL's live
  scoring page shows the feed's.
- **`liveScoring`** needs `DETAILS=1` to list the bench (without it, only the starters). It lists each team's `playersCurrentlyPlaying`, `playersYetToPlay` and
  `gameSecondsRemaining`, and each player's `score` and `gameSecondsRemaining`, but no stats
  (`updatedStats` is a counter), and leaves out injured reserve.
- **`weeklyResults` with `W=YTD`** comes back as `allWeeklyResults`, a `weeklyResults` per week, each
  team's `player` list with `status` and `score`. Weeks not yet played have matchups without scores.
- **`leagueStandings`** lists the teams in the league's standings order; its `all_play_wlt` keeps
  counting through the playoff weeks (2025's champion: 128-25, paid on the regular season's 102-24).
- **The Power Rank page** (`options?O=101`, no export) is a `table.report`, a row per team with the
  team in `a.franchise_<id>` and each figure in a classed cell (`power_rank`, `all_play_w`, …).
- **The League History pages** (no exports, public) go back to 2008 through the commissioner's
  historical franchise links (Link Historical Franchises), which MFL doesn't publish; past league ids
  differ (34866 in 2013). League Champions (`options?O=194`) lists each year under a
  `<th colspan="2">` with the champion's that-year name and a link holding that year's franchise
  number. Career Records (`O=208`) has a row per current team (`franchise_<id>`): W, L, T and the
  seasons linked to it. All-Time Series Records (`O=171&FID=<id>`) has a row per current opponent
  with a total, plus Defunct Franchises; a year not linked is starred. Each table's name is in MFL's
  menu too, so a reader looks for its `<caption><span>`. Franchise numbers moved when teams left:
  Golden Ratio was 0009 through 2020, 0005 since 2021.
- **`accounting`** is public. MFL's own weekly credit (League Settings: "Credit For Being The Weekly
  High Scorer") goes into it as "Credit for week 3 high score of 140.83", for every week MFL scores,
  playoff weeks included.
- **`leagueStandings`** has `all_play_wlt` only for a league whose standings show all-play; v2 counts
  all-play from `weeklyResults` either way.
- **`playoffBracket` with `BRACKET_ID`** has `playoffRound`s of `playoffGame`s, each side's
  `franchise_id`, `points` and `seed` (or `winner_of_game` / `loser_of_game`); `playoffBrackets`
  names them (Championship, 3rd Place Game). Before the regular season is over a side has only its
  `seed`, or the game it follows, with no team or points. A league's list can name the same brackets
  twice (FUAD's 2026 has ids 1–4); v2 takes the first. `schedule` covers the regular season only.

## Login and limits

- **Login:** `POST api…/<year>/login` returns `<status MFL_USER_ID="…">`, sent back as the
  `MFL_USER_ID` cookie. Bad credentials return `<error>` with HTTP 200. A per-user `APIKEY` can't
  do commissioner actions.
- **Rate limits** aren't published. A registered client (registered at `/<year>/csetup?C=APICLI`,
  then sent as the User-Agent) gets about 2.5 times as much as an unregistered one. Bursts get HTTP
  429; MFL asks for about a second between requests and no retries. Heavy testing from one machine
  is throttled within hours, so test against saved exports. A member's browser sending 11–14
  exports at once per page load (v1's home page) isn't refused; about 25 within a few seconds can be.
  Requests from the league's own pages count too.
- **A page turned away:** about one in ten requests a script makes for a league's page (Lineup
  Details, from GitHub's machines and a dev machine alike, with or without a registered
  User-Agent, one a second or slower, keeping MFL's cookies or not) is answered with a 302 to
  `http://home.myfantasyleague.com`, which sets `MFL_USER_ID` and `MFL_USER_SETTINGS`; the next
  request, a second later, is answered. Requests from a logged-in browser's own page were all
  answered (24 of 24). The job asks again after a wait for a page, a form's post or the
  commissioner switch turned away (`jobs/mfl-session.mjs` ask); an import turned away fails at once, as one posted
  twice could charge a penalty twice. Its errors name MFL's home page should one reach it
  (`jobs/mfl-form.mjs`) (the clone and the league, Nov 2026).
- **MFL's clock** (`readServerTime` in `mfl_common.js`) asks for `time.xml` only on a page with the
  "Current MFL System Time" home page module (`#current_system_timestamp`): once a second after
  load, then every 15 seconds while the page is open. The league's home page doesn't have it, so a
  tab of it asks for none (3 minutes live, as a guest, MFL alone, v1 and v2 alike); a member's own
  home page with the module asks at that rate, v2 or not (the saved custom layout, 65 seconds each).
  Headless WebKit holds back a background tab's timers and fires them together, so a tab is timed
  alone (Nov 2026).
- **API imports:** `blindBidWaiverRequest` takes `PICKS` (`ADD_BID_DROP`, …) and `ROUND` but no
  comment; `messageBoard` lets an owner post (`THREAD` + `BODY`, or `SUBJECT` + `BODY`), posted to
  `/<season>/import?TYPE=messageBoard&L=<league>` from the logged-in page, which answers
  `<status>OK</status>` or `<error>`, and a post's line breaks are lost. v2 posts through it only
  what reads the same without them (Home's lengths form and Add's length line, `ui/lengths-form.js`),
  and links to MFL's own post pages for any other post; `salaries` needs the commissioner's cookie.
  `ir` moves a team's players: `ACTIVATE` (off IR), `DEACTIVATE` (onto it) and `DROP`, each a
  comma-separated list of player ids; the commissioner names the team with `FRANCHISE_ID` (MFL's API
  documentation, Dec 2026).
- **Loading results (the clone, 3 Nov 2026):** Load/Unload Rosters (`csetup?C=LOADROST&FRANCHISE=…`)
  posts to `/<year>/load_rosters` with `L`, `FRANCHISE_ID`, `C=LOADROST` and a `ROSTER` field per
  player: the team's whole roster, anyone left out unloaded. It loads a locked player, keeps the
  others' salaries, years and IR, and logs a `LOAD_ROSTERS` transaction ("added,|dropped,"). The
  commissioner's `fcfsWaiver` import refuses a locked player ("Cannot Be Added Because Is Locked").
  An unloaded player keeps his salary and years; the `salaries` import (APPEND) with
  `salary="" contractYear=""` clears them. The `freeAgents` export then reads a cleared player as one never on a roster,
  `salary="1.00" contractYear="0"`, where one set to $1 / 0 reads `"1"` (the test league, 26 Nov 2026). The `draftResults` import puts each pick on its team's roster but, unlike its documentation says,
  overwrites only the picks it's sent, keeping the others. `auctionResults` needs the auction set up
  on MFL ("Auction has not been setup yet").
- **Becoming the commissioner:** when the commissioner is logged in as a team, MFL's menu has "Become
  Commissioner", `logout?L=<league>&BECOME=0000`. As the commissioner, "Become Owner" goes the other
  way, to their own team, with no choice of team: `BECOME=9999` in the menu and `BECOME=<team>` in the
  page's header (the clone, 1 Nov 2026). The job becomes the commissioner with a GET of
  `logout?L=<league>&BECOME=0000`, which answers a 302 setting `MFL_IS_COMMISH`; without that cookie
  the commissioner's pages show no form.
- **The `lineup` import** refuses a past week ("Error(s) submitting lineup: The lineup deadline for
  Adams, Davante LAR WR has passed …"), even for the commissioner. The commissioner's Submit Lineup
  page takes it, and takes players whose games are over while the week goes on: "Week 16 lineup
  SUBMITTED", with "The lineup deadline for Smith, DeVonta PHI WR has passed" as a warning.
  `liveScoring` and `weeklyResults` have the new lineup at once, without a recalculation (the clone,
  26 Dec 2026). In a playoff week `weeklyResults` lists the
  teams without a matchup in `franchise`, beside `matchup`, with their starters.

- **My Watch List** (a member's own): the `myWatchList` export lists it, and the `myWatchList` import
  changes it (`ADD` or `REMOVE`, comma-separated player ids, posted as the owner), answering
  `<status>OK</status>`. The export, with one player: `{"myWatchList":{"player":{"id":"15727"}}}` (seen
  in the clone, 23 Oct 2026); several come as a list, as in other exports.

## Waivers and the message board

- **Blind bid comments** appear only on the logged-in Previously Processed Waivers page
  (`/<season>/processed_waivers?LEAGUE_ID=…&PERIOD=…`), one page per waiver run; the period id is the
  `BBID_WAIVER` transaction's timestamp. A conditional bid lists several players, of which MFL awards
  the first it can. Players without an NFL team show as "FA*". Every logged-in member sees every
  team's requests there, losing bids included; a group shows again for each step MFL took through
  it, its "Player Added" cell naming the claim it was given and "Reason Not Granted" each claim it
  turned down ("Is Not Available": taken; "Cannot Be Dropped Because Is Not On Franchise"; "Player
  Is Locked"). Claims after the one a group was given were never tried. A logged-out request gets
  no waiver table. The page's `select[name=PERIOD]` lists the season's runs, newest first, in a GET
  form. A bid the commissioner voids keeps its "Player Added" here; only its transaction goes.
- **Processing** (MFL's blind bidding help; not yet seen happen): bids league-wide from the highest
  dollar amount down; within a group the first valid claim wins; groups have no priority. A claim
  whose drop is already gone (won by another group) is invalid, so a drop shared by two groups can't
  add a player.
- **Pending claims** (`export?TYPE=pendingWaivers`) are the logged-in owner's own:
  `{"pendingWaivers":{"blindBidWaiverRequest":{"round":"1","addsDrops":"13753_1_16619,13308_1_16152",
  "comments":"1 yearbr/2 years","timestamp":"…"}}}`, one entry per group (a list when there are
  several), claims in priority order (a `MOVE_UP`/`MOVE_DOWN` shows in the next read) as
  `ADD_BID_DROP` (a claim with no drop ends `_0000`), and the comment's line breaks mangled to `br/`. Until the run, each group also shows in `transactions` as
  a `BBID_WAIVER_REQUEST` (`"transaction":"<round>|<claims>"`).
- **The board's pages:** a topic is `options?L=<league>&O=28&TOPIC_ID=<thread id>` (a page that sends the
  browser on to `mb/topic_show.pl?bid=<season><league>&tid=<thread id>`), a new one
  `options?L=<league>&O=28&ACTION=add`. The board's page, `mb/board_show.pl?bid=<season><league>`,
  opens for guests too: a row per topic (Topic, Poster, Posts, Last Post), the latest post first, its
  link `topic_show.pl?bid=…&tid=<thread id>`.
- **Pending trades** (`export?TYPE=pendingTrades`) are the logged-in owner's, both offered and
  received; with none it's an empty `{"pendingTrades":{}}`. `transactions` also lists each offer as a
  `TRADE_PROPOSAL` and each refusal as a `TRADE_REJECTION` (`by_commish` when the commissioner acted
  for a team). A trade made is a `TRADE` (`TRANS_TYPE=TRADE` lists only those, `DAYS=<n>` the last n
  days): `franchise` and `franchise2`, either team first, and what each gave up
  (`franchise1_gave_up`, `franchise2_gave_up`: players and picks, `""` or `","` for nothing). An
  offer withdrawn after one with the same player was accepted is still revoked; MFL's own page
  warns that it's "Potentially Invalid".
- **Message board API** (`messageBoard`, `messageBoardThread`) needs a login and returns nothing for
  2024 and earlier; past seasons' boards are a public archive at `/<season>/options?L=<league>&O=28`.
- **Edited posts** keep their original `postTime` and return the edited text; the API has no edit
  time. The topic page, guests' too, shows the last edit's time after the post's (`<span
  class='warning'><B>Edited</B></span> Sun Oct 25 7:27:31 p.m. CT 2026`), but not for an edit within
  a few minutes of posting: edits half a minute and a minute after got no mark, one at four minutes
  did (the clone, 7 Nov 2026). The edit form (`post_edit.pl`) also deletes; deleting a topic's only
  post removes the topic.
- **The topic page** (`mb/topic_show.pl?bid=<season><league>&tid=<thread>`) has a `div.frm.pst` per
  post, `frm pst new` for one the logged-in member hasn't read (the clone, 7 Nov 2026).
- **The `messageBoard` import** (`SUBJECT` and `BODY` for a new topic, `THREAD` and `BODY` for a
  reply) works as the commissioner too; the post shows "Commissioner" (franchise 0000).

## Forms

Each is an ordinary page form, posted from the logged-in browser.

- **Add/Drop** (`add_drop?L=<league>`), one form posted to `add_drop`:
  - Fields: `L`, `add_pid` and `drop_pid` (hidden, `#add_pid_field_id`, `#drop_pid_field_id`),
    `FORCE_WAIVER` (checkbox), `BBID_AMT`, `ROUND` (a select of existing groups plus the next),
    `COMMENTS` (textarea; a claim added to an existing group has its comment added to the group's
    as a new line), `SUBMIT` (`#add_drop_submit`, "Perform Add/Drop" or "Submit Request"),
    `add_settings` and `PROJSRC`.
  - The player lists are JavaScript data, `playerDatabaseObj["add"]` and `["drop"]`: arrays of
    `Player2` (`id, name, nfl_team, pos, bye_week, sal, inj, roster, pts, opp, pwpts, sort_sal`),
    `pts` the points so far and `pwpts` this week's projection. Names carry flags: `*` dropped
    recently, `!` game started, `#` locked by the global player lock (from the Sunday noon lock to
    the Wednesday night run, and a dropped player until the run after two days), `(R)` rookie. Only
    a free agent with no flag can be added at once.
  - The form opens between the table's rows, so on the page a browser runs its fields belong to it
    without being inside it (`input.form`, not `form.querySelector`). A page only parsed may not give
    them to it: Chromium's `DOMParser` and jsdom leave the form empty, WebKit's doesn't. v2 takes them
    by their place in the page, after the form and before the next (`ui/add-form.js`).
  - `picker.js` draws the rows (`tr#add_<id>`, `tr#drop_<id>`). A click fills the hidden id and the
    "To Add"/"To Drop" cells (`#add_name_field_id`, `#drop_name_field_id`), then
    `picker_locked_check(...)` shows or hides the bid, group and comment rows (`#amt_field_id`,
    `#round_field_id`, `#comments_field_id`) and the `FORCE_WAIVER` row. A pick with any flag,
    `!` included, becomes a blind bid ("Submit Request"), not a refusal; a row already picked is
    unpicked by `picker_select` on it again. The drop list's `!` isn't checked by the page.
  - An add made at once is answered with a page headed "Transaction Completed" ("Acquired <player>")
    and the team's roster.
  - After a blind bid MFL shows Add/Drop again with no message; the claim appears in
    `#waiver_request_list`: Group, Add, Drop, Bid Amount, Action, Time Entered, Comments (one cell
    per group). Its action links write a claim as `ROUND_ADDID_BID_DROPID`:
    `add_drop?L=<league>&F=<team>&MOVE_UP=1_13308_1_16152`, `MOVE_DOWN=…`, `DELETE=…`,
    `COPY_ROUND=1_13753_1_16619_2` (the last part is the target group), and Edit,
    `options?L=<league>&O=255&F=<team>&ROUND=1`. `MOVE_UP`, `MOVE_DOWN` and `DELETE` are plain GETs
    with no confirmation, answered with Add/Drop again. Add/Drop's only `.reportnavigationheader` is
    "Use projections from …", not a refusal.
- **Drop Players** (`options?L=<league>&O=257`), one form posted to `add_drop`: `LEAGUE_ID`,
  `FRANCHISE`, `OPTION=257`, `drop_pid` (a multiple select, filled by "Add To List"), `SUBMIT`
  ("Drop Players"). The roster is JavaScript data, `playerDatabaseObj["picker"]`: `Player2` (`id,
  name, nfl_team, pos, bye_week, sal, inj, roster, pts, projpts, sort_sal`), `roster` `S`, `NS` or
  `IR`, and `!` on the name once his game has started.
- **Edit a claim group** (`options?O=255&ROUND=<n>`), one form posted to `options`:
  `form_name=editwr`, `LEAGUE_ID`, `O=255`, `ROUND`; per claim `amount_<i>` and `drop_<i>` (a select
  of the roster plus "None"); `applyall` (checkbox); `comment` (the group's one comment, its lines
  separated by line breaks); `SAVE` / `CANCEL`. A save is answered with a redirect (HTTP 302).
- **Injured reserve** (`options?L=<league>&O=18`), one form posted to `ir`: `LEAGUE_ID`,
  `FRANCHISE_ID`; per player checkboxes `deactivate<team>` (to IR), `activate<team>` (from IR) and
  `drop<team>`, each valued with the player id, all in one submit ("Perform Injured Reserve", no
  name), so an activation and a drop go together. Two tables, each with the drop box: "Select
  Players To Deactivate/Drop" (active players, with Starter?) and "Select Players To Activate" (IR
  players). Each player is a `launch_player_modal` link with MFL's injury mark after it ("(IR)",
  "(Out)"). MFL refuses ineligible players itself ("Can not be deactivated" in place of a
  checkbox) and puts "Locked" in place of a player's boxes once his game has started.
- **Skin** (Franchise setup › Skin, `csetup?L=<league>&C=SKIN`), a member's own, one form `skin`
  posted to `csetup`: `form_name=skin`, `LEAGUE_ID`, `C=SKIN`, `input_expires` (a token, a Unix time
  about a day ahead), `USE_SKIN` (radios: `0` None, `-1` Commish Choice, the league's skin; `1099` Holiday and
  `1098` Seasons, which change on their own; then about 60 skins, `1024` MFL, `1016` Blue Mesh, `1031`
  Red Steel, …, each with a thumbnail in its folder, `skins17/<folder>/thumbnail.gif`), `SUBMIT`
  ("Save Skin"). The form names no team: MFL saves the skin for whoever is logged in, and answers
  with a page still drawn in the skin before, headed "Skin Selection Saved" (an `h3`); from the
  next page on, on any device the member uses, it's the new one. Saved as Commish Choice, the form
  shows the league's own skin chosen (Neon Blue in the clone), not Commish Choice. The
  commissioner's form (team 0000) has no Commish Choice and shows the league's skin chosen: the
  commissioner's skin is the league's. It's the session's form: after Become Commissioner in one tab,
  the form read from a team's page in another is the commissioner's, and saving it sets the league's
  skin.
- **Trades** (`options?L=<league>&O=05`): "Trades Offered By You", "Trades Offered To You", and a
  "Select Franchise To Trade With" form (`options`, `OPTION=05`, `FRANCHISE` select) that opens the
  proposal page. While the league calendar closes trades (past the deadline) the form is gone, and in
  its place an `h3.warning` reads "Note: Trades Are Not Allowed Now According To Your League
  Calendar", left unclosed.
  - Propose: one form posted to `trade_offer`: `LEAGUE_ID`, `FRANCHISE_ID` (both teams,
    `0001,0002`), `input_expires`, checkboxes `drop<team>` per side, each valued with a player id or
    a future pick (`FP_<owner>_<year>_<round>`, "Year 2027 Round 1 Draft Pick from …"),
    `TRADE_EXPIRES_MONTH`, `_DAY`, `_TIME`, `_YEAR`, `msg`, and `Propose` ("Propose Trade").
  - Respond: per offer, a form posted to `trade_response`: `LEAGUE_ID`, `TRADE_ID`, radio `ACTION`
    (`accept`, `counter_proposal`, `reject`), `COMMENTS`, and "Respond To Trade Offer" (off until a
    choice is made; accept asks to confirm). A counter rejects the offer at once, then opens the
    ordinary proposal page for the two teams (`options?O=05&FRANCHISE=<mine>,<theirs>`) with nothing
    ticked, an empty message and the default expiry.
  - Withdraw: each of the member's offers links "I'd like to revoke this trade offer", a plain GET
    with no confirmation: `trade_response?L=<league>&TRADE_ID=<id>&ACTION=revoke`. The offer row
    shows the date, each side's players and picks, the expiry, a Comments row and "Compare Players".
- **Submit Lineup** (`lineup?L=<league>`): a week picker ("Submit Lineup For Week: 6 | 7 | … 17",
  `lineup?L=…&WEEK=<n>&F=<team>`; this week and later), then one form posted to `lineup`:
  - Hidden `FRANCHISE`, `LEAGUE_ID`, `WEEK`, `FORM=1`, `lineup_expires`, `INITPROJSRC`; a `PROJSRC`
    select (the projection source) that submits the form on change.
  - One `table.report`, a row per active player, grouped by position and alphabetical within it
    ("Beck, Carson ARI QB"), each group's first row headed "Select 1-2 QB:". Per player a checkbox
    `QB<team>` (`RB<team>`, …) valued with the player id, `checked` for a starter; columns for the
    opponent with kickoff, Inj (`O`, `Q`, `I`, presumably IR), Bye, the opponent's average and rank
    against the position, YTD, Avg and Proj points, position rank, % Start and NFL News; last week's
    starters in bold.
  - The checkbox is **disabled** (no name) for a player on a bye or whose game has started, so
    neither can be changed. A starter whose game has started stays checked, and a hidden input of
    the same name and value keeps him in the posted lineup. An Out player can stay checked.
  - A player on a bye shows unchecked, even when the lineup carried over from last week starts him,
    and gets no hidden input. MFL refuses a lineup short at any position ("Error(s) submitting
    lineup: You must select 1 PK (0 selected) / You must select 10 starters (9 selected)"), so a team
    whose only kicker is on a bye can't submit until it adds one. Without a new lineup, last week's
    carries over, the bye player in it.
  - Then `MESSAGE<team>` ("Optional Message"), and `SUBMIT` ("Submit Lineup"; with nothing checked
    it asks to confirm "un-submitting" the lineup). IR players are listed below the table ("you must
    first activate them on the Injured Reserve page").
  - The commissioner (`MFL_IS_COMMISH`) can open a past week, `lineup?L=…&WEEK=<n>&F=<team>`, with
    a box for every player whose game has started too (one on a bye still has none). It saves despite the deadline, answering "Week N lineup SUBMITTED" with a
    warning per player whose deadline passed. Live scoring and the Weekly Results page show the new
    lineup at once; the saved result and standings wait for a recalculation.
  - When the team can't submit one, the page has no form, only MFL's reason in `#withmenus >
    h3.warning`: "You may not set your lineup at this time because The league does not play during
    week 23." (2025's site after the season, Nov 2026).
- **A right taken from the teams** (the commissioner's setting; all of them on 2025's site after the
  season, Dec 2026): each page says "Franchise Owners Do Not Have <right> Rights In This League",
  naming its own right. Injured Reserve ("Injured Reserve"), Trades ("Trading"), Franchise Setup
  ("Franchise Setup") and Home Page Modules ("Home Page Customization") give only that note, as
  `#withmenus > h3.warning`. Add/Drop ("Player Add") keeps its form, with no players listed, and the
  note as a `p.warning` in its table. Drop Players shows its form as ever, and MFL refuses the drop
  itself ("Player Drop"), which v2's Drop shows as the reason.
- **Lineup Details** (`options?O=210&FRANCHISE=<team>&W=<week>`) lists every lineup submitted, a row
  each: week, "(C)" when the commissioner submitted it, the starters ("Addison, Jordan MIN WR", …,
  with notes such as "Reserved … after kickoff" after a `<br>`), comments (the lineup's Optional
  Message) and time. A refused one reads "Lineup Submission Failed: … Error(s) …". It opens for guests.
- **A lineup's Optional Message** (`MESSAGE<team>`, the lineup import's `COMMENTS`) is kept with that
  lineup: Lineup Details shows each one's, and `weeklyResults` has the week's latest as the team's
  `comments`, guests included; `liveScoring` doesn't. MFL's Submit Lineup page fills the box with the
  last message, so a lineup changed there keeps it. A 625-character message was kept whole (the
  clone, 8 Nov 2026).
- **Recalculate Standings** (`csetup?L=<league>&C=RECALC`), a form posted to `csetup`: hidden
  `form_name=recalc`, `LEAGUE_ID`, `C`, `input_expires`; `WEEK`, `SENDMAIL` and `PREVWEEK` (Yes/No);
  `SUBMIT`. It answers with the week's results as it works them out ("Calculating Week 9 Results", each
  team's score) and a link to the report. Weekly results, `weeklyResults`, standings and power rank
  change only once it runs, score adjustments included; the Weekly Results page recalculates on the
  fly, so the two can disagree until then (the clone, Nov 2026).

## Chat

- The Main tab's `#league_chat` module and the chat page (`chat?L=<league>&COUNT=40`) are both drawn
  by `mfl_common.js` from one feed, `fflnetdynamic<season>/<league>_chat.xml`, polled every 5
  seconds (stopping after about 2 hours without posting); they differ only in `displayMessages` (9
  or 40).
- The feed is `<messages>` of `<message>` elements, newest first, carrying `id`, `franchise_id`
  (the sender), `to` (a team or `0000` the commissioner, for a private message; empty for everyone),
  `message` and `posted`. `posted` is text ("Sat Oct 10 8:36:55 p.m. CT 2026"); the `id` starts
  with the post's time in seconds (`1791682615dog683`). It holds the season's messages until
  someone posts `:clear:`.
- **Private messages are in the public feed:** MFL's script just skips those not to or from the
  viewer, so v2 must apply the same filter.
- Posting is a GET from the logged-in browser:
  `chat_save?L=<league>&MESSAGE=<escaped text>&TO_FID=<team, or empty for everyone>`. It can take a few
  seconds to answer, as can a board import; the feed has the message once it does.

## League settings

- **`export?TYPE=league`:** `bbidConditional=Yes`, `maxWaiverRounds=8`, `bbidMinimum=1`,
  `bbidIncrement=1`, `bbidSeasonLimit=999999`, `currentWaiverType=BBID_FCFS`,
  `includeIRWithSalary=100`, `salaryCapAmount=300` (soft), `rosterSize=80`.
- **Trades** (the commissioner's setup): accepted trades process immediately; trades that create
  invalid rosters go through, and that team can't submit a lineup until fixed; a trade with a player
  whose game has kicked off can't be accepted until the week's games end (4 hours after the last
  kickoff, per MFL's help); trade comments aren't shown to everyone; picks are tradable 2 years out,
  rounds 1–5; blind-bid dollars can't be traded; proposals expire after 7 days by default.

## Layout

- **Tabs:** up to 10 custom tabs ("Main" is fixed). MFL's nav bar and dropdown menu can't be changed.
  With Main the only tab, the home page has no tabs at all (no `#homepagetabs`, no `#tabcontent0`),
  only Main's `#homepagecolumns`, so v2 knows the home page by its address. The setup screen
  (commissioner's Home Page Modules) shows a tab for a home page message still placed in it, though
  the home page doesn't.
- **A member's own home page:** the commissioner's tabs are the default, and a member can replace
  them with tabs and modules of their own (any of MFL's, and the commissioner's home page messages),
  which they then get in place of the league's, the commissioner's tab messages gone unless they
  placed them. A message set to appear on all league pages (the header) can't be left out, but can
  be placed in a tab too, so it runs twice on the home page (the commissioner, the clone, 14 Nov 2026).
- **Phones:** the BlueMesh skin hides the nav bar below 54.25em; `fuad.css` brings it back. Wide
  modules already scroll sideways.
- **Leagues on one host** share a browser's storage (the clone and the league are both on `www44`), so
  v2 keeps what it stores per league (`ui/store.js`).
- **The skin** a page is drawn in is its `link#skin`, `skins17/<folder>/<folder>.css` (with
  `link#responsive` from the same folder): the member's own, or the league's.
- **Use Responsive View** (Franchise setup › Customize, `USE_RESPONSIVE_SITE<team>`), when a member
  turns it off, leaves the viewport tag and `link#responsive` out of every page they're served, so a
  phone lays the page out about 980px wide. v2 puts both back (`keepResponsive` in `ui/looks.js`).
- **Full width** (Franchise setup › Customize, `USE_FULL_WIDTH<team>`, Yes/No) marks every page the
  member is served `body.full-width`, which most skins widen the page for. v2's column is
  `--fuad-column` in fuad.css, the window's width under `full-width`. The team sheet's switch saves
  it (`ui/width.js`) by sending back the whole Customize form (`multipart/form-data`, its file
  fields empty, as a browser sends them) with only Full width changed.
- **An iPhone's Request Desktop Website** gets the same pages, viewport tag and all, so Safari keeps
  the phone layout; v2 widens the viewport to 980px there (`keepResponsive`). An iPad is left as is.
- **Time Zone** (Franchise setup › Customize, `TIME_ZONE<team>`: ET, CT, MT, PT, AKT, HT or GMT) is
  the zone MFL's pages write times in for that member, as "Thu Oct 22 12:00:00 a.m. ET 2026"; guests
  get the league's. The exports' times are seconds. v2 shows the times it draws in the league's zone,
  labelled ("11 p.m. CT") only on a device whose clock differs (`zoneLabel`), MFL's text read through
  `mflTime` (`lib/zone.js`); a bid run's `PERIOD` option is its moment in
  seconds. MFL's own content that v2 only restyles (the board's Messages and Search) keeps the
  member's zone, labelled. Lineup's opponent cell ("@KCC Sun 1:00 p.m.") has the kickoff in the
  member's zone too, named only for GMT ("Sun 6:00 p.m. GMT"), so Lineup writes it from
  `nflSchedule` (`withKickoff` in `ui/lineup-model.js`); Add's opponent is the team alone. On the
  clone with ET, PT and GMT set, v2's other screens read the same in each (16 Nov 2026).
- **Responsive View and Full width, live** (the clone, 16 Nov 2026): with Responsive View off, v2's
  pages had the viewport tag and `link#responsive` back and nothing past a phone's width; with Full
  width on, every page was `body.full-width` and v2's column the window's.
- **Printer Friendly Page** (the menu's Help) is the page's own address with `PRINTER=1`. The home
  page's is served plain, with no nav bar, skin or header, so no v2: the home page's modules,
  whatever # it's at (FUAD's Rosters and Standings, logged out, 20 Dec 2026). Any other page keeps
  the menus and the header, with MFL's `printer.css` (`link#default`) for the skin, every link
  carrying `PRINTER=1` and players' names plain links (`player?…&PRINTER=1`), with no pop-up; its own
  Printer Friendly link adds `PRINTER=1` again (Submit Lineup, as 0001, 20 Dec 2026).
- **MFL's app** draws most screens itself, without home page messages, so without this code. A page it
  opens as MFL's web page runs the header as a browser does: the Fantasy Schedule (`options?O=15`),
  whose device rows read `MFLPlatinum` as the browser (0009, iPhone, Nov–Dec 2026).

## GitHub

- Scheduled workflows are disabled after 60 days without repository activity; the daily job
  re-enables itself.
- Chrome asks once before a public site may load from `localhost`, which local previews need.
