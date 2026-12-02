#!/usr/bin/env python3
"""How a v2 screen loads on a slow phone connection, from the saved pages, without asking MFL anything.

    uv run --no-project --with playwright python tools/verify/speed.py [--screens lineup,home] [--net slow]
        [--path beta,direct] [--cache cold,stale] [--ref master | --built] [--saved-header] [--no-lookbehind] [--film DIR]
        [--timeline]

Each request is answered from tools/verify/screens/ (as screens.py does) after the delay a phone
connection would add: a round trip per request, a connection setup per host, and the response's
gzipped size through one shared link. What the saved pages lack takes its typical size: pictures,
Google's fonts, MFL's own styles and scripts, and the third-party scripts MFL's page loads, which are
then refused as before. MFL's page arrives whole, so its progressive drawing isn't modeled.

--path   with mfl/message-header.html, the header members get: beta is a beta member (default v1,
         the beta loaded directly), direct is default v2
--saved-header  the saved pages' own, older header instead: beta is it loading v1, which hands the
         page to v2; direct is it loading v2 with no cover, which no header does today
--cache  cold: nothing cached; stale: cached more than GitHub Pages' 10 minutes, so every site file,
         picture, font and script is asked again and answered unchanged (a round trip, no body);
         nextday: stale, after a visit whose saved copies (localStorage) are then made a day older
--film   saves a screenshot every second there
--timeline  prints each run's changes in what shows, as seconds:state: the page shown (v or -),
         MFL's own content (M or -) and v2's screen (O or -), e.g. 0.4:--- 1.2:vM- 1.9:v-O

Per run: when the page first shows anything, how long MFL's own content shows (the flash v2 should
hide), when v2's screen is drawn and when it last changed (final: its data in), and the requests and
bytes it took.
"""
import argparse
import asyncio
import gzip
import json
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from screens import HOST, INIT, NOW, SCREENS, Mfl, Site, build_working_copy, name_list  # noqa: E402

# round trip (s), connection setup in round trips (DNS, TCP, TLS), link (bytes/s)
NETS = {
    "edge": (0.8, 3, 25_000),
    "slow": (0.4, 3, 50_000),
    "3g": (0.3, 3, 200_000),
    "fast": (0.03, 3, 2_000_000),
}

# typical gzipped sizes of what the saved pages lack, in bytes
PICTURES = {".gif": 30_000, ".jpg": 15_000, ".jpeg": 15_000, ".png": 15_000, ".webp": 4_000, ".svg": 1_500}
THIRD_PARTY = {"fonts.googleapis.com": 2_000, "fonts.gstatic.com": 25_000, "www.googletagmanager.com": 90_000}
OTHER_THIRD_PARTY = 5_000
MFL_STYLE_OR_SCRIPT = 15_000


def stand_in(url, resource_type, body):
    """the size to deliver for what the saved pages lack, or None to use the body as it is"""
    path = url.path.lower()
    picture = next((size for ext, size in PICTURES.items() if path.endswith(ext)), None)
    if resource_type == "image" or picture:
        return picture or PICTURES[".png"]
    if url.netloc in THIRD_PARTY:
        return THIRD_PARTY[url.netloc]
    if not url.netloc.endswith("myfantasyleague.com") and url.netloc != "bborchardt.github.io":
        return OTHER_THIRD_PARTY
    if url.netloc.endswith("myfantasyleague.com") and not body and path.endswith((".js", ".css")):
        return MFL_STYLE_OR_SCRIPT
    return None


# what the page shows, sampled every 50 ms: hidden by the cover, MFL's own content in the page body,
# v2's screen (its mount, or the page body's v2 parts)
PROBE = """
(() => {
  const log = [];
  window.__speed = log;
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none'; };
  const tick = () => {
    const html = document.documentElement;
    const body = document.body;
    const body_ = body ? getComputedStyle(body).visibility !== 'hidden' : false;
    const pb = document.querySelector('.pagebody');
    const kids = pb ? [...pb.children] : [];
    const mfl = body_ && kids.some((el) => !/^fuad/.test(el.id) && !el.classList.contains('fuad-layer') && el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE' && shown(el));
    const ours = body_ && kids.some((el) => /^fuad/.test(el.id) && shown(el) && el.textContent.trim().length > 40);
    const s = (body_ ? 'v' : '-') + (mfl ? 'M' : '-') + (ours ? 'O' : '-');
    if (!log.length || log[log.length - 1][1] !== s) log.push([performance.now(), s]);
    // when v2's screen last changed: its data drawn over what it saved
    const text = kids.filter((el) => /^fuad/.test(el.id)).map((el) => el.textContent).join('');
    if (text !== window.__speedText) { window.__speedText = text; window.__speedFinal = performance.now(); }
  };
  setInterval(tick, 50);
  document.addEventListener('readystatechange', tick);
})();
"""


