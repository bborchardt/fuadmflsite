#!/usr/bin/env python3
"""Check mfl/message-header.html before the commissioner pastes it, without asking MFL anything.

    uv run --no-project --with playwright python tools/verify/header.py [--built] [--only NAME,...]

Each case loads a saved page (tools/verify/screens/, as screens.py does) with its header swapped for
mfl/message-header.html and the clone's beta offer, and site/start.js with the case's version for the
season, in Chromium and in WebKit (Safari's engine), and
checks which version ran, the beta choice left stored, the cover, the bars and notes shown, and the
rows sent to the devices form as the page is left. A version's files can be made to
fail (404) or not start (a syntax error), the browser to be older than the minimum (no WeakRef,
or no :where()), and the header to run twice, as when a member puts it in a home page tab of their own.
"""
import argparse
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qs

from playwright.sync_api import Error as PlaywrightError, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from screens import HOST, INIT, LEAGUE, NOW, REPO, Mfl, Site, build_working_copy  # noqa: E402

HEADER = (REPO / "mfl" / "message-header.html").read_text()
START = (REPO / "site" / "start.js").read_text()
START_URL = "https://bborchardt.github.io/fuadmflsite/start.js"
# the versions the header is set to, which a case's own replace
VERSIONS = re.compile(r"window\.fuadVersions = \{.*?\n    \};", re.S)
# the saved pages' header: from its comment to the script tag that loads a version
SAVED = re.compile(r"<!-- FUAD league code.*?fuad\.js\"[^>]*></script>", re.S)

LINEUP = f"/2026/lineup?L={LEAGUE}"
PAUSE = "https://pause.invalid/pause.js"
HOME = f"/2026/home/{LEAGUE}"

