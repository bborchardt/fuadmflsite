#!/usr/bin/env python3
"""Check that a change to v2 leaves its screens as they were, asking MFL only for its skin stylesheets.

    uv run --no-project --with playwright python tools/verify/screens.py compare [--base master] [--only add,trades] [--built]
    uv run --no-project --with playwright python tools/verify/screens.py check [--only add,trades] [--built]
    uv run --no-project --with playwright python tools/verify/screens.py record OUT.json [--ref master]

Each screen loads from pages and exports saved from the clone league (tools/verify/screens/; the
repo is public, so new samples need emails, members' contact details and MFL's apiKey removed), with the clock fixed, at phone and desktop widths. From what it first
shows, every kind of control starts a chain (the first two of each: buttons, links within the page,
boxes, fields) of up to six steps, each a kind of control the chain hasn't used yet; SEEDS lead
into each move's review and post first, by kind or by CSS selector. A screen where MFL answers a
move some other way (Mfl's "moves") runs only its SEEDS that make a move: the rest of it is the
plain screen's. Each chain runs from a fresh load. After each step it keeps
the HTML of v2's parts of the page and the moves the page made (POSTs, and GETs naming an ACTION),
which are answered from the saved pages, never sent.

compare  records --base (a git ref, default master) and the working copy (with --built, as Pages
         publishes it: bundled by tools/build.mjs), and lists every step whose HTML or moves differ. A refactor should show none; a visible change shows up as a review list.
         Runs of whitespace count as one space, as the browser draws them, so markup may be reindented.
         It then checks the working copy's outcomes, as check does.
check    records the working copy's screens where MFL answers a move some other way, and lists each
         move whose last step doesn't say what OUTCOMES expects of how MFL answered (or made no move):
         this sees a wrong message that master shares, but not a seed whose first step is gone, which
         compare lists as steps master has and the working copy doesn't.
record   writes one version's record, from the working copy or --ref.

It sees HTML and moves, not CSS: a style change needs its own check. The site menu, team sheet and
header (#fuad-frame) are in the HTML but their controls aren't used. MFL's answer to a move is the
saved page unchanged, so moves end on their unconfirmed path; the *-done screens plant the line a
successful move leaves instead. On the drop-* and ir-* screens MFL keeps the roster their posts
change (Mfl's "moves"): the move lands, MFL's answer fails with the move made or not, MFL refuses it
(or, on IR, makes the moves but refuses the drop), the rosters export lags it or leaves the team out,
or (Drop) MFL can't be reached. On the trades-*, trades-offer-*, propose-* and counter-* screens MFL
keeps the pending trades and rosters that Trades' moves change in the same ways, and an offer can be
gone by the time it's accepted, or a counter's offer sent but the original left open. On the add-*
screens MFL keeps the pending claims and roster that Add's moves change: a bid, a claim removed,
reordered, copied or edited through MFL's edit page (built from the claims kept), and on add-window-*
an add made at once in the free agent window, and its length's board post.
"""
import argparse
import copy
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta
from html import escape
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
SAMPLES = Path(__file__).resolve().parent / "screens"
FONTS = Path(__file__).resolve().parent / "fonts"
HOST = "https://www44.myfantasyleague.com"
LEAGUE = "50965"
# Sunday of week 6, 1:30 p.m. CT: games on, the free agent window and bids still ahead
NOW = "2026-10-18T18:30:00Z"
WIDTHS = {"phone": 390, "desktop": 1280}
PER_KIND = 2
CHAIN = 6
# each worker is a browser, mostly waiting on the page to settle, so up to 16
WORKERS = max(2, min(16, (os.cpu_count() or 4) - 1))

# before the clone's trade deadline (Thu Oct 15), so proposing is open
BEFORE_DEADLINE = "2026-10-13T18:00:00Z"

BACKUPS_ON = 'window.fuadSettings = {extends: "48571", backupStarters: true};'
# name: (url, saved exports to swap in, and "now" where it isn't NOW)
SCREENS = {
    "home": (f"/2026/home/{LEAGUE}", {}),
    # the daily job's last scheduled run three days back: the commissioner's own team is told
    "home-run-late": (f"/2026/home/{LEAGUE}", {"run": "late"}),
    "add": (f"/2026/add_drop?L={LEAGUE}", {}),
    "add-claims": (f"/2026/add_drop?L={LEAGUE}", {"pendingWaivers": "pendingWaivers-claims.json", "page:add_drop": "add_drop-claims.html"}),
    "drop": (f"/2026/options?L={LEAGUE}&O=257", {}),
    "ir": (f"/2026/options?L={LEAGUE}&O=18", {}),
    "trades": (f"/2026/options?L={LEAGUE}&O=05", {"now": BEFORE_DEADLINE}),
    "trades-closed": (f"/2026/options?L={LEAGUE}&O=05", {}),
    # MFL's page once trades are closed: its note in place of the team picker
    "trades-closed-mfl": (f"/2026/options?L={LEAGUE}&O=05", {"page:trades": "trades-O05-closed.html"}),
    "trades-offer": (f"/2026/options?L={LEAGUE}&O=05", {"pendingTrades": "pendingTrades-offer.json", "page:trades": "trades-O05-offer.html", "now": BEFORE_DEADLINE}),
    "propose": (f"/2026/options?L={LEAGUE}&O=05&FRANCHISE=0001,0002", {"now": BEFORE_DEADLINE}),
    # after a move: MFL's answer here is the saved page, unchanged, so a move never succeeds; the
    # line a move leaves for after the reload is planted instead
    "add-done": (f"/2026/add_drop?L={LEAGUE}", {"flash": ("fuad.addFlash", {"done": {"text": "Bid made."}, "error": "Couldn’t bid: a test error.", "highlight": "1:12678"})}),
    "add-warn": (f"/2026/add_drop?L={LEAGUE}", {"flash": ("fuad.addFlash", {"done": {"text": "Bid made, but check its lengths.", "failed": True, "line": "Higbee: 1 year"}})}),
    "drop-done": (f"/2026/options?L={LEAGUE}&O=257", {"flash": ("fuad.dropFlash", {"done": "Tyler Higbee dropped.", "error": "Couldn’t drop: a test error."})}),
    "ir-done": (f"/2026/options?L={LEAGUE}&O=18", {"flash": ("fuad.irFlash", {"done": "Jalen Hurts moved to IR.", "error": "Couldn’t save: a test error."})}),
    "trades-done": (f"/2026/options?L={LEAGUE}&O=05", {"now": BEFORE_DEADLINE, "flash": ("fuad.tradesFlash", {"done": "Offer sent.", "error": "Couldn’t send: a test error.", "note": "A test note."})}),
    # MFL keeping the roster a move changes (Mfl's "moves")
    **{f"{move}-{how}": (f"/2026/options?L={LEAGUE}&O={option}", {"moves": how})
       for move, option in [("drop", "257"), ("ir", "18")] for how in ["lands", "fails", "fails-made", "refuses", "lags"]},
    **{f"ir-{how}": (f"/2026/options?L={LEAGUE}&O=18", {"moves": how}) for how in ["refuses-drop"]},
    **{f"drop-{how}": (f"/2026/options?L={LEAGUE}&O=257", {"moves": how})
       for how in ["lags-twice", "fails-noteam", "fails-made-noteam", "refuses-noteam", "offline"]},
    "lineup": (f"/2026/lineup?L={LEAGUE}", {}),
    # Sunday 11:33 a.m. CT, after the London game's kickoff: a starter whose game has started is locked
    # in (his box disabled, kept by MFL's hidden input), as are Thursday's players
    "lineup-locked": (f"/2026/lineup?L={LEAGUE}", {"page:lineup": "lineup-locked.html", "now": "2026-10-18T16:33:38Z"}),
    # backups on (the backupStarters setting), the team's lineup message giving Lamar Jackson a backup:
    # Sunday 10 a.m. CT, then 12:10 p.m., the pair locked at 11:55
    "lineup-backups": (f"/2026/lineup?L={LEAGUE}", {"settings": BACKUPS_ON, "now": "2026-10-18T15:00:00Z"}),
    "lineup-backups-locked": (f"/2026/lineup?L={LEAGUE}", {"settings": BACKUPS_ON, "now": "2026-10-18T17:10:00Z"}),
    # a season the league has renewed from (its export lists 2027), and one whose championship week is
    # over, MFL refusing a lineup ("…does not play during week 23"): a line in Lineup's place
    # (ui/closed.js), on MFL's page once the facts are read, as a first page has no copy of them yet
    "lineup-renewed": (f"/2026/lineup?L={LEAGUE}", {"renewed": True}),
    "lineup-over": (f"/2026/lineup?L={LEAGUE}", {"now": "2027-01-15T18:00:00Z", "page:lineup": "lineup-refused.html"}),
    # MFL's Printer Friendly Page (FUAD's, as 0001, its league number the clone's): MFL's page as it
    # prints, with nothing of v2's, as it's no page to draw over and has none of the player links
    # Lineup reads
    "lineup-printer": (f"/2026/lineup?L={LEAGUE}&FRANCHISE=0001&PRINTER=1", {"page:lineup": "lineup-printer.html"}),
    # the same on the home page (`#lineup`), drawn from MFL's lineup page fetched there, as a
    # member's Lineup is
    **{f"{name}-here": (f"/2026/home/{LEAGUE}#lineup", swaps) for name, swaps in [
        ("lineup-renewed", {"renewed": True}), ("lineup-over", {"now": "2027-01-15T18:00:00Z", "page:lineup": "lineup-refused.html"}),
        ("lineup", {}), ("lineup-locked", {"page:lineup": "lineup-locked.html", "now": "2026-10-18T16:33:38Z"}),
        ("lineup-backups", {"settings": BACKUPS_ON, "now": "2026-10-18T15:00:00Z"}),
        ("lineup-backups-locked", {"settings": BACKUPS_ON, "now": "2026-10-18T17:10:00Z"})]},
    "scores": (f"/2026/home/{LEAGUE}#league-scores", {}),
    # backups on, at 12:10 p.m. CT, from the team's lineup message: A.J. Brown's pair locked at 11:55,
    # Aaron Rodgers in for Lamar Jackson, Xavier Worthy's pair not locked until 3:20
    "scores-backups": (f"/2026/home/{LEAGUE}#league-scores", {"settings": BACKUPS_ON, "now": "2026-10-18T17:10:00Z", "details": (
        "Week 6: If A.J. Brown is out, start Elic Ayomanor; if Lamar Jackson is out, start Aaron Rodgers; if Xavier Worthy is out, start Tre Harris.",
        "Jackson, Lamar BAL QB, Brown, A.J. NEP WR, Worthy, Xavier KCC WR")}),
    # the same with Xavier Worthy listed as Out before his 3:25 game, so his backup, locked at 11:55, counts
    # in the projections; Rashee Rice too, on a closed card, whose team's backups are read for it
    "scores-backups-out": (f"/2026/home/{LEAGUE}#league-scores", {"settings": BACKUPS_ON, "now": "2026-10-18T17:10:00Z", "injuries": "injuries-out.json", "details": (
        "Week 6: If Xavier Worthy is out, start Elic Ayomanor; if Lamar Jackson is out, start Aaron Rodgers.",
        "Jackson, Lamar BAL QB, Worthy, Xavier KCC WR")}),
    # a first load's reads of one export cut off before MFL answers (a phone's signal dropping), for a
    # moment ("once") or every time ("always"): tried once more (ui/panel.js retryCutOff), the first
    # is drawn and the second says it couldn't load (CUTS: the export, what failing says, what drawn has)
    **{f"{name}-cut-{how}": (path, {**extra, "cut": (name, how)}) for name, path, extra in [
        ("scores", f"/2026/home/{LEAGUE}#league-scores", {}),
        ("standings", f"/2026/home/{LEAGUE}#league-standings", {}),
        ("lineup-backups", f"/2026/lineup?L={LEAGUE}", {"settings": BACKUPS_ON, "now": "2026-10-18T15:00:00Z"})]
       for how in ["once", "always"]},
    "standings": (f"/2026/home/{LEAGUE}#league-standings", {}),
    "power": (f"/2026/home/{LEAGUE}#league-power", {}),
    "winners": (f"/2026/home/{LEAGUE}#league-winners", {}),
    "rosters": (f"/2026/home/{LEAGUE}#rosters-players", {}),
    "rosters-teams": (f"/2026/home/{LEAGUE}#rosters-teams", {}),
    # Players' Stats for WRs, as Back finds it left (ui/kept.js): its columns scroll sideways inside it
    "rosters-stats": (f"/2026/home/{LEAGUE}#rosters-players", {"kept": {"players": {"show": "stats", "positions": ["WR"]}}}),
    # once the league has renewed (its export lists 2027): the season's copy of the values, from March
    "rosters-renewed": (f"/2026/home/{LEAGUE}#rosters-players", {"renewed": True}),
    "rosters-teams-renewed": (f"/2026/home/{LEAGUE}#rosters-teams", {"renewed": True}),
    "rosters-my-team": (f"/2026/home/{LEAGUE}#rosters-my-team", {}),
    "rosters-draft": (f"/2026/home/{LEAGUE}#rosters-draft", {}),
    # the commissioner's posts in a "tanking" topic (lib/tanking.js): two of a team's losses don't count,
    # moving it up the order; one names a week the team won, and a team's reply doesn't count, so
    # neither shows
    "rosters-draft-tanking": (f"/2026/home/{LEAGUE}#rosters-draft", {"messageBoard": "messageBoard-tanking.json", "messageBoardThread": "messageBoardThread-tanking.json"}),
    # a rookie scale set by salary rank (rookieScale.firstPickFromRank), as a test league has it: from
    # the salaries as they stand, there being no snapshots
    "rosters-draft-ranked": (f"/2026/home/{LEAGUE}#rosters-draft", {"settings": 'window.fuadSettings = {extends: "48571", rookieScale: {firstPickFromRank: {QB: 15, RB: 20, WR: 35, TE: 15, PK: 15}}};'}),
    # MFL asking v2 to wait on every export, so each move's screen falls back to MFL's page, which a
    # member must still be able to use; drawn in the league's skin, as MFL's page relies on its
    # responsive stylesheet (IR's rows have a desktop and a phone column, one of them hidden)
    **{f"{move}-fallback": (path, {"waits": True, "skin": "NeonBlue"}) for move, path in [
        ("add", f"/2026/add_drop?L={LEAGUE}"), ("drop", f"/2026/options?L={LEAGUE}&O=257"), ("ir", f"/2026/options?L={LEAGUE}&O=18"),
        ("trades", f"/2026/options?L={LEAGUE}&O=05")]},
    # the message board's pages, which v2 restyles: the capture bookmark's, as team 0001 got them
    **{f"board-{page}": (f"/2026/mb/{page}.pl{query}", {}) for page, query in [
        ("board_show", f"?bid=2026{LEAGUE}"), ("topic_show", f"?bid=2026{LEAGUE}&tid=6755292"), ("post_add", f"?bid=2026{LEAGUE}&pid=23216675"),
        ("topic_add", f"?bid=2026{LEAGUE}"), ("message_list", ""), ("message_add", ""), ("user_options", ""), ("forum_search", "")]},
}

