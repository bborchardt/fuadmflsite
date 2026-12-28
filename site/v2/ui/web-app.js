// The league site as an app on a phone's home screen (docs/design.md). MFL serves the pages, so no
// service worker can be ours: only the manifest, which the page links as a blob, since the address
// the icon opens must be the page's own host, and names the season, which a file on Pages can't know.
// A browser reads it only to add the icon; a page in the browser looks the same.

import {MflError, exportUrl, fetchExport} from "../lib/mfl.js";
import {save, saved} from "./store.js";
import {mflFetch} from "./page-fetch.js";

// on the address the icon opens, so a launch can be told from a visit
export const LAUNCH = "fuadApp";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;

// the launch pictures (site/v2/app/launch-<width>x<height>.png, 3 pixels a point): the screens they're
// for, in points, and the wordmark and look drawn in them, as a picture shows before the page can say
// whose league it is or how it looks
const LAUNCH_PICTURES = {screens: [[402, 874]], wordmark: "FUAD", look: "night"};

// where the icon opens: a season's home page, as a launch
const launchUrl = (origin, season, leagueId) => `${origin}/${season}/home/${leagueId}?${LAUNCH}=1`;

// `id` names no season, so Android takes next season's manifest as this app's, with its new address
export function webAppManifest({origin, season, leagueId, name, shortName, iconBase}) {
    const icon = (file, size, purpose) => ({src: `${iconBase}${file}`, sizes: `${size}x${size}`, type: "image/png", purpose});
    return {
        id: `${origin}/fuad-app/${leagueId}`,
        name,
        short_name: shortName,
        start_url: launchUrl(origin, season, leagueId),
        scope: `${origin}/`,
        display: "standalone",
        background_color: "#0D1117",
        theme_color: "#0D1117",
        // the wordmark stays inside the middle circle, so one picture serves as both
        icons: [icon("icon-192.png", 192, "any"), icon("icon-512.png", 512, "any"), icon("icon-512.png", 512, "maskable")]
    };
}

function meta(doc, name, content) {
    const tag = doc.querySelector(`meta[name="${name}"]`) || doc.head.appendChild(doc.createElement("meta"));
    tag.setAttribute("name", name);
    tag.setAttribute("content", content);
}

// what an iPhone's app shows as it starts, in place of black until MFL's page can be drawn: the
// frame without the page, so Home fills in over it. iOS shows one only at its screen's exact size
// in pixels, and only from a file (from iOS 17.6.1, not a blob or data URL). Upright, for the
// screens listed, and only for the league and look it's drawn in, so none flashes another's
// wordmark or colours first; a page in another takes any away.
function linkLaunchPictures(doc, {wordmark, iconBase, look}) {
    const shown = wordmark === LAUNCH_PICTURES.wordmark && look === LAUNCH_PICTURES.look;
    if (!shown) {
        doc.querySelectorAll('link[rel="apple-touch-startup-image"]').forEach((picture) => picture.remove());
    }
    for (const [width, height] of shown ? LAUNCH_PICTURES.screens : []) {
        const href = `${iconBase}launch-${width}x${height}.png`;
        if (!doc.querySelector(`link[rel="apple-touch-startup-image"][href="${href}"]`)) {
            const launch = doc.head.appendChild(doc.createElement("link"));
            launch.setAttribute("rel", "apple-touch-startup-image");
            launch.setAttribute("media", `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)`);
            launch.setAttribute("href", href);
        }
    }
}

// pages whose look changes relink the launch pictures
const watchedLooks = new WeakSet();