# name: url, {main, beta stored, offer shown, its teams, team ("guest": logged out), failing version, how,
# known: the version start.js saved for the season on an earlier page}, expected
CASES = {
    "member": (LINEUP, {}, {"ran": "v1", "requested": ["v1"], "beta": None, "cloaked": False}),
    # the cover stays down where this browser last saw the season run v1, and goes up where it ran another
    "member returning": (LINEUP, {"known": "v1"}, {"ran": "v1", "requested": ["v1"], "beta": None, "cloaked": False}),
    "member promoted": (LINEUP, {"known": "v1", "main": "v2", "offer": False}, {"ran": "v2", "requested": ["v2"], "cloaked": False}),
    "beta returning": (LINEUP, {"known": "v1", "beta": "v2"}, {"ran": "v2", "requested": ["v2"], "beta": "v2", "cloaked": False}),
    "v2 main returning": (LINEUP, {"known": "v2", "main": "v2", "offer": False}, {"ran": "v2", "requested": ["v2"], "cloaked": False}),
    # start.js not there, or not running: MFL's pages with the note, not the cover for 30 seconds
    "start 404": (HOME, {"start": "404"}, {"ran": None, "requested": [], "cloaked": False, "note": True}),
    "start broken": (HOME, {"start": "syntax"}, {"ran": None, "requested": [], "cloaked": False, "note": True}),
    "twice start 404": (HOME, {"twice": True, "start": "404"}, {"ran": None, "requested": [], "cloaked": False, "note": True}),
    # a league with no settings file runs the newest version that reads settings; a season with no file
    # the newest before it, or the first
    "unlisted": (LINEUP, {"seasons": {}, "offer": False}, {"ran": "v2", "requested": ["v2"], "cloaked": False}),
    "season before": (LINEUP, {"seasons": {"2024": "v1", "2025": "v2"}, "offer": False}, {"ran": "v2", "requested": ["v2"]}),
    "season first": (LINEUP, {"seasons": {"2027": "v2", "2028": "v1"}, "offer": False}, {"ran": "v2", "requested": ["v2"]}),
    "beta direct": (LINEUP, {"beta": "v2"}, {"ran": "v2", "requested": ["v2"], "beta": "v2", "cloaked": False, "bar": "hidden"}),
    # the cover in the member's look, from the page's skin; any other skin (MFL's, here) Night Game's
    "beta look": (LINEUP, {"beta": "v2", "skin": "OceanBlue"},
                  {"ran": "v2", "requested": ["v2"], "beta": "v2", "cloaked": False, "cover": ["rgb(245, 246, 248)", "rgb(84, 90, 102)"]}),
    "beta no look": (LINEUP, {"beta": "v2"}, {"ran": "v2", "requested": ["v2"], "cover": ["rgb(13, 17, 23)", "rgb(139, 148, 158)"]}),
    # the commissioner's, from the skin their team was last seen in; with none known, Night Game's
    "commissioner look": (LINEUP, {"beta": "v2", "team": "0000", "teams": ["0000"], "team_skin": "OceanBlue"},
                          {"ran": "v2", "requested": ["v2"], "cover": ["rgb(245, 246, 248)", "rgb(84, 90, 102)"]}),
    "commissioner no look": (LINEUP, {"beta": "v2", "team": "0000", "teams": ["0000"]},
                             {"ran": "v2", "requested": ["v2"], "cover": ["rgb(13, 17, 23)", "rgb(139, 148, 158)"]}),
    "beta 404": (LINEUP, {"beta": "v2", "fail": ("v2", "404")},
                 {"ran": "v1", "requested": ["v2", "v1"], "beta": "v2", "cloaked": False, "bar": "The beta couldn’t load"}),
    "beta broken": (LINEUP, {"beta": "v2", "fail": ("v2", "syntax")},
                    {"ran": "v1", "requested": ["v2", "v1"], "beta": "v2", "cloaked": False, "bar": "The beta couldn’t load"}),
    "opt out": (LINEUP + "&fuadBeta=off", {"beta": "v2"}, {"ran": "v1", "requested": ["v1"], "beta": None, "cloaked": False}),
    "opt in": (LINEUP + "&fuadBeta=on", {}, {"ran": "v2", "requested": ["v1", "v2"], "beta": "v2", "cloaked": False}),
    "beta ended": (LINEUP, {"beta": "v2", "offer": False}, {"ran": "v1", "requested": ["v1"], "beta": None, "cloaked": False}),
    "commissioner": (LINEUP, {"beta": "v2", "team": "0000"}, {"ran": "v1", "requested": ["v1"], "beta": "v2", "cloaked": False}),
    # an offer to guests: logged out, they're in it; the commissioner, left out, keeps the choice
    "guest beta": (LINEUP, {"beta": "v2", "team": "guest", "teams": ["guest"]},
                   {"ran": "v2", "requested": ["v2"], "beta": "v2", "cloaked": False, "bar": "hidden"}),
    "guest opt in": (LINEUP + "&fuadBeta=on", {"team": "guest", "teams": ["guest"]},
                     {"ran": "v2", "requested": ["v1", "v2"], "beta": "v2", "cloaked": False}),
    "guest left out": (LINEUP, {"beta": "v2", "team": "guest"}, {"ran": "v1", "requested": ["v1"], "beta": "v2", "cloaked": False}),
    "commissioner, guests": (LINEUP, {"beta": "v2", "team": "0000", "teams": ["0001", "guest"]},
                             {"ran": "v1", "requested": ["v1"], "beta": "v2", "cloaked": False}),
    "v1 404": (HOME, {"fail": ("v1", "404")}, {"ran": None, "requested": ["v1"], "cloaked": False, "note": True}),
    "v1 broken": (HOME, {"fail": ("v1", "syntax")}, {"ran": None, "requested": ["v1"], "cloaked": False, "note": True}),
    # after v2 is promoted: the default v2 and no beta
    "v2 main": (LINEUP, {"main": "v2", "offer": False}, {"ran": "v2", "requested": ["v2"], "beta": None, "cloaked": False}),
    "v2 main home": (HOME, {"main": "v2", "offer": False}, {"ran": "v2", "requested": ["v2"], "beta": None, "cloaked": False}),
    # Classic MFL, chosen in this browser: no version, no cover, its line on MFL's page, however the
    # season's version or a beta stands; its link back to the season's version, and v2's menu to it
    "classic": (LINEUP, {"main": "v2", "offer": False, "classic": True}, {"ran": None, "requested": [], "cloaked": False, "classic": True, "note": False}),
    "classic beta": (LINEUP, {"main": "v2", "offer": "v3", "beta": "v3", "classic": True}, {"ran": None, "requested": [], "cloaked": False, "classic": True}),
    "classic old browser": (LINEUP, {"old": True, "classic": True}, {"ran": None, "requested": [], "classic": True}),
    "classic back": (HOME, {"main": "v2", "offer": False, "classic": True, "then": "back"}, {"ran": None, "classic": True, "then": {"ran": "v2", "requested": ["v2"], "classic": False, "kept": None}}),
    # opened in another tab, the choice isn't made under this one
    "classic back elsewhere": (HOME, {"main": "v2", "offer": False, "classic": True, "then": "back-elsewhere"}, {"ran": None, "classic": True, "then": {"kept": "1"}}),
    "classic menu elsewhere": (HOME, {"main": "v2", "offer": False, "then": "menu-elsewhere"}, {"ran": "v2", "classic": False, "then": {"kept": None}}),
    "classic from menu": (HOME + "#league-standings", {"main": "v2", "offer": False, "then": "menu"}, {"ran": "v2", "classic": False, "then": {"ran": None, "requested": [], "classic": True, "kept": "1"}}),
    "v2 main 404":(HOME, {"main": "v2", "offer": False, "fail": ("v2", "404")}, {"ran": None, "requested": ["v2"], "cloaked": False, "note": True}),
    # the beta and the version it falls back to both fail
    "both broken": (HOME, {"beta": "v2", "fail": ("v2", "syntax"), "fail2": ("v1", "syntax")},
                    {"ran": None, "requested": ["v2", "v1"], "cloaked": False, "note": True}),
    # a later beta (v3, not published: 404) over v2 as MAIN: v2 runs as itself, not as the beta, with the bar out
    "v3 beta 404": (LINEUP, {"main": "v2", "offer": "v3", "beta": "v3"},
                    {"ran": "v2", "requested": ["v3", "v2"], "beta": "v3", "cloaked": False, "bar": "The beta couldn’t load", "inBeta": False}),
    # older than the minimum (no WeakRef): OLDER, never the beta; with OLDER null, MFL's pages and the note
    "old browser": (LINEUP, {"old": True, "beta": "v2"}, {"ran": "v1", "requested": ["v1"], "inBeta": False}),
    "old browser v2 main": (LINEUP, {"old": True, "main": "v2", "offer": False}, {"ran": "v1", "requested": ["v1"]}),
    # Chrome 84-87: WeakRef, but no :where(), whose rules it would drop
    "old chrome": (LINEUP, {"old": "where", "beta": "v2"}, {"ran": "v1", "requested": ["v1"], "inBeta": False}),
    "old browser no older": (HOME, {"old": True, "main": "v2", "offer": False, "older": None},
                             {"ran": None, "requested": [], "cloaked": False, "note": True}),
    # the devices form's rows (the header's report): a day's first, then one more for a page with errors
    "device row": (LINEUP, {"listed": True}, {"ran": "v1", "devices": [{"team": "0001", "ran": "v1", "errors": "", "page": "/2026/lineup"}]}),
    "device row beta": (LINEUP, {"listed": True, "beta": "v2"}, {"ran": "v2", "devices": [{"team": "0001", "ran": "v2", "errors": ""}]}),
    "device row guest": (LINEUP, {"listed": True, "team": "guest", "teams": ["guest"]}, {"ran": "v1", "devices": [{"team": "guest", "ran": "v1"}]}),
    "device row old": (LINEUP, {"listed": True, "old": True}, {"ran": "v1", "devices": [{"ran": "v1-old"}]}),
    "device row none": (HOME, {"listed": True, "fail": ("v1", "404")}, {"ran": None, "note": True, "devices": [{"ran": "none"}]}),
    "device row broken beta": (LINEUP, {"listed": True, "beta": "v2", "fail": ("v2", "syntax")},
                               {"ran": "v1", "devices": [{"ran": "v1-fallback", "errors": "~uncaught: "}]}),
    # what v1's and v2's code logs: the day's second row only for a page with errors
    "device row logged": (LINEUP, {"listed": True, "log": True},
                          {"ran": "v1", "devices": [{"ran": "v1", "errors": ""}, {"errors": "[fuad] couldn't draw Test: boom x2"}]}),
    "device row commissioner": (LINEUP, {"listed": True, "team": "0000", "teams": ["0000"]}, {"ran": "v1", "devices": [{"team": "0000"}]}),
    "device row unlisted": (LINEUP, {}, {"ran": "v1", "devices": []}),
    # a member's home page with the header in a tab of their own too: the second copy does nothing, so one
    # download, one bar and one row, whichever way the page goes
    "twice": (HOME, {"twice": True}, {"ran": "v1", "requested": ["v1"], "beta": None, "cloaked": False, "bars": 0}),
    "twice beta": (HOME, {"twice": True, "beta": "v2"}, {"ran": "v2", "requested": ["v2"], "beta": "v2", "cloaked": False, "bar": "hidden"}),
    "twice beta 404": (HOME, {"twice": True, "beta": "v2", "fail": ("v2", "404")},
                       {"ran": "v1", "requested": ["v2", "v1"], "bar": "The beta couldn’t load", "bars": 1}),
    "twice beta broken": (HOME, {"twice": True, "beta": "v2", "fail": ("v2", "syntax")},
                          {"ran": "v1", "requested": ["v2", "v1"], "bar": "The beta couldn’t load", "bars": 1}),
    "twice v2 main": (HOME, {"twice": True, "main": "v2", "offer": False}, {"ran": "v2", "requested": ["v2"], "bars": 0}),
    "twice v2 main 404": (HOME, {"twice": True, "main": "v2", "offer": False, "fail": ("v2", "404")},
                          {"ran": None, "requested": ["v2"], "note": True}),
    "twice old browser": (HOME, {"twice": True, "old": True, "beta": "v2"}, {"ran": "v1", "requested": ["v1"], "inBeta": False}),
    "twice device row none": (HOME, {"twice": True, "listed": True, "fail": ("v1", "404")},
                              {"ran": None, "note": True, "devices": [{"ran": "none"}]}),
    # MFL pausing partway through the header, as it sends a page in parts: nothing of MFL's page is drawn
    # uncovered while the header's main script is still to come
    "paused beta": (LINEUP, {"beta": "v2", "pause": True}, {"ran": "v2", "requested": ["v2"], "cloaked": False, "bare": False}),
    "paused v2 main": (LINEUP, {"main": "v2", "offer": False, "pause": True}, {"ran": "v2", "requested": ["v2"], "cloaked": False, "bare": False}),
    "twice device row broken beta": (HOME, {"twice": True, "listed": True, "beta": "v2", "fail": ("v2", "syntax")},
                                     {"ran": "v1", "devices": [{"ran": "v1-fallback", "errors": "~uncaught: "}]}),
}