# Paths into a screen's deeper states, as data-act names (one that isn't there is skipped), from which
# a chain continues as from any first control: a move's review and its post sit a few steps in. A
# step can also be (act, value, n): the nth control with that action and data-side or data-answer
# value (-1 the last).
CHEAPEST = [("tick", "give", -1), "next", ("tick", "get", -1), "next"]
SEEDS = {
    "add": [["start", "pick-fa"], ["start", "pick-fa", "pick-drop", "submit"], ["pick-fa"], ["pick-fa", "pick-drop", "submit"]],
    "add-claims": [["edit"], ["copy"], ["start", "pick-fa"], ["pick-fa"], ["pick-fa", "pick-drop"]],
    "propose": [["tick", "next"], CHEAPEST + ["send"], CHEAPEST + ["message", "send"], CHEAPEST + ["hour", "send"]],
    "trades": [["ask", "withdraw"]],
    "trades-offer": [["answer"], ["answer", "comment", "send-answer"], [("answer", "reject", 0), "send-answer"],
                     [("answer", "counter", 0), "comment", "send-answer"]],
    **{f"drop-{how}": [["toggle", "drop"]] for how in ["lands", "fails", "fails-made", "refuses", "lags", "lags-twice", "fails-noteam", "fails-made-noteam", "refuses-noteam", "offline"]},
    # a drop is offered only once a player is activated
    **{f"ir-{how}": [["toIR", "save"], ["activate", "drop", "save"]] for how in ["lands", "fails", "fails-made", "lags", "refuses", "refuses-drop"]},
    # a starting RB benched for one on the bench, then saved: no first-of-each-kind chain gets the
    # lineup back to a full one
    "lineup": [[{"css": '[data-toggle="14085"]'}, {"css": '[data-toggle="17476"]'}, {"css": ".fuad-save"}]],
    "lineup-locked": [[{"css": '[data-toggle="14085"]'}, {"css": '[data-toggle="17476"]'}, {"css": ".fuad-save"}]],
    # Xavier Worthy given a backup and saved; Lamar Jackson's backup started, dropping the pair, and saved
    "lineup-backups": [[{"css": '[data-backup="16620"]'}, {"css": '[data-choose="17512"]'}, {"css": ".fuad-save"}],
                       [{"css": '[data-toggle="17466"]'}, {"css": '[data-toggle="7836"]'}, {"css": ".fuad-save"}]],
    # a box ticked and unticked again, which no first-of-each-kind chain does
    "ir": [["toIR", "save"], ["activate", "save"], ["toIR", "activate", "save"], ["activate", "drop", "save"],
           [("toIR", "", 0), ("toIR", "", 0)], [("activate", "", 0), ("activate", "", 0)]],
}
# MFL keeping the pending trades and rosters that Trades' moves change: each move on the plain
# screens, landing, failing (made or not) or refused; an accepted offer already gone; a withdrawn one
# accepted first; a counter sent
TRADE_SCREENS = ["trades", "trades-offer", "propose"]
for _name in TRADE_SCREENS:
    for _how in ["lands", "fails", "fails-made", "refuses", "lands-unread"]:
        SCREENS[f"{_name}-{_how}"] = (SCREENS[_name][0], {**SCREENS[_name][1], "moves": _how})
        # the seeds that end in a move (a counter opens the proposal page: counter-* has its moves)
        SEEDS[f"{_name}-{_how}"] = [seed for seed in SEEDS[_name] if seed[-1] in ("withdraw", "send", "send-answer")
                                    and not (isinstance(seed[0], tuple) and seed[0][1] == "counter")]
SCREENS["trades-offer-gone"] = (SCREENS["trades-offer"][0], {**SCREENS["trades-offer"][1], "moves": "gone"})
for _name in ["lineup", "lineup-locked", "lineup-backups"]:
    SEEDS[f"{_name}-here"] = SEEDS[_name]
SEEDS["trades-offer-gone"] = [["answer", "send-answer"]]
for _how in ["taken", "taken-lags", "taken-unread", "elsewhere"]:
    SCREENS[f"trades-{_how}"] = (SCREENS["trades"][0], {**SCREENS["trades"][1], "moves": _how})
    SEEDS[f"trades-{_how}"] = SEEDS["trades"]
# the same with an offer of a player for a pick: with none to get, only the league's trades can tell
for _how in ["taken", "taken-unread", "elsewhere"]:
    SCREENS[f"trades-picks-{_how}"] = (SCREENS["trades"][0], {**SCREENS["trades"][1], "moves": _how, "pendingTrades": "pendingTrades-picks.json"})
    SEEDS[f"trades-picks-{_how}"] = SEEDS["trades"]