export function linkWebApp(doc, {context, wordmark, iconBase, look = null, browser = globalThis}) {
    // a past season's page, once a newer season is known, offers the newer one, so it can't take an
    // installed app back a season
    const manifest = webAppManifest({
        origin: browser.location.origin, season: Math.max(context.season, knownNewest(context.season) || 0), leagueId: context.leagueId,
        // not MFL's page title, which names the page too, so each page would offer another name
        name: wordmark, shortName: wordmark, iconBase
    });
    // browsers take the first: one already there is made ours
    const link = doc.querySelector('link[rel="manifest"]') || doc.head.appendChild(doc.createElement("link"));
    link.setAttribute("rel", "manifest");
    link.setAttribute("href", browser.URL.createObjectURL(new browser.Blob([JSON.stringify(manifest)], {type: "application/manifest+json"})));
    // an iPhone takes the icon and name from these before the manifest, and MFL's page has its own icon
    let touch = doc.querySelector('link[rel="apple-touch-icon"]');
    if (!touch) {
        touch = doc.head.appendChild(doc.createElement("link"));
        touch.setAttribute("rel", "apple-touch-icon");
    }
    touch.setAttribute("href", `${iconBase}apple-touch-icon.png`);
    linkLaunchPictures(doc, {wordmark, iconBase, look});
    // and again whenever the page's look changes (a pick on the team sheet, Franchise setup), as the app
    // may be added from that page next
    const Observer = doc.defaultView && doc.defaultView.MutationObserver;
    if (Observer && !watchedLooks.has(doc)) {
        watchedLooks.add(doc);
        new Observer(() => linkLaunchPictures(doc, {wordmark, iconBase, look: doc.documentElement.getAttribute("data-fuad-look")}))
            .observe(doc.documentElement, {attributes: true, attributeFilter: ["data-fuad-look"]});
    }
    meta(doc, "apple-mobile-web-app-title", wordmark);
    // full screen on iPhones before iOS 26, which may not read the manifest
    meta(doc, "apple-mobile-web-app-capable", "yes");
    meta(doc, "mobile-web-app-capable", "yes");
    // Chrome's own install bar on Android is held back, and its offer kept for the team sheet's Install
    // app (wireInstall); its menu still installs
    browser.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        installOffer = event;
        installChanged.forEach((run) => run());
    });
    browser.addEventListener("appinstalled", () => {
        installOffer = null;
        installChanged.forEach((run) => run());
    });
    fitApp(doc, browser);
}

// Chrome's offer to install the app, which it makes only while the app isn't installed; it may come
// after the page has drawn
let installOffer = null;
const installChanged = new Set();

// The team sheet's way to the app (ui/frame.js): Install app opens Chrome's own install dialog, while
// Chrome offers it; in an iPhone's browser, which gives a page no way to start Add to Home Screen nor
// says whether the app is there, it shows the steps, in Safari's words. Nothing inside the app, nor on
// a computer without Chrome's offer.
export function installMarkup() {
    return `
        <div class="fuad-install" hidden>
            <button type="button" class="fuad-button fuad-button-quiet" aria-expanded="false">Install app</button>
            <ol class="fuad-install-steps" hidden>
                <li>Tap Share ${SHARE_ICON}. If you don’t see it, it’s in the ••• menu.</li>
                <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            </ol>
        </div>`;
}

const SHARE_ICON = '<svg class="fuad-share-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="(the square with an arrow)"><path d="M12 3v12M8 7l4-4 4 4"></path><path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2"></path></svg>';

export function wireInstall(block, browser = globalThis) {
    if (!block) {
        return;
    }
    const button = block.querySelector("button");
    const step = block.querySelector("ol");
    // navigator.standalone is false in an iPhone's browser and true in its app, but a Mac's Safari has
    // it too (false), and adds to the Dock instead: touch tells them apart, as an iPad says it's a Mac
    const nav = browser.navigator;
    if (nav && nav.standalone === false && nav.maxTouchPoints > 0) {
        block.hidden = false;
        button.addEventListener("click", () => {
            step.hidden = !step.hidden;
            button.setAttribute("aria-expanded", String(!step.hidden));
        });
        return;
    }
    button.removeAttribute("aria-expanded");
    const show = () => {
        block.hidden = !installOffer;
    };
    show();
    installChanged.add(show);
    button.addEventListener("click", async () => {
        const offer = installOffer;
        if (!offer) {
            return;
        }
        // gone before the dialog opens, so a second tap can't prompt the same offer again
        installOffer = null;
        installChanged.forEach((run) => run());
        try {
            await offer.prompt();
            // Chrome offers an event once: a declined one comes again on a later page
            await offer.userChoice;
        } catch (error) {
            console.warn("[fuad] couldn't offer to install the app:", error);
        }
    });
}

// An iPhone's app draws down to the screen's edge, under the home bar, but gives the page the home
// bar's height (env(safe-area-inset-bottom), which the tabs leave room for) only with
// viewport-fit=cover. Only in the app (navigator.standalone is the iPhone's own): Safari's page stays
// as MFL lays it out.
function fitApp(doc, browser) {
    if (!browser.navigator || browser.navigator.standalone !== true) {
        return;
    }
    const viewport = doc.querySelector('meta[name="viewport"]');
    const content = viewport && viewport.getAttribute("content");
    if (content && !/viewport-fit/.test(content)) {
        viewport.setAttribute("content", `${content}, viewport-fit=cover`);
    }
    doc.documentElement.classList.add("fuad-app");
}