# the devices form and its fields, as the header names them
DEVICES = re.search(r'var DEVICES = "([^"]+)"', START).group(1)
FIELDS = {entry: name for name, entry in re.findall(r'(\w+): "(entry\.[^"]+)"', re.search(r"var FIELDS = \{(.*?)\};", START).group(1))}


def start_script(main="v1", older="v1", seasons=None):
    """site/start.js with the season the saved pages are of naming `main` for their league and FUAD's
    (where a case lists the page), or `seasons` for their league ({}: none, a test league), and `older`
    (None: MFL's own pages) for a browser below the minimum"""
    own = {"2026": main} if seasons is None else seasons
    seasons = {**({LEAGUE: own} if own else {}), "48571": own or {"2026": main}}
    olders = {} if older is None else {LEAGUE: older, "48571": older}
    script, filled = re.subn(r"var SEASONS = \{.*?\};", lambda _: f"var SEASONS = {json.dumps(seasons)};", START, count=1)
    script, olded = re.subn(r"var OLDER = \{.*?\};", lambda _: f"var OLDER = {json.dumps(olders)};", script, count=1)
    assert filled and olded, "site/start.js's SEASONS or OLDER not found"
    return script


def header(offer=True, teams=None):
    """the header with the beta offer (True: v2; a version; False: none), to `teams` if given, else team
    0001"""
    beta = ("v2" if offer is True else str(offer)) if offer else None
    versions = {"beta": beta}
    if beta:
        versions.update(betaTeams=["0001"] if teams is None else teams, betaFeedback="https://example.com/feedback")
    assert VERSIONS.search(HEADER), "window.fuadVersions not found in the header"
    return VERSIONS.sub(lambda _: f"window.fuadVersions = {json.dumps(versions)};", HEADER, count=1)