# MFL keeping the pending claims and roster that Add's moves change, in the same ways (or the claims
# and rosters unread after it): a bid, a claim removed, an add made at once in the free agent window
# (the rosters export lagging it or leaving the team out) and its length's board post; on add-group-*,
# a group of two claims whose drop frees cap, so they can be reordered and copied, and edits.
SCREENS["add-group"] = (SCREENS["add-claims"][0], {**SCREENS["add-claims"][1], "pendingWaivers": "pendingWaivers-group.json"})
SEEDS["add-group"] = [["toggle", "copy"], ["edit", "bid-plus", "submit"]]
SCREENS["add-window"] = (SCREENS["add"][0], {"window": True})
SEEDS["add-window"] = [["pick-fa"], ["pick-fa", "pick-drop", "submit"], ["start", "pick-fa", "pick-drop", "submit"]]
for _how in ["lands", "fails", "fails-made", "refuses", "unread", "offline"]:
    SCREENS[f"add-{_how}"] = (SCREENS["add"][0], {"moves": _how})
    SEEDS[f"add-{_how}"] = [["start", "pick-fa", "pick-drop", "submit"]]
    SCREENS[f"add-claims-{_how}"] = (SCREENS["add-claims"][0], {**SCREENS["add-claims"][1], "moves": _how})
    # an edit changes the length (the claims sample's team can't raise a bid); its copies are all over a
    # limit, so copies run on add-group-*
    SEEDS[f"add-claims-{_how}"] = [["remove"], ["edit", {"css": "[data-act=year]:not([aria-pressed=true])"}, "submit"]]
    SCREENS[f"add-group-{_how}"] = (SCREENS["add-claims"][0], {**SCREENS["add-group"][1], "moves": _how})
    SEEDS[f"add-group-{_how}"] = [["up"], ["down"], ["toggle", "copy"], ["edit", "bid-plus", "submit"]]
for _how in ["lands", "fails", "fails-made", "refuses", "unread", "lands-noteam", "offline", "lags", "board-fails"]:
    SCREENS[f"add-window-{_how}"] = (SCREENS["add"][0], {"window": True, "moves": _how})
    SEEDS[f"add-window-{_how}"] = [["pick-fa", "pick-drop", "submit"], ["start", "pick-fa", "pick-drop", "submit"]]
for _how in ["lands", "fails", "fails-made", "refuses", "then-fails"]:
    SCREENS[f"counter-{_how}"] = (SCREENS["propose"][0] + "#counter-1003", {**SCREENS["trades-offer"][1], "moves": _how})
    SEEDS[f"counter-{_how}"] = [["send"], ["next", "next", "send"]]
# a season the league has renewed from: a line in each move's place (ui/closed.js)
for _move, _path in [("add", f"/2026/add_drop?L={LEAGUE}"), ("drop", f"/2026/options?L={LEAGUE}&O=257"),
                     ("ir", f"/2026/options?L={LEAGUE}&O=18"), ("trades", f"/2026/options?L={LEAGUE}&O=05")]:
    SCREENS[f"{_move}-renewed"] = (_path, {"renewed": True})
# Add, Drop, IR and Trades' list on the home page (`#moves-add`, `#moves-drop`, `#moves-ir`,
# `#moves-trades`), drawn from MFL's page fetched there: each move as on MFL's page, its outcome read
# afresh rather than reloaded (so no planted -done or -warn line). Not -fallback: on the home page checks
# that can't load go to MFL's page, which the -fallback screens are
for _name in [name for name in list(SCREENS) if name.split("-")[0] in ("add", "drop", "ir", "trades") and not name.endswith(("-done", "-warn", "-fallback"))]:
    SCREENS[f"{_name}-here"] = (f"/2026/home/{LEAGUE}#moves-{_name.split('-')[0]}", SCREENS[_name][1])
    if _name in SEEDS:
        SEEDS[f"{_name}-here"] = SEEDS[_name]
# the commissioner having taken a right from the teams: MFL's refusal from 2025's site, fetched on the home
# page, read as that move closed (ui/closed.js). Only there: the saved page's header loads v2 through
# start.js, for 2025's league, so on MFL's own page it wouldn't run here
for _move, _swap in [("add", "page:add_drop"), ("ir", "page:ir"), ("trades", "page:trades")]:
    SCREENS[f"{_move}-no-right-here"] = (f"/2026/home/{LEAGUE}#moves-{_move}", {_swap: f"fixtures/{_move}-refused-2025.html"})
# Trades' proposal and counter on the home page, a page under the list (`#moves-trades/0002`, its counter
# `/counter-1003`), the same steps as on MFL's proposal page
for _name in [name for name in list(SCREENS) if name.split("-")[0] in ("propose", "counter") and not name.endswith(("-done", "-fallback", "-here"))]:
    SCREENS[f"{_name}-here"] = (f"/2026/home/{LEAGUE}#moves-trades/0002{'/counter-1003' if _name.startswith('counter') else ''}", SCREENS[_name][1])
    if _name in SEEDS:
        SEEDS[f"{_name}-here"] = SEEDS[_name]

EXPORTS = {
    "nflSchedule": "nflSchedule-W6.json", "liveScoring": "liveScoring-W6.json", "projectedScores": "projectedScores-W6.json",
    "players": "players.json",
}

# deterministic Math.random
# the clone's settings line, as its header has it; its saved pages are from before
INIT = """
window.fuadSettings = {extends: "48571"};
(() => {
  let seed = 42;
  Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
})();
"""

# v2's parts of the page: its own top-level elements, layers, dialogs and the popup, sorted (layers
# are added as their modules load, in either order)
SNAPSHOT = """() => {
  const roots = [...document.querySelectorAll('[id^="fuad"], .fuad-layer, .fuad-popup, dialog')]
    .filter((el) => !el.parentElement || !el.parentElement.closest('[id^="fuad"], .fuad-layer, .fuad-popup, dialog'));
  const classes = [...document.documentElement.classList].filter((c) => c.startsWith('fuad')).sort().join(' ');
  return `${location.pathname}${location.search}${location.hash}\\n<html class="${classes}">\\n`
    + roots.map((el) => el.outerHTML).sort().join('\\n');
}"""

# The screen's controls in page order, each with a signature (tag, type, data-act, classes...) and
# its index among controls with that signature; the frame's own (#fuad-frame: header, site menu,
# team sheet) are left out, being shared and drawn the same on every screen. While a layer (a popup,
# Add's compose layer) is open, only its controls count: it covers the rest.
CONTROLS_JS = """
const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
const layers = [...document.querySelectorAll('.fuad-layer')].filter((layer) => !layer.hidden && visible(layer));
const roots = layers.length ? layers.slice(-1) : [...document.querySelectorAll('[id^="fuad"], .fuad-layer, .fuad-popup, dialog')];
const controls = [...new Set(roots.flatMap((root) => [...root.querySelectorAll('button, a[href^="#"], [role=tab], input, select, textarea')]))]
  .filter((el) => !el.disabled && el.type !== 'hidden' && visible(el) && !el.closest('#fuad-frame, #fuad-preview'))
  .map((el) => {
    const tag = el.tagName.toLowerCase();
    const kind = tag === 'input' ? (['checkbox', 'radio'].includes(el.type) ? 'check' : 'fill') : tag === 'textarea' ? 'fill' : tag === 'select' ? 'select' : 'click';
    const classes = typeof el.className === 'string' ? el.className.split(' ').filter((c) => c.startsWith('fuad')).sort().join('.') : '';
    const sig = [tag, el.type || '', el.dataset.act || '', el.dataset.view || '', el.dataset.chip || '', el.dataset.side || el.dataset.answer || '', el.getAttribute('role') || '', el.name || '',
      tag === 'a' ? el.getAttribute('href') : '', classes].join('|');
    return {el, kind, sig};
  });
const counts = new Map();
for (const c of controls) { c.index = counts.get(c.sig) || 0; counts.set(c.sig, c.index + 1); }
"""
CONTROLS = "() => {" + CONTROLS_JS + "return controls.map(({kind, sig, index}) => ({kind, sig, index})); }"
# marks the control a step names, found again the same way
FIND = "([sig, index]) => {" + CONTROLS_JS + """
const found = controls.find((c) => c.sig === sig && c.index === index);
if (found) found.el.setAttribute('data-screens-target', '1');
return Boolean(found);
}"""
# the first control a CSS selector matches (a seed's {"css": …} step), as CONTROLS gives it; null
# when none does (not there, hidden, disabled, or under a layer)
CSS_FIND = "(css) => {" + CONTROLS_JS + """
const found = controls.find((c) => c.el.matches(css));
return found ? {kind: found.kind, sig: found.sig, index: found.index} : null;
}"""


BUILT = "built:"


def name_list(choices, what):
    """An argparse type for a comma-separated list of `choices` (`what` names one), so a name not
    among them fails before the run, with the names it could be."""
    def parse(text):
        unknown = [name for name in text.split(",") if name not in choices]
        if unknown:
            raise argparse.ArgumentTypeError(f"no such {what}: {', '.join(repr(name) if not name else name for name in unknown)} ({what}s: {', '.join(choices)})")
        return text
    return parse


def build_working_copy():
    """the working copy as Pages publishes it (tools/build.mjs: v2 bundled), as a ref Site reads"""
    out = tempfile.mkdtemp(prefix="fuad-built-")
    subprocess.run(["node", "tools/build.mjs", out], cwd=REPO, check=True, stdout=subprocess.DEVNULL)
    return BUILT + out