# a `new RegExp` with a lookbehind throws, as before Safari 16.4 (v2 has none: tests/guards.test.mjs)
NO_LOOKBEHIND = """
(() => {
  const Native = RegExp;
  const Patched = function (source, flags) {
    if (/\\(\\?<[=!]/.test(String(source instanceof Native ? source.source : source))) throw new SyntaxError('Invalid regular expression: lookbehind');
    return new Native(source, flags);
  };
  Patched.prototype = Native.prototype;
  window.RegExp = Patched;
})();
"""


class Link:
    """One shared pipe: responses queue for it after their round trip"""

    def __init__(self, net):
        self.rtt, self.setup, self.rate = NETS[net]
        self.free_at = 0.0
        self.hosts = set()
        self.requests = 0
        self.bytes = 0

    async def deliver(self, host, size):
        self.requests += 1
        self.bytes += size
        wait = self.rtt
        if host not in self.hosts:
            self.hosts.add(host)
            wait += self.setup * self.rtt
        await asyncio.sleep(wait)
        now = time.monotonic()
        start = max(now, self.free_at)
        self.free_at = start + size / self.rate
        await asyncio.sleep(self.free_at - now)


class Captured:
    """stands in for a route, so screens.Mfl decides the answer and we deliver it late"""

    def __init__(self, request):
        self.request = request
        self.answer = None

    def fulfill(self, **kwargs):
        self.answer = ("fulfill", kwargs)

    def abort(self):
        self.answer = ("abort", {})


def swap_header(html, path):
    """mfl/message-header.html in place of the saved header"""
    from header import SAVED, header
    return SAVED.sub(lambda _: header(path == "beta"), html, count=1)


def start_for(path):
    """site/start.js with the season running v1 (beta: a beta member's) or v2 (direct)"""
    from header import start_script
    return start_script("v1" if path == "beta" else "v2")


def header_v1(html):
    """the clone's header loads v2; a member's loads v1"""
    return html.replace("fuadmflsite/v2/fuad.", "fuadmflsite/v1/fuad.")


async def run(browser, site, name, net, path, cache, film, no_lookbehind=False, new_header=False):
    url, swaps = SCREENS[name]
    mfl = Mfl(site, swaps)
    links = [Link(net)]
    # requests not yet answered: data on its way, which a screen not yet changing may still be waiting on
    in_flight = [0]

    async def handle(route):
        in_flight[0] += 1
        try:
            return await answer(route)
        finally:
            in_flight[0] -= 1

    async def answer(route):
        request = route.request
        url = urlparse(request.url)
        captured = Captured(request)
        if new_header and request.url.endswith("/fuadmflsite/start.js"):
            captured.fulfill(body=start_for(path), content_type="text/javascript")
        else:
            mfl.handle(captured)
        kind, args = captured.answer
        body = args.get("body", "")
        body = body.encode() if isinstance(body, str) else body
        if request.resource_type == "document" and (new_header or path == "beta"):
            body = (swap_header(body.decode(), path) if new_header else header_v1(body.decode())).encode()
            args = {**args, "body": body}
        standing_in = stand_in(url, request.resource_type, body)
        if standing_in is None and kind == "abort":
            return await route.abort()
        # MFL's page and exports are asked fresh; the rest a returning browser has, and asks again
        kept = cache in ("stale", "nextday") and (standing_in is not None or url.netloc == "bborchardt.github.io")
        size = 0 if kept else standing_in if standing_in is not None else len(gzip.compress(body)) if body else 0
        await links[-1].deliver(url.netloc, size + 300)
        if kind == "abort":
            return await route.abort()
        await route.fulfill(**args)

    # a context of its own for the visit timed, as the page clock counts from its context's start
    async def new_context(storage_state=None):
        context = await browser.new_context(viewport={"width": 390, "height": 844}, timezone_id="America/Los_Angeles", storage_state=storage_state)
        await context.clock.set_fixed_time(swaps.get("now", NOW))
        await context.add_init_script(INIT)
        await context.add_init_script(PROBE)
        if no_lookbehind:
            await context.add_init_script(NO_LOOKBEHIND)
        if path == "beta":
            await context.add_init_script("try { localStorage.setItem('fuad.beta', 'v2'); } catch (e) {}")
        await context.route("**/*", handle)
        return context

    storage_state = None
    if cache == "nextday":
        yesterday = await new_context()
        storage_state = await visit_and_age(yesterday, HOST + url)
        await yesterday.close()
        links.append(Link(net))
    link = links[-1]
    context = await new_context(storage_state)
    page = await context.new_page()
    errors = []
    # MFL's chart script isn't among the saved pages
    page.on("pageerror", lambda error: "FusionCharts" not in str(error) and errors.append(str(error)))
    t0 = time.monotonic()
    nav = asyncio.create_task(page.goto(HOST + url, wait_until="commit", timeout=120_000))
    shots = 0
    if film:
        film.mkdir(parents=True, exist_ok=True)
    # until v2's screen has been drawn, hasn't changed for 5 s, has no panel still loading
    # (drawPanel's aria-busy) and has no request unanswered: data can land many seconds after the
    # draw on a slow link, with nothing changing meanwhile. At most 60 s.
    last_change, last, log, final = time.monotonic(), None, [], 0
    while time.monotonic() - t0 < 60:
        await asyncio.sleep(0.25)
        try:
            log, final, busy = await page.evaluate("() => [window.__speed || [], window.__speedFinal || 0, Boolean(document.querySelector('[aria-busy=\"true\"]'))]")
        except Exception:
            continue
        if film and time.monotonic() - t0 >= shots:
            try:
                await page.screenshot(path=str(film / f"{name}-{path}-{net}-{cache}-{shots:02d}s.png"))
            except Exception:
                pass
            shots += 1
        if (log, final) != last:
            last, last_change = (log, final), time.monotonic()
        if log and log[-1][1].endswith("O") and time.monotonic() - last_change > 5 and not busy and not in_flight[0]:
            break
    await nav
    await context.close()
    return summarize(log or [], link, errors, final)


