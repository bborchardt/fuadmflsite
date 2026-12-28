// Entry point: the header message loads one version's fuad.js on every league page, and it decides
// which version runs (docs/design.md: previews and the beta). A version it hands the page to only runs.

import {pageContext, start} from "./ui/app.js";
import {pageOf} from "./ui/nav.js";
import {OWN_RELOAD, OWN_RELOAD_FOR, markDayWriteLanded, markWrite, storage} from "./ui/store.js";
import {LEAVE_BETA, betaOffer, decide, leaveBetaHref, offeredVersion, printerPage, withParam} from "./loader.js";
import {applyLook, commishLook, keepResponsive, keepTeamSkin, lookOf, markCommish} from "./ui/looks.js";
import {LAUNCH, launchedApp, linkWebApp, watchBack} from "./ui/web-app.js";
import settings from "./lib/settings.js";

const PREVIEW_KEY = "fuad.preview";
const BETA_KEY = "fuad.beta";
// where the league's daily job publishes its snapshots and icons (its settings' `data`): league data,
// not code, so read from there even in a local preview; null for a league with none, or one that
// isn't an address, which costs the snapshots and icons rather than the page
const DATA_BASE = (() => {
    try {
        return settings.data ? new URL(settings.data) : null;
    } catch (error) {
        console.error("[fuad] the league's data address isn't one:", settings.data);
        return null;
    }
})();

const here = new URL("./", import.meta.url).href;
const versionHere = (here.match(/\/(v\d+)\/$/) || [])[1] || "v1";

// a choice kept, or forgotten when there's none; with storage blocked it just won't stick
const keep = (key, value) => (value ? storage.set(key, value) : storage.remove(key));

const isLocal = (base) => /localhost|127\.0\.0\.1/.test(base);
const versionOf = (base) => (base.match(/(v\d+)\/$/) || [])[1];

function link(text, href) {
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.textContent = text;
    return anchor;
}

function leaveLink(text) {
    const anchor = link(text, leaveBetaHref(window.location));
    anchor.setAttribute(LEAVE_BETA, "");
    return anchor;
}

// before the link loads the page, so the header finds no choice (loader.js: LEAVE_BETA); not when
// it opens in another tab or window, which would leave this one in the beta without its choice
document.addEventListener("click", (event) => {
    const elsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
    if (!elsewhere && event.target.closest && event.target.closest(`a[${LEAVE_BETA}]`)) {
        keep(BETA_KEY, null);
    }
}, true);

function showBar({mode, base, feedback, failed}) {
    const drawn = document.getElementById("fuad-preview");
    if (drawn) {
        drawn.remove();
    }
    const bar = document.createElement("div");
    bar.id = "fuad-preview";
    const label = isLocal(base) ? `local ${versionOf(base)}` : versionOf(base);
    if (failed && mode === "beta") {
        bar.textContent = "The beta couldn't load, so this is the current site. ";
        bar.append(leaveLink("Leave the beta"));
    } else if (failed) {
        bar.textContent = `Preview of ${label} failed to load, so it's been turned off. `
            + (isLocal(base)
                ? "Is tools/dev-server.py running, and does the browser allow this site to access your local network? "
                : "Is that version published? ");
    } else if (mode === "beta") {
        bar.textContent = "You're using the beta of the league site. ";
        if (feedback) {
            bar.append(link("Send feedback", feedback), " · ");
        }
        bar.append(leaveLink("Back to the current site"));
    } else {
        bar.textContent = `Previewing ${label}. `;
        bar.append(link("Exit preview", withParam(window.location.href, "fuadPreview", "off")));
    }
    const put = () => document.body.append(bar);
    if (document.body) {
        put();
    } else {
        document.addEventListener("DOMContentLoaded", put);
    }
}

// The header hides the page while a beta or preview loads (at most a few seconds); whichever
// version runs shows it again.
function reveal() {
    document.documentElement.classList.remove("fuad-cloak");
}

// A reload, the browser's or the app's Refresh, reads afresh what a write does (store.js markWrite):
// what's kept less than a day, not what's kept a day (the league's settings, the player list), as
// each Refresh would read those again too. Not one a page makes on its own (ui/back.js). Safari before 15 has only the older
// performance.navigation.
function askedReload() {
    let own = false;
    try {
        own = Date.now() - Number(window.sessionStorage.getItem(OWN_RELOAD)) < OWN_RELOAD_FOR;
        window.sessionStorage.removeItem(OWN_RELOAD);
    } catch (error) {
        // storage is blocked: any reload is the member's
    }
    const entry = typeof performance.getEntriesByType === "function" ? performance.getEntriesByType("navigation")[0] : null;
    // eslint-disable-next-line compat/compat -- the fallback for Safari 14, where the entry isn't
    const reload = entry ? entry.type === "reload" : Boolean(performance.navigation && performance.navigation.type === 1);
    // a tab the browser discarded and loads again on return reads as a reload too
    // eslint-disable-next-line compat/compat -- Chrome's alone; elsewhere undefined, so such a return reads afresh
    return reload && !own && !document.wasDiscarded;
}