class Site:
    """v2's files from the working copy, a git ref, or a build ("built:DIR")"""

    def __init__(self, ref=None):
        self.ref = ref
        self.cache = {}

    def stored(self, path):
        if self.ref and self.ref.startswith(BUILT):
            local = Path(self.ref[len(BUILT):]) / path
            return local.read_bytes() if local.exists() else None
        if self.ref:
            result = subprocess.run(["git", "show", f"{self.ref}:site/{path}"], cwd=REPO, capture_output=True)
            return result.stdout if result.returncode == 0 else None
        local = REPO / "site" / path
        return local.read_bytes() if local.exists() else None

    def settings_data(self, version):
        """What lib/settings-data.js reads: the version's defaults and each season's file for it
        (settings/<league>/<season>.json naming it, or its <season>.<version>.json copy), or a ref from
        before them, its settings.json"""
        defaults = self.stored(f"{version}/defaults.json")
        if defaults is None:
            settings = self.stored(f"{version}/settings.json")
            return None if settings is None else json.loads(settings)
        if self.ref:
            listing = subprocess.run(["git", "ls-tree", "-r", "--name-only", self.ref, "--", "settings/"], cwd=REPO,
                                     capture_output=True, text=True, check=True).stdout.split()
            read = lambda name: subprocess.run(["git", "show", f"{self.ref}:{name}"], cwd=REPO, capture_output=True, check=True).stdout
        else:
            listing = [str(file.relative_to(REPO)) for file in (REPO / "settings").rglob("*.json")]
            read = lambda name: (REPO / name).read_bytes()
        leagues = {}
        for name in listing:
            match = re.fullmatch(r"settings/(\d+)/(\d{4})\.json", name)
            if not match:
                continue
            values = json.loads(read(name))
            copy = f"settings/{match[1]}/{match[2]}.{version}.json"
            leagues.setdefault(match[1], {})[match[2]] = (
                {k: v for k, v in json.loads(read(copy)).items() if k != "rules"} if copy in listing
                else values if values.pop("rules", None) == version else None)
        return {"defaults": json.loads(defaults), "leagues": leagues}

    def read(self, path):
        if path == "start.js" and not (self.ref and self.ref.startswith(BUILT)):
            # as tools/build.mjs publishes it, with the working copy's seasons
            if path not in self.cache:
                made = subprocess.run(["node", str(REPO / "tools" / "start.mjs")], cwd=REPO, capture_output=True, check=True)
                self.cache[path] = made.stdout
            return self.cache[path]
        if path not in self.cache:
            # a ref from before lib/settings-data.js has the JSON's reader in lib/settings.js
            reader = path.endswith("/lib/settings-data.js") or (
                path.endswith("/lib/settings.js") and self.stored(path[: -len("settings.js")] + "settings-data.js") is None)
            if reader and not (self.ref and self.ref.startswith(BUILT)):
                # as tools/build.mjs publishes it: the data itself, which a browser can't read through Node
                data = self.settings_data(path[: path.rindex("/lib/")])
                if data is not None:
                    self.cache[path] = f"export default {json.dumps(data)};\n".encode()
                    return self.cache[path]
            self.cache[path] = self.stored(path)
        return self.cache[path]


# the board's pages are the capture bookmark's (tests/fixtures/pages/member/), not saved twice
BOARD_PAGES = SAMPLES.parents[2] / "tests" / "fixtures" / "pages" / "member"


# MFL's skins, as skins.py keeps them (git ignores them: they aren't the repo's to publish)
SKINS = SAMPLES.parent / "mfl-skins"


def skin_css(path, folder):
    """MFL's stylesheet at `path` (after /skins17/) in `folder`'s skin, fetched once from MFL if it
    isn't kept yet, as a browser asks for it; never the daily job's registered client name"""
    parts = path.split("/")
    name = parts[-1] if len(parts) == 1 else f"{folder}/{parts[-1].replace(parts[0], folder)}"
    kept = SKINS / name
    if not kept.exists():
        request = urllib.request.Request(f"{HOST}/skins17/{name}", headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=30) as response:
            kept.parent.mkdir(parents=True, exist_ok=True)
            # the harness's workers may fetch the same file at once: none reads another's half-written copy
            part = kept.with_name(f"{kept.name}.{os.getpid()}")
            part.write_bytes(response.read())
            part.replace(kept)
    return kept.read_text()


def sample_path(name):
    # "fixtures/…": a page tests/fixtures holds, MFL's refusals from 2025's site after its season
    if name.startswith("fixtures/"):
        return REPO / "tests" / name
    return BOARD_PAGES / name if name.startswith("mb-") else SAMPLES / name


def as_main(html):
    """a saved page's header with v2 as the default: as the header sets it, or as it did before (MAIN)"""
    return html.replace('default: "v1"', 'default: "v2"').replace('var MAIN = "v1"', 'var MAIN = "v2"')


def sample(name):
    text = sample_path(name).read_text()
    # v2 as the main version, as pages.py has it: the bookmark saved the header as it was
    return as_main(text) if name.startswith("mb-") else text


TEAM = "0001"
# how many times v2 reads the roster to confirm a move, and how far apart
MOVES_JS = (SAMPLES.parent.parent.parent / "site/v2/ui/moves.js").read_text()
READS = int(re.search(r"export const READS = (\d+);", MOVES_JS).group(1))
READ_GAP = int(re.search(r"export const READ_GAP = (\d+);", MOVES_JS).group(1))
# the gaps between those reads pass at once: what's read, not when, decides a move's outcome (Mfl's
# answers count reads), and they'd be a quarter of a run
NO_READ_GAP = f"""(() => {{
  const later = window.setTimeout.bind(window);
  window.setTimeout = (run, ms, ...rest) => later(run, ms === {READ_GAP} ? 0 : ms, ...rest);
}})();
"""
REFUSED = '<html><body><div class="pagebody"><span class="warning">Roster moves are locked for this team.</span></div></body></html>'
# what Add's claim links name, the claim as ROUND_ADD_BID_DROP
CLAIM_LINKS = ("DELETE", "MOVE_UP", "MOVE_DOWN")
ROW = re.compile(r'<tr class="(?:odd|even)tablerow">.*?</tr>', re.S)