// The iPhone's app has no browser Back, so v2 offers its own whenever there's somewhere in the app to go
// back to: `onChange` hears whether there is, now and after each move. Home, League and Rosters are
// views of one page (#league-scores), so that's asked of Safari's Navigation API (iOS 26.2), which
// knows a view's entry too; a dialog's own entry is left out, so the header stays as it was under it.
// Before 26.2, Back is there only on a page a link on the league's host led to, never on the page the
// app opened on (`launched`: a launch, or a launch moved on to a newer season, in its place).
export function watchBack({launched, onChange, browser = globalThis}) {
    if (!browser.navigator || browser.navigator.standalone !== true) {
        return;
    }
    const navigation = browser.navigation;
    if (navigation && typeof navigation.canGoBack === "boolean") {
        const tell = () => {
            if (!(browser.history.state && browser.history.state.fuadDialog)) {
                onChange(navigation.canGoBack);
            }
        };
        tell();
        navigation.addEventListener("currententrychange", tell);
        // back to a page Safari kept whole
        browser.addEventListener("pageshow", tell);
        return;
    }
    let linked = false;
    try {
        linked = new URL(browser.document.referrer).origin === browser.location.origin;
    } catch {
        // no referrer
    }
    onChange(!launched && linked);
}

// MFL answers a season with no site with a 404 (docs/mfl.md); anything else is no answer.
// A newer season found is kept a year, as MFL keeps each season's site; none, a day, as the new one
// appears at renewal, after the new year; and no answer (a refusal, perhaps to the page's own reads
// at launch) an hour. So a launch asks MFL at most once an hour, and a renewal is seen a day late at
// worst.
const seasonKey = (season) => `fuad.appSeason.${season}`;

function knownNewest(season) {
    const entry = saved(seasonKey(season));
    if (!entry) {
        return null;
    }
    const {newest, answered} = entry.value;
    const keep = newest > season ? YEAR : (answered ? DAY : HOUR);
    return Date.now() - entry.storedAt < keep ? newest : null;
}

async function newestSeason({origin, season, leagueId, year, fetchImpl}) {
    let newest = season;
    let answered = true;
    try {
        while (newest < year) {
            await fetchExport(exportUrl(origin, newest + 1, "league", {L: leagueId}), "league", {fetchImpl, init: {cache: "no-store"}});
            newest += 1;
        }
    } catch (error) {
        answered = error instanceof MflError && error.status === 404;
        if (!answered) {
            console.warn("[fuad] couldn't look for a newer season:", error);
        }
    }
    save(seasonKey(season), {newest, answered});
    return newest;
}

// An icon keeps the address it was added with (an iPhone never reads the manifest again), so a launch
// onto a past season's site goes on to the newest one, as a launch, so a later year's goes on again.
// True when it's going there at once, as already known, so the page reads nothing more; otherwise MFL
// is asked behind the page, which moves on if there's a newer season, unless the member has already
// tapped or typed: a move can't cut off what they're doing, and the next launch goes there at once.
// The marker is taken off, so a reload or a shared link isn't a launch.
export function launchedApp({context, browser = globalThis, fetchImpl = mflFetch}) {
    const url = new URL(browser.location.href);
    if (!url.searchParams.has(LAUNCH)) {
        return false;
    }
    url.searchParams.delete(LAUNCH);
    browser.history.replaceState(browser.history.state, "", url.pathname + url.search + url.hash);
    const year = new Date().getFullYear();
    if (context.season >= year) {
        return false;
    }
    const goTo = (newest) => {
        if (newest <= context.season) {
            return false;
        }
        browser.location.replace(launchUrl(url.origin, newest, context.leagueId));
        return true;
    };
    const known = knownNewest(context.season);
    if (known !== null) {
        return goTo(known);
    }
    let used = false;
    const use = () => {
        used = true;
    };
    ["pointerdown", "keydown"].forEach((type) => browser.addEventListener(type, use, {capture: true, once: true}));
    newestSeason({origin: url.origin, season: context.season, leagueId: context.leagueId, year, fetchImpl})
        .then((newest) => used || goTo(newest))
        .catch((error) => console.warn("[fuad] couldn't go on to the newest season:", error));
    return false;
}