function boot(beta) {
    window.fuadVersion = versionHere;
    try {
        if (askedReload()) {
            markWrite();
        }
        markDayWriteLanded();
    } catch (error) {
        console.warn("[fuad] couldn't tell a reload:", error);
    }
    try {
        keepResponsive(document);
    } catch (error) {
        console.warn("[fuad] couldn't restore the phone layout:", error);
    }
    // before the page shows: the member's look is in MFL's page already
    let look = null;
    try {
        keepTeamSkin(document);
        look = applyLook(document, window.franchise_id === "0000" ? commishLook(document) : lookOf(document));
        markCommish(document);
    } catch (error) {
        console.warn("[fuad] couldn't apply the look:", error);
    }
    const context = pageContext();
    // before launchedApp takes the marker off
    const launched = new URLSearchParams(window.location.search).has(LAUNCH);
    if (context) {
        try {
            linkWebApp(document, {context, wordmark: settings.wordmark, iconBase: `${here}app/`, look: look && look.id});
        } catch (error) {
            console.warn("[fuad] couldn't link the home screen app:", error);
        }
        try {
            // a launch going on to a newer season's site reads nothing of this one
            if (launchedApp({context})) {
                return;
            }
        } catch (error) {
            console.warn("[fuad] couldn't check the app's season:", error);
        }
    }
    const loader = window.fuadLoader;
    // `started` only when the header's version handed this page over: after a beta fails to load,
    // the header's own version runs with the mode still "beta"
    const inBeta = loader.started && loader.mode === "beta" ? {feedback: loader.feedback} : null;
    // in the beta, the bar that leads back is hidden until something fails (docs/design.md)
    const onTrouble = () => document.documentElement.classList.add("fuad-trouble");
    if (inBeta) {
        document.documentElement.classList.add("fuad-beta");
    }
    let drawn;
    const viewDrawn = new Promise((resolve) => {
        drawn = resolve;
    });
    // loaded on its own, so a failure here leaves MFL's menus and the rest of the page working
    (context ? import("./ui/frame.js").then(({drawFrame}) => drawFrame({context, watchBack: (onChange) => watchBack({launched, onChange})})) : Promise.resolve())
        .catch((error) => {
            console.error("[fuad] couldn't draw the frame:", error);
            onTrouble();
        })
        // a view v2 draws over MFL's page (its fuad-…-on class, set by now) shows once it has drawn,
        // so MFL's page doesn't show first
        .then(() => (/\bfuad-[a-z-]+-on\b/.test(document.documentElement.className) ? viewDrawn : null))
        .then(reveal);
    start({dataBase: DATA_BASE, beta, inBeta, onTrouble, onDrawn: drawn})
        .finally(drawn)
        .then((alertsShown) => {
            // the home page without League Alerts would leave no way back
            if (!alertsShown && pageOf(window.location).path === "home") {
                onTrouble();
            }
        })
        .catch((error) => {
            console.error("[fuad]", error);
            onTrouble();
        });
}

// drawn here, so the way back is there even if the other version's code doesn't run
function handOver(target, offer) {
    const feedback = offer && offer.feedback;
    window.fuadLoader = {mode: target.mode, feedback, barShown: true};
    showBar({mode: target.mode, base: target.load, feedback});
    const ours = [...document.querySelectorAll("link[rel=stylesheet]")].filter((sheet) => sheet.href === `${here}fuad.css`);
    ours.forEach((sheet) => {
        sheet.disabled = true;
    });
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = `${target.load}fuad.css`;
    document.head.append(style);
    const script = document.createElement("script");
    script.type = "module";
    script.src = `${target.load}fuad.js`;
    const fallBack = () => {
        // a broken preview is forgotten, so a shared ?fuadPreview= link can't leave someone stuck; a beta is
        // kept, since the failure may pass
        if (target.mode === "preview") {
            keep(PREVIEW_KEY, null);
        }
        style.remove();
        ours.forEach((sheet) => {
            sheet.disabled = false;
        });
        showBar({mode: target.mode, base: target.load, failed: true});
        boot(null);
    };
    // onload without a start: fetched, but a syntax error or a failing import stopped it
    script.onerror = fallBack;
    script.onload = () => {
        if (!window.fuadLoader.started) {
            fallBack();
        }
    };
    document.head.append(script);
}

// MFL's Printer Friendly Page keeps the header everywhere but the home page (docs/mfl.md: Layout), so
// v2 would draw over it, and a screen reading MFL's page would find it changed (no player pop-ups):
// MFL's page as it prints instead, with none of v2's screens, look or bar
function leaveForPrint() {
    window.fuadVersion = versionHere;
    document.querySelectorAll("link[rel=stylesheet]").forEach((sheet) => {
        if (sheet.href === `${here}fuad.css`) {
            sheet.remove();
        }
    });
    const bar = document.getElementById("fuad-preview");
    if (bar) {
        bar.remove();
    }
    reveal();
}

if (printerPage(window.location.search)) {
    // started, so the header doesn't take this for a version that failed to start
    window.fuadLoader = Object.assign(window.fuadLoader || {}, {started: true});
    leaveForPrint();
} else if (window.fuadLoader) {
    // handed this page by the header's version, which drew the bar (unless it's older code)
    window.fuadLoader.started = true;
    if (!window.fuadLoader.barShown) {
        showBar({mode: window.fuadLoader.mode, base: here, feedback: window.fuadLoader.feedback});
    }
    boot(null);
} else {
    window.fuadLoader = {};
    const offer = betaOffer(window.fuadBeta, {versionHere, teamId: window.franchise_id});
    const params = new URLSearchParams(window.location.search);
    const target = decide({
        here, versionHere, params, preview: storage.get(PREVIEW_KEY), beta: storage.get(BETA_KEY), offer,
        offered: offeredVersion(window.fuadBeta, versionHere)
    });
    keep(PREVIEW_KEY, target.preview);
    keep(BETA_KEY, target.beta);
    if (params.has("fuadPreview") || params.has("fuadBeta")) {
        params.delete("fuadPreview");
        params.delete("fuadBeta");
        const query = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : "") + window.location.hash);
    }
    if (target.load) {
        handOver(target, offer);
    } else {
        boot(offer);
    }
}