class Mfl:
    """Answers the page's requests from the saved samples, and keeps what it posts. With swaps["moves"],
    Drop's and IR's posts change the roster that the rosters export and their pages then show, as MFL
    does: "lands"; "fails" (MFL's answer an error, nothing changed); "fails-made" (an error, the move
    made); "refuses" (a page with MFL's reason, nothing changed); "refuses-drop" (that page, the moves
    made but not the drop); "lags" (made, MFL's answer not the IR page, and the first rosters read after
    it still shows the roster from before); "lags-twice" (the first two reads do); any of these with
    "-noteam" (each rosters read v2 makes to confirm it leaves the team out); "offline" (the post and
    rosters reads don't reach MFL). Trades' moves too: "lands", "fails", "fails-made", "refuses";
    "gone" (an accepted offer removed with no players moved); "then-fails" (the first move lands, those
    after it fail); "lands-unread" (made, MFL's answer its Trades page, the pending trades unread after);
    "taken" (an offer withdrawn, but the other team accepted it first, the league's trades listing it);
    "taken-lags" (the same, the league's trades not listing it yet); "taken-unread" (the same, the
    league's trades unread); "elsewhere" (an offer withdrawn whose players went in another trade
    before). Add's moves too: "lands", "fails",
    "fails-made", "refuses", "lags", "offline", "-noteam"; "unread" (made, the pending claims and
    rosters unread after); "board-fails" (the add made, the
    board post of its length refused). With swaps["window"], no free agent is locked."""

    def runs(self):
        now = datetime.fromisoformat(self.swaps.get("now", NOW).replace("Z", "+00:00"))
        started = now - (timedelta(days=3) if self.swaps.get("run") == "late" else timedelta(hours=1))
        return json.dumps({"total_count": 1, "workflow_runs": [{"event": "schedule", "status": "completed", "conclusion": "success",
                                                                 "created_at": started.strftime("%Y-%m-%dT%H:%M:%SZ")}]})

    def __init__(self, site, swaps):
        self.site = site
        self.swaps = swaps
        self.posts = []
        # each lineup saved with a message, as Lineup Details then lists it
        self.lineups = []
        self.moves = swaps.get("moves")
        self.rosters = json.loads(sample("rosters.json")) if self.moves else None
        # the pending trades, as moves change them, and the league's trades made
        self.trades = None
        self.made = []
        if self.moves:
            pending = json.loads(sample(swaps.get("pendingTrades", "pendingTrades.json")))["pendingTrades"].get("pendingTrade", [])
            self.trades = pending if isinstance(pending, list) else [pending]
        self.stale = None
        # how many rosters reads still get the stale copy
        self.stale_reads = 0
        # rosters reads still to answer without the team, and whether MFL can't be reached
        self.noteam = 0
        self.offline = False
        # the pending claims, as Add's moves change them
        pending = json.loads(sample(swaps.get("pendingWaivers", "pendingWaivers.json")))["pendingWaivers"].get("blindBidWaiverRequest", [])
        self.claims = pending if isinstance(pending, list) else [pending]
        # the exports that can no longer be read
        self.unread = set()
        # when the first read swaps["cut"] cuts off was (time.time())
        self.cut_at = None

    def team(self, rosters=None):
        return next(team for team in (rosters or self.rosters)["rosters"]["franchise"] if team["id"] == TEAM)

    def make(self, route, path, fields):
        """MFL's answer to Drop's or IR's post, the roster changed as the move says"""
        before = copy.deepcopy(self.rosters)
        how = self.moves
        if how == "offline":
            self.offline = True
            return route.abort()
        if how.endswith("-noteam"):
            how = how[:-len("-noteam")]
            self.noteam = READS
        if how not in ("fails", "refuses"):
            team = self.team()
            for player in team["player"]:
                if player["id"] in fields.get(f"deactivate{TEAM}", []):
                    player["status"] = "INJURED_RESERVE"
                if player["id"] in fields.get(f"activate{TEAM}", []):
                    player["status"] = "ROSTER"
            if how != "refuses-drop":
                gone = set(fields.get("drop_pid", []) + fields.get(f"drop{TEAM}", []))
                team["player"] = [player for player in team["player"] if player["id"] not in gone]
        if how in ("fails", "fails-made"):
            return route.fulfill(status=500, body="")
        if how in ("refuses", "refuses-drop"):
            return route.fulfill(content_type="text/html", body=REFUSED)
        if how in ("lags", "lags-twice"):
            # an answer that isn't the IR page, so v2 reads the rosters export, which still has it as it was
            self.stale = before
            self.stale_reads = 2 if how == "lags-twice" else 1
            return route.fulfill(content_type="text/html", body="<html><body><div class=\"pagebody\"></div></body></html>")
        return route.fulfill(content_type="text/html", body=self.ir_page() if path.endswith("/ir") else self.drop_page())

    def trade(self, route, path, fields):
        """MFL's answer to a trade move: an offer sent, answered (accept swaps the players) or withdrawn"""
        how = self.moves
        if how == "then-fails":
            # the first move lands, any after it fails unmade
            how = "lands" if sum(post["url"].split("?")[0].endswith(("/trade_response", "/trade_offer")) for post in self.posts) == 1 else "fails"
        field = lambda name: fields.get(name, [""])[0]
        unread = how == "lands-unread"
        if unread:
            how = "lands"
            self.unread.add("pendingTrades")
        if how not in ("fails", "refuses"):
            if path.endswith("/trade_offer"):
                partner = next(team for team in field("FRANCHISE_ID").split(",") if team != TEAM)
                listed = lambda team: "".join(f"{id_}," for id_ in fields.get(f"drop{team}", []))
                self.trades.append({"trade_id": str(2001 + len(self.posts)), "offeringteam": TEAM, "offeredto": partner,
                                    "will_give_up": listed(TEAM), "will_receive": listed(partner), "comments": field("msg"),
                                    "timestamp": "1792300000", "expires": "1792900000", "description": ""})
            else:
                trade = next((trade for trade in self.trades if trade["trade_id"] == field("TRADE_ID")), None)
                if trade:
                    self.trades.remove(trade)
                if trade and how == "elsewhere":
                    # what it gives went in another trade, to a team this offer isn't to
                    other = next(team for team in ("0009", "0010") if team != trade["offeredto"])
                    self.move_players(TEAM, other, trade["will_give_up"])
                    self.made.append({"type": "TRADE", "timestamp": str(int(trade["timestamp"]) + 60), "franchise": TEAM, "franchise2": other,
                                      "franchise1_gave_up": trade["will_give_up"], "franchise2_gave_up": "FP_%s_2027_2," % other})
                if trade and how.startswith("taken"):
                    if how == "taken":
                        self.made.append({"type": "TRADE", "timestamp": str(int(trade["timestamp"]) + 60), "franchise": trade["offeringteam"],
                                          "franchise2": trade["offeredto"], "franchise1_gave_up": trade["will_give_up"],
                                          "franchise2_gave_up": trade["will_receive"]})
                if trade and (field("ACTION") == "accept" and how != "gone" or how.startswith("taken")):
                    teams = {team["id"]: team for team in self.rosters["rosters"]["franchise"]}
                    for giver, taker, listed in [(trade["offeringteam"], trade["offeredto"], trade["will_give_up"]),
                                                 (trade["offeredto"], trade["offeringteam"], trade["will_receive"])]:
                        ids = [id_ for id_ in listed.split(",") if id_]
                        moved = [player for player in teams[giver]["player"] if player["id"] in ids]
                        teams[giver]["player"] = [player for player in teams[giver]["player"] if player["id"] not in ids]
                        teams[taker]["player"] += moved
        if how in ("fails", "fails-made"):
            return route.fulfill(status=500, body="")
        if how == "refuses":
            return route.fulfill(content_type="text/html", body=REFUSED)
        if unread:
            # MFL's Trades page, whose header warning ("No outstanding trade proposals received") isn't a refusal
            return route.fulfill(content_type="text/html", body=sample("trades-O05.html"))
        return route.fulfill(content_type="text/html", body="<html><body><div class=\"pagebody\"></div></body></html>")

    def move_players(self, giver, taker, listed):
        teams = {team["id"]: team for team in self.rosters["rosters"]["franchise"]}
        ids = [id_ for id_ in listed.split(",") if id_]
        teams[taker]["player"] += [player for player in teams[giver]["player"] if player["id"] in ids]
        teams[giver]["player"] = [player for player in teams[giver]["player"] if player["id"] not in ids]

    def add(self, route, fields):
        """MFL's answer to Add's move: a blind bid joins its group's claims (its comment a line of the
        group's), an add made at once joins the roster, a claim link removes or reorders a claim"""
        before = copy.deepcopy(self.rosters)
        how = self.moves
        field = lambda name: fields.get(name, [""])[0]
        if how == "offline":
            self.offline = True
            return route.abort()
        if how.endswith("-noteam"):
            how = how[:-len("-noteam")]
            self.noteam = READS
        if how == "unread":
            how = "lands"
            self.unread |= {"pendingWaivers", "rosters"}
        if how not in ("fails", "refuses"):
            link = next((key for key in CLAIM_LINKS if key in fields), None)
            if link:
                round_, claim = field(link).split("_", 1)
                group = next((group for group in self.claims if group["round"] == round_), {"addsDrops": ""})
                claims = group["addsDrops"].split(",")
                # a link to a claim no longer there (its bid since changed) changes nothing
                if claim in claims:
                    at = claims.index(claim)
                    if link == "DELETE":
                        claims.pop(at)
                    else:
                        to = max(0, min(len(claims) - 1, at + (-1 if link == "MOVE_UP" else 1)))
                        claims.insert(to, claims.pop(at))
                    group["addsDrops"] = ",".join(claims)
                    self.claims = [group for group in self.claims if group["addsDrops"]]
            elif field("form_name") == "editwr":
                group = next((group for group in self.claims if group["round"] == field("ROUND")), {"addsDrops": ""})
                claims = [claim.split("_") for claim in group["addsDrops"].split(",") if claim]
                group["addsDrops"] = ",".join(f"{add}_{field(f'amount_{at}') or bid}_{field(f'drop_{at}') or drop}" for at, (add, bid, drop) in enumerate(claims))
                group["comments"] = field("comment").replace("\r\n", "\n").replace("\n", "br/")
            elif re.search("request", field("SUBMIT"), re.I):
                claim = f"{field('add_pid')}_{field('BBID_AMT')}_{field('drop_pid') or '0000'}"
                group = next((group for group in self.claims if group["round"] == field("ROUND")), None)
                if group:
                    group["addsDrops"] += f",{claim}"
                    group["comments"] = "br/".join(line for line in [group.get("comments", ""), field("COMMENTS")] if line)
                else:
                    self.claims.append({"round": field("ROUND"), "addsDrops": claim, "comments": field("COMMENTS"), "timestamp": "1792340000"})
            else:
                team = self.team()
                team["player"] = [player for player in team["player"] if player["id"] != field("drop_pid")]
                team["player"].append({"id": field("add_pid"), "status": "ROSTER", "salary": "1", "contractYear": "0"})
        if how in ("fails", "fails-made"):
            return route.fulfill(status=500, body="")
        if how == "refuses":
            return route.fulfill(content_type="text/html", body=REFUSED)
        if how == "lags":
            self.stale = before
            self.stale_reads = 1
        return route.fulfill(content_type="text/html", body=self.add_page())

    def add_page(self):
        """MFL's Add/Drop page; in the free agent window ("window"), no free agent marked locked, so
        MFL's page makes an add at once"""
        html = sample(self.swaps.get("page:add_drop", "add_drop.html"))
        if self.swaps.get("window"):
            html = re.sub(r'(pdb_add\[\d+\] = new Player2 \("\d+","[^"]*?)[#!*]+"', r'\1"', html)
        if self.moves:
            html = re.sub(r'<table id="waiver_request_list".*?</table>', lambda m: self.claims_table(), html, count=1, flags=re.S)
        if self.rosters:
            # a player added is no longer a free agent
            mine = {player["id"] for player in self.team()["player"]}
            html = re.sub(r'\s*pdb_add\[\d+\] = new Player2 \("(\d+)",[^\n]*', lambda m: "" if m.group(1) in mine else m.group(0), html)
            counter = iter(range(10000))
            html = re.sub(r"pdb_add\[\d+\]( = new Player2)", lambda m: f"pdb_add[{next(counter)}]{m.group(1)}", html)
        return html

    def mfl_name(self, player_id):
        """a player as MFL's pages name him ("Fitzgerald, Ryan CAR PK")"""
        if not hasattr(self, "players"):
            self.players = {player["id"]: player for player in json.loads(sample("players.json"))["players"]["player"]}
        player = self.players.get(player_id, {"name": player_id, "team": "", "position": ""})
        return f"{player['name']} {player['team']} {player['position']}"

    def claims_table(self):
        """MFL's table of the team's claims as they stand, with its links: the first claim of a group to
        edit it, each to delete it and to move it within its group"""
        rows = []
        for group in self.claims:
            claims = group["addsDrops"].split(",")
            for at, claim in enumerate(claims):
                add, bid, drop = claim.split("_")
                key = f"{group['round']}_{claim}"
                links = ([f'<a href="options?L={LEAGUE}&O=255&F={TEAM}&ROUND={group["round"]}">Edit</a>'] if at == 0 else [])
                links += [f'<a href="add_drop?L={LEAGUE}&F={TEAM}&MOVE_UP={key}">Move Up</a>'] if at > 0 else []
                links += [f'<a href="add_drop?L={LEAGUE}&F={TEAM}&MOVE_DOWN={key}">Move Down</a>'] if at < len(claims) - 1 else []
                links += [f'<a href="add_drop?L={LEAGUE}&F={TEAM}&DELETE={key}">Delete</a>']
                rows.append(f'<tr class="eventablerow"><td>{group["round"]}</td><td>{self.mfl_name(add)}</td><td>{self.mfl_name(drop) if drop != "0000" else "None"}</td>'
                            f'<td class="points">{bid}</td><td>{" | ".join(links)}</td><td>{group.get("comments", "")}</td></tr>')
        return f'<table id="waiver_request_list" class="report"><tr><th>Group</th><th>Add</th><th>Drop</th><th>Bid Amount</th><th>Action</th><th>Comments</th></tr>{"".join(rows)}</table>'

    def details_page(self):
        """Lineup Details for the week: the team's lineup message giving Lamar Jackson a backup on
        Saturday (the screen's own `details`: its message and starters), then a row for each lineup
        saved since, at the screen's time"""
        message, starters = self.swaps.get("details", ("Week 6: If Lamar Jackson is out, start Carson Beck.", "Jackson, Lamar BAL QB"))
        rows = [(message, "Sat Oct 17 7:54:58 p.m. CT 2026")]
        rows += [(message, mfl_time(self.swaps.get("now", NOW))) for message in self.lineups]
        cells = "".join(f'<tr class="oddtablerow"><td class="week">6</td><td></td><td>{starters}</td><td>{escape(message)}</td><td>{at}</td></tr>'
                        for message, at in rows)
        return ('<html><body><table class="report"><tr><th>Week</th><th>Commish?</th><th>Starters</th><th>Comments</th>'
                f'<th>Date/Time Lineup Submitted</th></tr>{cells}</table></body></html>')

    def edit_page(self, round_):
        """MFL's page to edit a group (a reduced copy of the clone's, O=255): a row per claim, with its
        bid and a choice of drop from the roster, and the group's one comment"""
        group = next((group for group in self.claims if group["round"] == round_), None)
        if not group:
            return "<html><body><div class=\"pagebody\"></div></body></html>"
        roster = [player["id"] for player in self.team(self.rosters or json.loads(sample("rosters.json")))["player"]]
        rows = []
        for at, claim in enumerate(group["addsDrops"].split(",")):
            add, bid, drop = claim.split("_")
            options = "".join(f'<option value="{id_}"{" selected" if id_ == drop else ""}>{"None" if id_ == "0000" else self.mfl_name(id_)}</option>' for id_ in ["0000", *roster])
            rows.append(f'<tr class="eventablerow" id="row_amount_{at}"><td>{self.mfl_name(add)}</td><td></td><td><input type="text" name="amount_{at}" id="amount_{at}" value="{bid}" />'
                        f'<select size="1" name="drop_{at}" id="drop_{at}">{options}</select></td><td></td></tr>\n')
        comment = re.sub(r"\s*(?:<br\s*/?>|br/)\s*", "\n", group.get("comments", ""))
        return sample("edit-O255.html").replace("{round}", round_).replace("{rows}", "".join(rows)).replace("{comment}", comment)

    def drop_page(self):
        """MFL's Drop Players page as the roster now stands: a dropped player's entry gone"""
        html = sample("drop-O257.html")
        kept = {player["id"] for player in self.team()["player"]}
        html = re.sub(r'\s*pdb_picker\[\d+\] = new Player2 \("(\d+)",[^\n]*', lambda m: m.group(0) if m.group(1) in kept else "", html)
        counter = iter(range(1000))
        return re.sub(r"pdb_picker\[\d+\]( = new Player2)", lambda m: f"pdb_picker[{next(counter)}]{m.group(1)}", html)

    def ir_page(self):
        """MFL's Injured Reserve page as the roster now stands: a player moved to IR under Activate, one
        activated under Deactivate, a dropped one gone"""
        html = sample("ir-O18.html")
        statuses = {player["id"]: player["status"] for player in self.team()["player"]}
        head, rest = html.split("Select Players To Activate", 1)
        form_at = head.index('name="FRANCHISE_ID"')
        pre, head = head[:form_at], head[form_at:]
        player = lambda row: re.search(r"launch_player_modal\('\d+','(\d+)'\)", row)
        active_rows = {player(row).group(1): row for row in ROW.findall(head) if player(row)}
        form_end = rest.index("</form>")
        rest, post = rest[:form_end], rest[form_end:]
        ir_rows = {player(row).group(1): row for row in ROW.findall(rest) if player(row)}
        link = lambda row: re.search(r"<td><a .*?</a>[^<]*(?:<span[^>]*>[^<]*</span>\)?)?", row).group(0)
        as_ir = lambda row, id_: (f'<tr class="oddtablerow"><td class="inputfield"><input type="checkbox" name="activate{TEAM}" value="{id_}"/></td>'
                                  f'<td class="inputfield dropplayer"><input type="checkbox" name="drop{TEAM}" value="{id_}"/></td>{link(row)}</tr>')
        as_active = lambda row, id_: (f'<tr class="oddtablerow"><td class="inputfield"><span class="warning">Can not be deactivated</span></td>'
                                      f'<td class="inputfield dropplayer"><input type="checkbox" name="drop{TEAM}" value="{id_}"/></td>{link(row)}<td align="center">No</td></tr>')
        new_active = [row for id_, row in active_rows.items() if statuses.get(id_) == "ROSTER"] + [as_active(row, id_) for id_, row in ir_rows.items() if statuses.get(id_) == "ROSTER"]
        new_ir = [row for id_, row in ir_rows.items() if statuses.get(id_) == "INJURED_RESERVE"] + [as_ir(row, id_) for id_, row in active_rows.items() if statuses.get(id_) == "INJURED_RESERVE"]

        def swap(part, rows):
            found = ROW.findall(part)
            return part[:part.index(found[0])] + "\n".join(rows) + part[part.rindex(found[-1]) + len(found[-1]):]
        return pre + swap(head, new_active) + "Select Players To Activate" + swap(rest, new_ir) + post

    def page_for(self, path, query):
        option = query.get("O", [""])[0]
        if "/home/" in path:
            return "home.html"
        if path.endswith("/add_drop"):
            return self.swaps.get("page:add_drop", "add_drop.html")
        if path.endswith("/lineup"):
            return self.swaps.get("page:lineup", "lineup.html")
        if path.endswith("/player"):
            return "player.html"
        if "/mb/" in path and path.endswith(".pl"):
            return f"mb-{path.rsplit('/', 1)[1][:-3]}.html"
        if path.endswith("/ajax_ls"):
            return "ajax_ls.html"
        if path.endswith("/options"):
            if option == "257":
                return "drop-O257.html"
            if option == "18":
                return self.swaps.get("page:ir", "ir-O18.html")
            if option == "05":
                return "trade-propose-0002.html" if "FRANCHISE" in query else self.swaps.get("page:trades", "trades-O05.html")
            if option == "101":
                return "power-O101.html"
            if option == "194":
                return "champions-O194.html"
            if option == "208":
                return "career-O208.html"
            if option == "171":
                return f"series-O171-{query.get('FID', [''])[0]}.html"
        return None

    def export(self, query):
        kind = query.get("TYPE", [""])[0]
        week = query.get("W", [""])[0]
        if kind == "pendingWaivers" and self.moves:
            return json.dumps({"pendingWaivers": {"blindBidWaiverRequest": self.claims} if self.claims else {}})
        if kind == "pendingTrades" and self.moves:
            # MFL's shape with none left
            return json.dumps({"pendingTrades": {"pendingTrade": self.trades} if self.trades else {}})
        if kind == "transactions" and query.get("TRANS_TYPE") == ["TRADE"] and self.moves:
            return json.dumps({"transactions": {"transaction": self.made} if self.made else {}})
        if kind == "league" and self.swaps.get("renewed"):
            league = json.loads(sample("league.json"))
            league["league"]["history"] = {"league": [league["league"]["history"]["league"], {"year": "2027", "url": f"https://www44.myfantasyleague.com/2027/home/{LEAGUE}"}]}
            return json.dumps(league)
        if kind in self.swaps:
            return sample(self.swaps[kind])
        if kind == "rosters" and self.noteam:
            self.noteam -= 1
            rosters = copy.deepcopy(self.rosters)
            rosters["rosters"]["franchise"] = [team for team in rosters["rosters"]["franchise"] if team["id"] != TEAM]
            return json.dumps(rosters)
        if kind == "rosters" and self.moves:
            if self.stale_reads:
                self.stale_reads -= 1
                return json.dumps(self.stale)
            return json.dumps(self.rosters)
        if kind == "weeklyResults":
            name = "weeklyResults-YTD.json" if week == "YTD" else "weeklyResults-W5.json"
        elif kind == "playerScores":
            name = "playerScores-YTD.json"
        elif kind == "myWatchList":
            free = json.loads(sample("freeAgents.json"))["freeAgents"]["leagueUnit"]["player"][:2]
            return json.dumps({"myWatchList": {"player": [{"id": player["id"]} for player in free]}})
        else:
            name = EXPORTS.get(kind, f"{kind}.json")
        return sample(name) if (SAMPLES / name).exists() else json.dumps({"error": {"$t": "not saved"}})

    def handle(self, route):
        request = route.request
        url = urlparse(request.url)
        query = parse_qs(url.query)
        if url.netloc == "bborchardt.github.io":
            # the NFL data hub's files saved here (nfl-data/; the values a sample written by its job's
            # code for this league's players, the usage stats four players' from a run of its job), as
            # its Pages serves them to MFL's pages
            if url.path.startswith("/fuad-nfl-data/"):
                hub = SAMPLES / "nfl-data" / url.path[len("/fuad-nfl-data/"):]
                if not hub.is_file():
                    return route.fulfill(status=404, body="", headers={"access-control-allow-origin": "*"})
                return route.fulfill(body=hub.read_text(), content_type="application/json", headers={"access-control-allow-origin": "*"})
            # the league's copy of the values for a season it has renewed from (jobs/values-copy.mjs): the
            # hub's sample, as kept in March
            if self.swaps.get("renewed") and url.path == "/fuad-league/data/values-2026-sf-half-tep-v1.json":
                copy = json.loads((SAMPLES / "nfl-data" / "values" / "v1" / "sf-half-tep.json").read_text())
                copy["asked"] = copy["redraftAsked"] = "2027-03-11T08:10:00.000Z"
                return route.fulfill(body=json.dumps(copy), content_type="application/json", headers={"access-control-allow-origin": "*"})
            path = url.path.replace("/fuadmflsite/", "", 1)
            if path.startswith("data/"):
                return route.fulfill(status=404, body="")
            body = self.site.read(path)
            if body is None:
                return route.fulfill(status=404, body="")
            return route.fulfill(body=body, content_type="text/css" if path.endswith(".css") else "text/javascript")
        # Barlow, as Google Fonts serves it (fonts/README.md)
        if url.netloc == "fonts.googleapis.com":
            return route.fulfill(body=(FONTS / "barlow.css").read_text(), content_type="text/css")
        if url.netloc == "fonts.gstatic.com":
            font = FONTS / url.path.rsplit("/", 1)[-1]
            return route.fulfill(body=font.read_bytes(), content_type="font/woff2") if font.exists() else route.fulfill(status=404, body="")
        # GitHub's list of the daily job's scheduled runs, which the commissioner's Home asks for: the
        # last an hour before the screen's "now", or with swaps["run"] "late", three days before
        if url.netloc == "api.github.com" and url.path.endswith("/actions/workflows/daily.yml/runs"):
            return route.fulfill(content_type="application/json", headers={"access-control-allow-origin": "*"}, body=self.runs())
        if not url.netloc.endswith("myfantasyleague.com"):
            return route.abort()
        # a move: a POST, or a GET naming an ACTION (withdrawing an offer by its revoke link) or a claim
        # to remove or reorder (Add's claim links)
        move = request.method == "POST" or any(key in query for key in ("ACTION", *CLAIM_LINKS))
        if move:
            body = request.post_data or url.query
            fields = sorted(parse_qs(body, keep_blank_values=True).items()) if "=" in body else body
            self.posts.append({"method": request.method, "url": f"{url.path}?{url.query}" if url.query else url.path, "body": fields})
            if self.moves and url.path.endswith("/add_drop") and (query.keys() & set(CLAIM_LINKS) or "add_pid=" in body and parse_qs(body).get("add_pid")):
                return self.add(route, query if request.method == "GET" else parse_qs(body, keep_blank_values=True))
            if self.moves and url.path.endswith("/options") and "form_name=editwr" in body:
                return self.add(route, parse_qs(body, keep_blank_values=True))
            if self.moves and request.method == "POST" and url.path.endswith(("/add_drop", "/ir")):
                return self.make(route, url.path, parse_qs(body, keep_blank_values=True))
            if self.moves and url.path.endswith(("/trade_response", "/trade_offer")):
                return self.trade(route, url.path, parse_qs(body, keep_blank_values=True))
            if url.path.endswith("/lineup"):
                message = next((values[0] for name, values in parse_qs(body, keep_blank_values=True).items() if name.startswith("MESSAGE")), "")
                self.lineups.append(message)
            if url.path.endswith("/import"):
                if self.moves == "board-fails" and query.get("TYPE") == ["messageBoard"]:
                    return route.fulfill(content_type="text/xml", body="<error>Posting is closed.</error>")
                return route.fulfill(content_type="text/xml", body="<status>OK</status>")
            name = self.page_for(url.path, query)
            return route.fulfill(content_type="text/html", body=sample(name) if name else "<html><body></body></html>")
        if self.swaps.get("skin") and "/skins17/" in url.path and url.path.endswith(".css"):
            return route.fulfill(content_type="text/css", body=skin_css(url.path.split("/skins17/", 1)[1], self.swaps["skin"]))
        if url.path.endswith("/export"):
            # MFL asking v2 to wait on every export: Moves' screens fall back to MFL's own page
            if self.swaps.get("waits"):
                return route.fulfill(status=429, body="")
            if "cut" in self.swaps and query.get("TYPE") == [CUTS[self.swaps["cut"][0]][0]]:
                # "once": every read in the 2 s from the first, so the retry 3 s on is answered
                if self.swaps["cut"][1] == "always" or self.cut_at is None or time.time() - self.cut_at < 2:
                    self.cut_at = self.cut_at or time.time()
                    return route.abort()
            trades_made = query.get("TYPE") == ["transactions"] and query.get("TRANS_TYPE") == ["TRADE"]
            if (self.offline and query.get("TYPE") == ["rosters"] or query.get("TYPE", [""])[0] in self.unread
                    or trades_made and self.moves == "taken-unread"):
                return route.abort()
            return route.fulfill(content_type="application/json", body=self.export(query))
        if "/fflnetdynamic" in url.path:
            name = url.path.rsplit("/", 1)[1]
            if (SAMPLES / name).exists():
                return route.fulfill(content_type="text/plain", body=sample(name))
            if name.endswith(".xml"):
                return route.fulfill(content_type="text/xml", body="<messages></messages>")
            return route.fulfill(status=404, body="")
        if url.path.endswith("/options") and query.get("O") == ["210"]:
            return route.fulfill(content_type="text/html", body=self.details_page())
        if url.path.endswith("/options") and query.get("O") == ["255"]:
            return route.fulfill(content_type="text/html", body=self.edit_page(query.get("ROUND", [""])[0]))
        if self.moves and url.path.endswith("/options") and query.get("O") in (["257"], ["18"]):
            return route.fulfill(content_type="text/html", body=self.drop_page() if query["O"] == ["257"] else self.ir_page())
        name = self.page_for(url.path, query)
        if name and sample_path(name).exists():
            return route.fulfill(content_type="text/html", body=self.add_page() if url.path.endswith("/add_drop") else sample(name))
        # MFL's own scripts the pages need (picker.js, mfl_common.js)
        if url.path.endswith(".js") and (SAMPLES / url.path.rsplit("/", 1)[1]).exists():
            return route.fulfill(body=sample(url.path.rsplit("/", 1)[1]), content_type="text/javascript")
        if url.path.endswith((".js", ".css")):
            return route.fulfill(body="", content_type="text/javascript" if url.path.endswith(".js") else "text/css")
        return route.fulfill(status=404, body="")


