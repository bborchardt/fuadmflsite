#!/usr/bin/env python3
"""Check that v2 fills MFL's Add/Drop form as MFL's own picker script does.

    uv run --no-project --with playwright python tools/verify/picker.py

On the home page v2 posts MFL's Add/Drop form without running the page (ui/add-form.js), so it fills
the fields MFL's picker.js would. For every saved Add/Drop page (the clone's, the capture bookmark's
and the daily job's), in WebKit and Chromium, and for every player kind on it (no mark, each of MFL's
marks, a rookie), with and without a drop, as an add and as a bid, this:
  - loads the page with MFL's picker.js (tools/verify/screens/picker.js, saved from MFL) and picks
    the move through it, as a member would, then reads the whole form as the browser would post it;
  - parses the same page without running it, as v2 reads it, and fills it with ui/add-form.js;
and fails unless both post the same fields, or v2 refuses the move exactly where MFL would take it as
the other kind (a bid for an add). Nothing is asked of MFL.
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
HOST = "https://www44.myfantasyleague.com"
PAGES = [HERE / "screens" / "add_drop.html", HERE / "screens" / "add_drop-claims.html",
         *sorted((REPO / "tests" / "fixtures" / "pages").glob("**/member/add_drop.html"))]
SCRIPTS = {"/picker.js": HERE / "screens" / "picker.js", "/mfl_common.js": HERE / "screens" / "mfl_common.js"}

# In the page, for each case: MFL's picker's form, then v2's fill of the page as parsed. `[bid]`
# null for an add.
CASES = """async () => {
    const {readAddPage, addFields} = await import("/__site/v2/ui/add-form.js");
    const html = document.documentElement.outerHTML;
    const lists = readAddPage(new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html")).lists;
    const kind = (player) => (player.rookie ? "rookie " : "") + (player.mark || "none");
    const kinds = [...new Map(lists.add.map((player) => [kind(player), player])).values()];
    const drop = lists.drop[0];
    const cases = [];
    for (const player of kinds) {
        for (const dropping of [null, drop]) {
            for (const bid of [null, 3]) {
                cases.push({kind: kind(player), add: player, drop: dropping, bid});
            }
        }
    }
    return cases.map(({kind, add, drop, bid}) => ({kind, add: add.id, addIndex: add.index, drop: drop ? drop.id : null, dropIndex: drop ? drop.index : null, bid}));
}"""
MFL = """({addIndex, dropIndex, bid}) => {
    const form = document.getElementById("add_pid_field_id").form;
    window.picker_select("add", addIndex, 0);
    if (dropIndex !== null) {
        window.picker_select("drop", dropIndex, 0);
    }
    const submit = document.getElementById("add_drop_submit");
    const asBid = submit.value === "Submit Request";
    if (bid !== null) {
        form.elements.BBID_AMT.value = String(bid);
        form.elements.ROUND.value = form.elements.ROUND.options[0].value;
        form.elements.COMMENTS.value = "Smith 2y";
    }
    const fields = new URLSearchParams(new FormData(form));
    fields.set("SUBMIT", submit.value);
    return {asBid, fields: [...fields].sort()};
}"""
V2 = """async ({add, drop, bid}) => {
    const {readAddPage, addFields} = await import("/__site/v2/ui/add-form.js");
    const page = readAddPage(new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html"));
    if (!page) {
        return {error: "not read"};
    }
    try {
        const round = bid === null ? null : Number(page.form.named("ROUND").options[0].value);
        return {fields: [...addFields(page, {add, drop, bid, round, comment: "Smith 2y"})].sort()};
    } catch (error) {
        return {error: error.message};
    }
}"""


def serve(page_path):
    def handle(route):
        url = route.request.url
        path = url.split(HOST, 1)[1] if url.startswith(HOST) else None
        if path is None:
            return route.abort()
        bare = path.split("?")[0]
        if bare.startswith("/__site/"):
            file = REPO / "site" / bare[len("/__site/"):]
            # read with Node's fs from source; the build inlines it, as this does
            if file.name == "settings-data.js":
                made = subprocess.run(["node", str(REPO / "tools" / "settings-data.mjs"), file.parent.parent.name],
                                      capture_output=True, text=True)
                if made.returncode:
                    return route.fulfill(status=500, body=made.stderr, content_type="text/plain")
                body = made.stdout
                return route.fulfill(body=body, content_type="text/javascript")
            return route.fulfill(path=str(file), content_type="text/javascript")
        if bare in SCRIPTS:
            return route.fulfill(path=str(SCRIPTS[bare]), content_type="text/javascript")
        if bare.startswith("/2026/add_drop"):
            return route.fulfill(path=str(page_path), content_type="text/html; charset=utf-8")
        return route.abort()
    return handle


def main():
    failures = 0
    checked = 0
    with sync_playwright() as pw:
        for engine in (pw.webkit, pw.chromium):
            browser = engine.launch()
            for page_path in PAGES:
                context = browser.new_context()
                context.route("**/*", serve(page_path))
                tab = context.new_page()
                url = f"{HOST}/2026/add_drop?L=50965"
                tab.goto(url)
                cases = tab.evaluate(CASES)
                for case in cases:
                    tab.goto(url)
                    mfl = tab.evaluate(MFL, case)
                    ours = tab.evaluate(V2, case)
                    wanted_bid = case["bid"] is not None
                    if mfl["asBid"] != wanted_bid:
                        ok = ours.get("error") == ("MFL would take it as a blind bid" if mfl["asBid"] else "MFL would make it at once")
                    else:
                        ok = ours.get("fields") == mfl["fields"]
                    checked += 1
                    if not ok:
                        failures += 1
                        name = page_path.relative_to(REPO)
                        print(f"{engine.name} {name}: {case['kind']} {'bid' if wanted_bid else 'add'}{' with a drop' if case['drop'] else ''}")
                        print(f"  MFL's picker ({'bid' if mfl['asBid'] else 'add'}): {json.dumps(mfl['fields'])}")
                        print(f"  v2: {json.dumps(ours)}")
                context.close()
            browser.close()
    print(f"{checked} moves, {failures} filled differently")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