def run(browser, site, name):
    url, given, expected = CASES[name]
    mfl = Mfl(site, {})
    requested = []
    devices = []
    context = browser.new_context(viewport={"width": 390, "height": 844}, timezone_id="America/Los_Angeles")
    context.clock.set_fixed_time(NOW)
    context.add_init_script(INIT)
    # whether the cover ever went up, however briefly
    context.add_init_script("""(() => { const add = DOMTokenList.prototype.add;
        DOMTokenList.prototype.add = function (...names) {
            const result = add.apply(this, names);
            if (names.includes('fuad-cloak')) {
                window.__covered = true;
                const root = document.documentElement;
                window.__cover = [getComputedStyle(root).backgroundColor, getComputedStyle(root, '::after').color];
            }
            return result;
        }; })();""")
    # whether MFL's page was drawn uncovered before a version ran: a frame's callback comes just before it's drawn
    context.add_init_script("""(() => { const frame = () => {
        const root = document.documentElement;
        if (!window.fuadVersion && document.querySelector('.pagebody') && !root.classList.contains('fuad-cloak')) { window.__bare = true; }
        if (!window.fuadVersion) { requestAnimationFrame(frame); }
    }; requestAnimationFrame(frame); })();""")
    if given.get("beta"):
        context.add_init_script(f"if (!sessionStorage.getItem('h.set')) {{ sessionStorage.setItem('h.set', '1'); localStorage.setItem('fuad.beta', '{given['beta']}'); }}")
    if given.get("classic"):
        # once in the browser, as another tab opened from the page mustn't set it again
        context.add_init_script(f"if (!localStorage.getItem('h.classic')) {{ localStorage.setItem('h.classic', '1'); localStorage.setItem('fuad.classic.{LEAGUE}', '1'); }}")
    if given.get("old") == "where":
        context.add_init_script("""(() => { const select = Document.prototype.querySelector;
            Document.prototype.querySelector = function (selector) {
                if (/:where\\(/.test(selector)) { throw new DOMException("not a valid selector", "SyntaxError"); }
                return select.call(this, selector);
            }; })();""")
    elif given.get("old"):
        context.add_init_script("delete window.WeakRef;")
    if given.get("known"):
        for league in (LEAGUE, "48571"):
            context.add_init_script(f"if (!sessionStorage.getItem('h.known')) {{ localStorage.setItem('fuad.version.{league}.2026', '{given['known']}'); }}")
        context.add_init_script("sessionStorage.setItem('h.known', '1');")
    if given.get("team_skin"):
        context.add_init_script(f"localStorage.setItem('fuad.teamSkin.{LEAGUE}', '{given['team_skin']}');")
    swapped = header(given.get("offer", True), given.get("teams"))
    start = start_script(given.get("main", "v1"), given.get("older", "v1"), given.get("seasons"))
    team = given.get("team")

    class Captured:
        def __init__(self, request):
            self.request = request
            self.answer = None

        def fulfill(self, **kwargs):
            self.answer = ("fulfill", kwargs)

        def abort(self):
            self.answer = ("abort", {})

    def handle(route):
        request = route.request
        if request.url == DEVICES:
            devices.append({FIELDS[key]: values[0] for key, values in parse_qs(request.post_data or "", keep_blank_values=True).items() if key in FIELDS})
            return route.abort()
        if request.url == PAUSE:
            time.sleep(0.5)
            return route.fulfill(body="", content_type="text/javascript")
        if request.url.startswith("https://docs.google.com/forms/"):
            devices.append({"unexpected form": request.url})
            return route.abort()
        if request.url == START_URL:
            if given.get("start") == "404":
                return route.fulfill(status=404, body="")
            return route.fulfill(body="var x = ;" if given.get("start") == "syntax" else start, content_type="text/javascript")
        match = re.search(r"/fuadmflsite/(v\d+)/fuad\.js$", request.url)
        if match:
            requested.append(match.group(1))
            fail = next((f for f in (given.get("fail"), given.get("fail2")) if f and f[0] == match.group(1)), None)
            if fail:
                if fail[1] == "404":
                    return route.fulfill(status=404, body="")
                return route.fulfill(body="export const x = ;", content_type="text/javascript")
        captured = Captured(request)
        mfl.handle(captured)
        kind, args = captured.answer
        if kind == "abort":
            return route.abort()
        if request.resource_type == "document":
            body = args["body"]
            body = SAVED.sub(lambda _: swapped, body, count=1)
            if given.get("twice"):
                # a member's own home page layout with the header message in a tab too
                tab = body.find('id="tabcontent1"')
                assert tab > 0, "the saved home page no longer has a second tab"
                tab = body.rfind("<", 0, tab)
                body = body[:tab] + swapped + body[tab:]
            if given.get("pause"):
                # a script that takes half a second, just before the header's site/start.js: the page waits there
                main = body.find(f'<script src="{START_URL}">')
                assert main > 0, "the header's site/start.js not found"
                body = body[:main] + f'<script src="{PAUSE}"></script>' + body[main:]
            if given.get("listed"):
                body = body.replace(f"league_id = '{LEAGUE}'", "league_id = '48571'")
            if given.get("skin"):
                body = re.sub(r"skins17/(?!MFLBaseCSS)[^/\"]+/", f"skins17/{given['skin']}/", body)
            if team == "guest":
                assert "var franchise_id = '0001';" in body, "the saved page no longer sets franchise_id as expected"
                body = body.replace("var franchise_id = '0001';", "")
            elif team:
                body = body.replace("franchise_id = '0001'", f"franchise_id = '{team}'")
            args = {**args, "body": body}
        return route.fulfill(**args)

    context.route("**/*", handle)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: "FusionCharts" not in str(error) and errors.append(str(error)))
    page.goto(HOST + url, wait_until="load")
    page.wait_for_timeout(3000)
    got = page.evaluate("""() => {
        const bar = document.getElementById('fuad-preview');
        return {
            ran: window.fuadVersion || null,
            beta: localStorage.getItem('fuad.beta'),
            cloaked: document.documentElement.classList.contains('fuad-cloak'),
            bar: bar ? (getComputedStyle(bar).display === 'none' ? 'hidden' : bar.textContent) : null,
            note: Boolean(document.querySelector('.fuad-unavailable')),
            leave: bar && bar.querySelector('a') ? bar.querySelector('a').href : null,
            covered: Boolean(window.__covered),
            cover: window.__cover || null,
            inBeta: document.documentElement.classList.contains('fuad-beta'),
            bars: document.querySelectorAll('#fuad-preview').length,
            bare: Boolean(window.__bare),
            classic: Boolean(document.getElementById('fuad-classic')),
        };
    }""")
    # the page left (the header's report, then any errors after it), with errors logged as v1's and v2's
    # code logs them for a case that asks
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    if given.get("log"):
        page.evaluate("""() => {
            console.error("[fuad] couldn't draw Test:", new Error("boom"));
            console.error("[fuad] couldn't draw Test:", new Error("boom"));
            console.error("not ours");
            window.dispatchEvent(new Event('pagehide'));
            window.dispatchEvent(new Event('pagehide'));
        }""")
    page.wait_for_timeout(300)
    got["requested"] = list(requested)
    got["devices"] = list(devices)
    # the way out of a failed beta: followed, the page comes back afresh without the choice; not by
    # ?fuadBeta=off, which Safari's desktop mode would load again later (site/v2/loader.js: LEAVE_BETA)
    left = None
    if "bar" in expected and expected["bar"] != "hidden" and got["leave"]:
        before = len(requested)
        with page.expect_navigation(wait_until="load"):
            page.click("#fuad-preview a")
        page.wait_for_timeout(3000)
        left = page.evaluate("() => ({beta: localStorage.getItem('fuad.beta'), ran: window.fuadVersion || null})")
        left["requested"] = requested[before:]
    # Classic MFL's way back, or v2's menu to it: the page that follows
    then = None
    if given.get("then", "").endswith("-elsewhere"):
        modifier = "Meta" if browser.browser_type.name == "webkit" else "Control"
        if given["then"] == "back-elsewhere":
            page.click("#fuad-classic a", modifiers=[modifier], timeout=5000)
        else:
            page.click(".fuad-menu-button", timeout=5000)
            page.click("[data-fuad-classic]", modifiers=[modifier], timeout=5000)
        page.wait_for_timeout(1000)
        got["then"] = page.evaluate(f"() => ({{kept: localStorage.getItem('fuad.classic.{LEAGUE}')}})")
    elif given.get("then"):
        before = len(requested)
        try:
            with page.expect_navigation(wait_until="load", timeout=10000):
                if given["then"] == "back":
                    page.click("#fuad-classic a", timeout=5000)
                else:
                    page.click(".fuad-menu-button", timeout=5000)
                    page.click("[data-fuad-classic]", timeout=5000)
        except PlaywrightError as error:
            got["then"] = {"error": str(error).splitlines()[0]}
    if given.get("then") and "then" not in got:
        page.wait_for_timeout(3000)
        then = page.evaluate(f"""() => ({{ran: window.fuadVersion || null, classic: Boolean(document.getElementById('fuad-classic')),
            kept: localStorage.getItem('fuad.classic.{LEAGUE}'), cloaked: document.documentElement.classList.contains('fuad-cloak')}})""")
        then["requested"] = requested[before:]
        got["then"] = then
    context.close()
    problems = []
    # the clone's pages report nothing
    if not given.get("listed") and devices:
        problems.append(f"reported {devices!r} from an unlisted league")
    for row in devices:
        if set(row) != set(FIELDS.values()) or not row["browser"] or ", window " not in row["screen"]:
            problems.append(f"device row {row!r}: a field missing or empty")
    for key, want in expected.items():
        have = got.get(key)
        if key == "bar" and want != "hidden":
            if not have or want not in have:
                problems.append(f"bar {have!r}, wanted {want!r}")
        elif key == "then":
            for k, v in want.items():
                if (have or {}).get(k) != v:
                    problems.append(f"then {k} {(have or {}).get(k)!r}, wanted {v!r}")
            if have and have.get("cloaked"):
                problems.append("then cloaked")
        elif key == "devices":
            # each row's named fields; a value starting "~" is a prefix
            fits = len(have) == len(want) and all(
                all(row.get(k, "").startswith(v[1:]) if v.startswith("~") else row.get(k) == v for k, v in wanted.items())
                for row, wanted in zip(have, want))
            if not fits:
                problems.append(f"devices {have!r}, wanted {want!r}")
        elif have != want:
            problems.append(f"{key} {have!r}, wanted {want!r}")
    if "bar" in expected and expected["bar"] != "hidden" and (
            "fuadBeta" in (got["leave"] or "") or not left or left["beta"] is not None or left["requested"] != [given.get("main", "v1")]):
        problems.append(f"leave link {got['leave']!r}: then {left!r}")
    # covered unless this browser last saw the season run v1, or it's below the minimum, with no beta
    # choice to settle: the header can't tell more before site/start.js decides, which covers the page
    # for a version other than v1 loaded first
    choosing = bool(given.get("beta")) or "fuadBeta=" in url
    first = expected.get("requested", got["requested"])[:1]
    should = not given.get("classic") and (choosing or (bool(first) and first[0] != "v1") or not (given.get("known") == "v1" or given.get("old")))
    if got["covered"] != should:
        problems.append(f"covered {got['covered']}, wanted {should}")
    # the deliberate syntax error
    if "syntax" in (given.get("fail", ("", ""))[1], given.get("fail2", ("", ""))[1], given.get("start")):
        errors = [error for error in errors if "Unexpected" not in error]
    if errors:
        problems.append(f"page errors {errors}")
    return problems, got