def mfl_time(iso):
    """an ISO time as MFL's pages write it in Central time (CDT before November)"""
    at = datetime.fromisoformat(iso.replace("Z", "+00:00")) - timedelta(hours=5)
    return f"{at:%a %b} {at.day} {at.hour % 12 or 12}:{at:%M:%S} {'a.m.' if at.hour < 12 else 'p.m.'} CT {at.year}"


def ev(page, script, arg=None):
    """page.evaluate, again after a reload a step caused (a move reloads MFL's page)"""
    for attempt in range(20):
        try:
            return page.evaluate(script, arg)
        except Exception as error:
            if "context was destroyed" not in str(error) and "navigat" not in str(error):
                raise
            page.wait_for_timeout(200)
            try:
                page.wait_for_load_state("load", timeout=5000)
            except Exception:
                pass
    return page.evaluate(script, arg)


def settle(page, timeout=15.0):
    """v2's parts once they've stopped changing for 0.3 s (compared by a hash, the HTML being large)
    and no move or load is under way: a button saying "Saving…" may wait on MFL with nothing
    changing, as may a panel's placeholders (aria-busy). A font still loading counts as a load: a
    browser fetches a weight only once text first needs it, so the fonts v2's views use come after
    the page's load event, and one a turn needs after that (IR's phone layout, Barlow 500), each
    drawn in another font until it lands. The layout forced first starts any such fetch."""
    last, since, start = None, time.time(), time.time()
    while time.time() - start < timeout:
        now = ev(page, f"() => {{ document.documentElement.getBoundingClientRect(); const s = ({SNAPSHOT})(); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (/[A-Z][a-z]+ing…\\s*<|aria-busy=\"true\"/.test(s) || document.fonts.status === 'loading' ? 'busy:' : '') + h + ':' + s.length; }}")
        if now != last:
            last, since = now, time.time()
        elif time.time() - since >= 0.3 and not now.startswith("busy:"):
            break
        page.wait_for_timeout(50)
    return ev(page, SNAPSHOT)