# what v2 saved, a day older: `storedAt` (store.js) and `expires` (page-fetch.js)
AGE_A_DAY = """
(() => {
  for (const name of Object.keys(localStorage)) {
    try {
      const entry = JSON.parse(localStorage.getItem(name));
      if (entry && typeof entry === 'object') {
        for (const field of ['storedAt', 'expires']) if (typeof entry[field] === 'number') entry[field] -= 25 * 3600 * 1000;
        localStorage.setItem(name, JSON.stringify(entry));
      }
    } catch (e) {}
  }
})()
"""


async def visit_and_age(context, url):
    """yesterday's visit: the page drawn, then what it saved aged a day"""
    page = await context.new_page()
    await page.goto(url, wait_until="load", timeout=120_000)
    await page.wait_for_timeout(5000)
    await page.evaluate(AGE_A_DAY)
    state = await context.storage_state()
    await page.close()
    return state


def summarize(log, link, errors, final=0):
    t = lambda ms: f"{ms / 1000:5.1f}s"
    first = next((ms for ms, s in log if s[0] == "v"), None)
    ours = next((ms for ms, s in log if s.endswith("O")), None)
    flash = 0.0
    for i, (ms, s) in enumerate(log):
        if "M" in s:
            end = log[i + 1][0] if i + 1 < len(log) else ms
            flash += end - ms
    return {
        "shows": t(first) if first is not None else "  never",
        "mfl flash": t(flash),
        "drawn": t(ours) if ours is not None else "  never",
        "final": t(final),
        "requests": link.requests,
        "kB": round(link.bytes / 1000),
        "timeline": " ".join(f"{ms / 1000:.1f}:{s}" for ms, s in log),
        "errors": errors,
    }


async def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--screens", default="lineup,home", type=name_list(list(SCREENS), "screen"), help="comma-separated (default lineup,home)")
    parser.add_argument("--net", default="slow", type=name_list(list(NETS), "net"), help="comma-separated connections (default slow)")
    parser.add_argument("--path", default="beta,direct", type=name_list(["beta", "direct"], "path"), help="comma-separated (default beta,direct)")
    parser.add_argument("--cache", default="cold,stale", type=name_list(["cold", "stale", "nextday"], "cache"), help="comma-separated (default cold,stale)")
    which = parser.add_mutually_exclusive_group()
    which.add_argument("--ref", default=None, help="a git ref instead of the working copy")
    which.add_argument("--built", action="store_true", help="the working copy as Pages publishes it, bundled")
    parser.add_argument("--film", type=Path, default=None, metavar="DIR", help="a screenshot every second, saved there")
    parser.add_argument("--timeline", action="store_true", help="each run's changes in what shows (see above)")
    parser.add_argument("--saved-header", action="store_true", help="the saved pages' own header, not mfl/message-header.html")
    parser.add_argument("--no-lookbehind", action="store_true", help="a regex with lookbehind throws, as before Safari 16.4")
    args = parser.parse_args()
    site = Site(build_working_copy() if args.built else args.ref)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        print(f"{'screen':8} {'path':6} {'net':5} {'cache':7}  shows  mfl flash  drawn  final  requests   kB")
        for name in args.screens.split(","):
            for net in args.net.split(","):
                for path in args.path.split(","):
                    for cache in args.cache.split(","):
                        r = await run(browser, site, name, net, path, cache, args.film, args.no_lookbehind, not args.saved_header)
                        print(f"{name:8} {path:6} {net:5} {cache:7}  {r['shows']}  {r['mfl flash']}    {r['drawn']}  {r['final']}  {r['requests']:8} {r['kB']:4}")
                        if args.timeline:
                            print("   ", r["timeline"])
                        for error in r["errors"]:
                            print("    error:", error)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
