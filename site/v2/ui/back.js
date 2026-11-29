// A screen shown again refreshes what it shows, once that's older than MFL's answers are kept for
// moves (MOVES_KEPT): its section tapped, the page's other view it was hidden behind left for it, the
// app or tab come back to, or Back to it from the browser's cache (docs/design.md). Nothing runs
// while it's away, and a screen in view refreshes only as its own polling does.
//
// A page of its own (Lineup, Moves) refreshes by loading again (`reloadIfUntouched`), unless the
// member has tapped or typed on it since it loaded: what they've started stays as they left it.

import {onSectionTap} from "./kept.js";
import {MOVES_KEPT} from "./page-fetch.js";
import {OWN_RELOAD, upToDate} from "./store.js";

// `showing()`: whether the screen is the one in view. `section`: its section's name. `refresh()`
// redraws it from MFL, keeping what's shown until the new answer is in.
export function onBack({showing, section, refresh, after = MOVES_KEPT}) {
    let drawnAt = Date.now();
    let wasShowing = showing();
    const back = () => {
        if (showing() && !upToDate(drawnAt, after)) {
            drawnAt = Date.now();
            refresh();
        }
    };
    onSectionTap(section, back);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            back();
        }
    });
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) {
            back();
        }
    });
    // the frame marks the section in view on the page's root (`fuad-home-on`) as the # changes, and
    // a section's views (League's Standings) are each under their own #
    const moved = () => {
        const now = showing();
        if (now && !wasShowing) {
            back();
        }
        wasShowing = now;
    };
    new MutationObserver(moved).observe(document.documentElement, {attributes: true, attributeFilter: ["class"]});
    window.addEventListener("hashchange", moved);
}

// a reload the member didn't ask for, so it isn't taken for their Refresh (fuad.js)
function reloadOnItsOwn() {
    try {
        window.sessionStorage.setItem(OWN_RELOAD, String(Date.now()));
    } catch (error) {
        // storage is blocked: nothing is kept to be read afresh, so it doesn't matter what it's taken for
    }
    window.location.reload();
}

// `section`: the page's section, or null for one under none
export function reloadIfUntouched(section) {
    let touched = false;
    for (const type of ["click", "input", "change"]) {
        document.addEventListener(type, () => {
            touched = true;
        }, true);
    }
    onBack({showing: () => true, section, refresh: () => touched || reloadOnItsOwn()});
}