def act(page, step):
    kind, sig, index = step["kind"], step["sig"], step["index"]
    if not ev(page, FIND, [sig, index]):
        return False
    target = page.locator("[data-screens-target]")
    try:
        if kind == "fill":
            target.fill("2 years" if (target.get_attribute("type") or "text") == "text" else "3", timeout=1000)
            # a screen may redraw on input, replacing the field: change goes to it only if it's still there
            ev(page, "() => { const el = document.querySelector('[data-screens-target]'); if (el) el.dispatchEvent(new Event('change', {bubbles: true})); }")
        elif kind == "select":
            values = target.evaluate("(el) => [...el.options].map((o) => o.value)")
            target.select_option(values[1] if len(values) > 1 else values[0], timeout=1000)
        else:
            target.click(timeout=1000)
    except Exception:
        return False
    finally:
        ev(page, "() => document.querySelectorAll('[data-screens-target]').forEach((el) => el.removeAttribute('data-screens-target'))")
    return True


def priority(control):
    """a chain's next step: the screen's own actions first, then other buttons and links, fields last
    (a search typed early empties the lists the rest would use); page order within each"""
    act_name = control["sig"].split("|")[2]
    return 0 if act_name and control["kind"] == "click" else 1 if control["kind"] in ("click", "check") else 2


def open_screen(browser, site, name, width):
    url, swaps = SCREENS[name]
    mfl = Mfl(site, swaps)
    context = browser.new_context(viewport={"width": WIDTHS[width], "height": 1000}, timezone_id="America/Los_Angeles")
    context.clock.set_fixed_time(swaps.get("now", NOW))
    context.add_init_script(INIT.replace('window.fuadSettings = {extends: "48571"};', swaps.get("settings", 'window.fuadSettings = {extends: "48571"};')))
    context.add_init_script(NO_READ_GAP)
    if "kept" in swaps:
        # a view's state as ui/kept.js keeps it in the history entry, which Back finds; the site's page
        # only, as Firefox's page crashes on the blank one before it
        context.add_init_script(f"if (location.protocol.startsWith('http')) history.replaceState({{fuadKept: {json.dumps(swaps['kept'])}}}, '');")
    if "flash" in swaps:
        # once per chain: a reload a step causes leaves storage as the page left it
        key, value = swaps["flash"]
        context.add_init_script(f"""if (!sessionStorage.getItem('screens.planted')) {{
            sessionStorage.setItem('screens.planted', '1'); sessionStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(value))}); }}""")
    context.route("**/*", mfl.handle)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(HOST + url)
    return context, page, mfl, errors