def loading_shown(browser, engine):
    """the cover's Loading… is drawn while the page is hidden"""
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.set_content(re.search(r"<style>.*?</style>", header(), re.S).group(0) + "<body><p>MFL's page</p></body>")
    page.evaluate("document.documentElement.classList.add('fuad-cloak')")
    content = page.evaluate("getComputedStyle(document.documentElement, '::after').content")
    hidden = page.evaluate("getComputedStyle(document.body).visibility")
    page.close()
    ok = "Loading" in content and hidden == "hidden"
    print(f"{engine:8} {'loading':14} {'ok' if ok else f'FAIL: content {content!r}, body {hidden}'}")
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--built", action="store_true", help="the working copy as Pages publishes it, bundled")
    parser.add_argument("--only")
    args = parser.parse_args()
    site = Site(build_working_copy() if args.built else None)
    names = args.only.split(",") if args.only else list(CASES)
    failed = 0
    with sync_playwright() as p:
        for engine in (p.chromium, p.webkit):
            # as screens.py: the connections Chromium opens itself (preconnect links) reach nothing
            browser = engine.launch(headless=True, args=["--host-resolver-rules=MAP * ~NOTFOUND"] if engine.name == "chromium" else [])
            failed += not loading_shown(browser, engine.name)
            for name in names:
                problems, got = run(browser, site, name)
                failed += bool(problems)
                print(f"{engine.name:8} {name:14} {'ok' if not problems else 'FAIL: ' + '; '.join(problems)}")
            browser.close()
    print(f"\n{failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