def explore(job):
    """One screen at one width, for one version (`ref` None: the working copy): what it first shows,
    then from each of its controls (the first PER_KIND of each kind) a chain of up to CHAIN steps in
    one page, each step a kind of control the chain hasn't used yet, by `priority`."""
    ref, name, width = job
    site = Site(ref)
    # a screen where MFL keeps what moves change is there for its moves: only its seeds run
    seeds_only = "moves" in SCREENS[name][1] or "cut" in SCREENS[name][1]
    out = {}
    start = time.time()
    label = lambda path: f"{name} {width} " + " > ".join(f"{s['sig']}#{s['index']}" for s in path)
    with sync_playwright() as p:
        # every request is answered by the route; this stops the connections Chromium opens itself
        # (a page's preconnect links) from reaching anything
        browser = p.chromium.launch(headless=True, args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        context, page, mfl, errors = open_screen(browser, site, name, width)
        html = settle(page)
        if "cut" in SCREENS[name][1]:
            # past the retry, which a part loading quietly (Lineup's backups) doesn't show it waits on
            page.wait_for_timeout(4000)
            html = settle(page)
        out[label([])] = {"html": html, "posts": [], "errors": list(errors)}
        firsts = [] if seeds_only else [c for c in ev(page, CONTROLS) if c["index"] < PER_KIND]
        context.close()
        for seed in SEEDS.get(name, []) + [[first] for first in firsts]:
            context, page, mfl, errors = open_screen(browser, site, name, width)
            settle(page)
            path, used = [], set()
            for wanted in seed:
                if isinstance(wanted, dict) and "css" in wanted:
                    wanted = ev(page, CSS_FIND, wanted["css"])
                elif isinstance(wanted, tuple):
                    act_name, side, n = wanted
                    named = [c for c in ev(page, CONTROLS) if c["sig"].split("|")[2] == act_name and c["sig"].split("|")[5] == side]
                    wanted = named[n] if named else None
                elif isinstance(wanted, str):
                    # the first with that action whose kind the path hasn't used, else one it hasn't
                    # used, else the first (a step's Next is the same control on the next screen)
                    taken = {(s["sig"], s["index"]) for s in path}
                    named = [c for c in ev(page, CONTROLS) if c["sig"].split("|")[2] == wanted]
                    wanted = next((c for c in named if c["sig"] not in used),
                                  next((c for c in named if (c["sig"], c["index"]) not in taken), named[0] if named else None))
                if wanted and act(page, wanted):
                    path.append(wanted)
                    used.add(wanted["sig"])
                    out[label(path)] = {"html": settle(page), "posts": list(mfl.posts), "errors": list(errors)}
                elif not path and isinstance(seed[0], dict) and "sig" in seed[0]:
                    out[label([wanted])] = {"html": None, "posts": [], "errors": list(errors)}
            limit = len(path) + (0 if seeds_only else CHAIN - 1)
            step = next((c for c in sorted(ev(page, CONTROLS), key=priority) if c["sig"] not in used), None) if path else None
            while step and len(path) < limit:
                used.add(step["sig"])
                if act(page, step):
                    path.append(step)
                    out[label(path)] = {"html": settle(page), "posts": list(mfl.posts), "errors": list(errors)}
                elif not path:
                    out[label([step])] = {"html": None, "posts": [], "errors": list(errors)}
                    break
                step = next((c for c in sorted(ev(page, CONTROLS), key=priority) if c["sig"] not in used), None)
            context.close()
        browser.close()
    return job, out, time.time() - start


def record(refs, only=None):
    """{ref: {step: result}} for each ref, every screen and width, in parallel"""
    jobs = [(ref, name, width) for ref in refs for name in SCREENS if not only or name in only for width in WIDTHS]
    # the longest first (fully explored, desktop), so none is left running alone at the end
    jobs.sort(key=lambda job: ("moves" in SCREENS[job[1]][1], job[2] != "desktop"))
    found = {ref: {} for ref in refs}
    with ProcessPoolExecutor(WORKERS) as pool:
        for (ref, name, width), out, seconds in pool.map(explore, jobs):
            found[ref].update(out)
            print(f"{ref or 'working copy'}: {name} {width}, {len(out)} steps, {seconds:.0f}s", flush=True)
    return found


# as the browser draws it: a run of whitespace is one space (v2 has no <pre>)
def drawn(html):
    return re.sub(r"\s+", " ", html or "")


def compare(base, head):
    differ = 0
    for key in sorted(set(base) | set(head)):
        a, b = base.get(key), head.get(key)
        if a is None or b is None:
            differ += 1
            print(f"\n## {key}: only in {'head' if a is None else 'base'}")
            continue
        for part in ["html", "posts", "errors"]:
            if (drawn(a[part]) != drawn(b[part])) if part == "html" else a[part] != b[part]:
                differ += 1
                print(f"\n## {key}: {part} differs")
                left = a[part] if isinstance(a[part], str) else json.dumps(a[part], indent=1)
                right = b[part] if isinstance(b[part], str) else json.dumps(b[part], indent=1)
                left = re.sub(r">\s*<", ">\n<", left or "").splitlines()
                right = re.sub(r">\s*<", ">\n<", right or "").splitlines()
                print("\n".join(list(difflib.unified_diff(left, right, "base", "head", n=1, lineterm=""))[:40]))
    errors = sorted({e for r in head.values() for e in r["errors"]})
    print(f"\n{len(head)} steps, {differ} differences" + (f"; page errors in head: {errors}" if errors else ""))
    return differ


# The *-cut-* screens' first loads: the export cut off, what failing says, and a class drawn has
CUTS = {
    "scores": ("liveScoring", "Couldn’t load scores.", "fuad-cards"),
    "standings": ("leagueStandings", "Couldn’t load standings.", "fuad-standings"),
    "lineup-backups": ("nflSchedule", "Backups couldn’t be read.", "fuad-backup"),
}

# What a move's screen says once MFL has answered, by how MFL answers it (Mfl's "moves"): a pattern
# the move's lines (alerts and status lines, joined by " | ") must match in full. A move MFL made
# says so, or nothing (a bid is shown highlighted); one it didn't make says why, or to try again;
# one whose result can't be read says so, with no reason guessed.
FAILED = r"Couldn’t [^:]+\. Reload the page and try again\."
LOCKED = r"Couldn’t .+: Roster moves are locked for this team\."
UNCHECKED = r"Move sent, but couldn’t be confirmed\. (?:Reload the page to check your (?:roster|bids|trades)\.|Review current trades below\.)"
MADE = r"(?!.*[Cc]ouldn’t).*"
OUTCOMES = {
    "lands": MADE, "fails-made": MADE, "lags": MADE, "lags-twice": MADE,
    "fails": FAILED, "refuses": LOCKED, "unread": UNCHECKED, "lands-unread": UNCHECKED,
    # Drop's and the window add's confirming reads don't reach MFL either; a claim's do
    "offline": f"{FAILED}|{UNCHECKED}",
    "gone": r"Couldn’t accept the offer from .+: it’s no longer open\.",
    "taken": r"Couldn’t withdraw your offer to .+: they accepted it first\.",
    "taken-lags": r"Couldn’t withdraw your offer to .+: they accepted it first\.",
    "taken-unread": r"Couldn’t withdraw your offer to .+: they accepted it first\.",
    "elsewhere": r"Offer to .+ withdrawn\.?",
    "then-fails": r"Counter sent to .+ \| Your counter was sent, but this offer is still open\.",
    "refuses-drop": r"Saved: [^|]+(?: \| Couldn’t drop .+: Roster moves are locked for this team\.)?",
    "board-fails": r".+ added\b.* Couldn’t post the length “.+”; it’s due within the hour\.",
}
MOVE_URL = re.compile(r"/(?:add_drop|ir|trade_offer|trade_response|options|lineup|import)(?:\?|$)")


def outcome(html):
    """a step's alert and status lines, joined by " | " """
    html = re.sub(r"<svg.*?</svg>", "", html or "", flags=re.S)
    lines = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", line)).strip()
             for line in re.findall(r'role="(?:status|alert)"[^>]*>(.*?)</(?:p|div|span)>', html, re.S)]
    # Add's standing line about the bids as a whole isn't a move's
    return " | ".join(line for line in lines if line and not line.startswith("Current bids"))


def check(found):
    """each failure-mode screen's seeds, at each width: the last step of each must have made a move
    (one that stops short means a seed no longer reaches it) and say what OUTCOMES expects; and
    Scores with its reads cut off, as the scores-cut-* screens say"""
    wrong = 0
    for name, (url, swaps) in SCREENS.items():
        how = swaps.get("moves")
        if not how:
            continue
        # a player for a pick, the league's trades unread: no players to get, so nothing to tell by
        expect = UNCHECKED if how.endswith("-noteam") or name.removesuffix("-here") == "trades-picks-taken-unread" else OUTCOMES[how]
        for width in WIDTHS:
            # the steps after the screen first shows
            steps = {key: result for key, result in found.items() if key.startswith(f"{name} {width} ") and key != f"{name} {width} "}
            ends = [key for key in steps if not any(other.startswith(key + " > ") for other in steps)]
            for key in ends:
                posts = [post for post in steps[key]["posts"] if MOVE_URL.search(post["url"]) and "myWatchList" not in json.dumps(post)]
                said = outcome(steps[key]["html"])
                problem = "made no move" if not posts else None if re.fullmatch(expect, said) else f"says {said or '(nothing)'!r}"
                if problem:
                    wrong += 1
                    print(f"## {key}: {problem}")
    # a first load with its reads cut off: for a moment, tried again and drawn; always, says so
    for name, (url, swaps) in SCREENS.items():
        if "cut" not in swaps:
            continue
        export, says, has = CUTS[swaps["cut"][0]]
        for width in WIDTHS:
            # not recorded this time (compare --only): nothing to tell by, as with the moves
            if f"{name} {width} " not in found:
                continue
            html = found[f"{name} {width} "].get("html") or ""
            failed, drawn = says in html, has in html
            problem = ("says it couldn't load" if failed else f"has no {has}" if not drawn else None) if swaps["cut"][1] == "once" \
                else None if failed else "doesn't say it couldn't load"
            if problem:
                wrong += 1
                print(f"## {name} {width}: {problem}")
    print(f"\n{len(found)} steps, {wrong} outcomes not as expected")
    return wrong


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    c = sub.add_parser("compare")
    c.add_argument("--base", default="master")
    c.add_argument("--only")
    c.add_argument("--built", action="store_true", help="the working copy as Pages publishes it, bundled")
    k = sub.add_parser("check")
    k.add_argument("--only")
    k.add_argument("--built", action="store_true", help="the working copy as Pages publishes it, bundled")
    r = sub.add_parser("record")
    r.add_argument("out")
    r.add_argument("--ref")
    r.add_argument("--only")
    args = parser.parse_args()
    only = set(args.only.split(",")) if args.only else None
    if only and only - set(SCREENS):
        parser.error(f"no such screen: {', '.join(sorted(only - set(SCREENS)))} (screens: {', '.join(SCREENS)})")
    if args.command == "record":
        Path(args.out).write_text(json.dumps(record([args.ref], only)[args.ref], indent=1))
        return
    head = build_working_copy() if args.built else None
    if args.command == "check":
        moves = {name for name, (url, swaps) in SCREENS.items() if "moves" in swaps or "cut" in swaps}
        if only and not only & moves:
            parser.error(f"none of these screens has moves of its own (such as {', '.join(sorted(moves)[:3])})")
        sys.exit(1 if check(record([head], (only or moves) & moves)[head]) else 0)
    found = record([args.base, head], only)
    print(f"base: {args.base}, head: the working copy{', built' if args.built else ''}")
    differ = compare(found[args.base], found[head])
    # the moves' outcomes, from what the working copy just did
    sys.exit(1 if differ + check(found[head]) else 0)


if __name__ == "__main__":
    main()
