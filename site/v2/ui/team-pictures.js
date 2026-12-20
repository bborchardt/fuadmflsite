// Each team's pictures (Franchise setup › Customize: icon and logo), as MFL's page lists them
// (`franchiseDatabase`). Lists show the still of the icon the daily job publishes
// (jobs/team-icons.mjs), as an owner's upload can be hundreds of KB and animated, named for the upload
// this page has, so a past season's site shows the icons it had; where there's none (one the job
// hasn't made, or can't) the upload shows. A team with no icon, or one that won't load, has its
// initials in the icon's place, so a list's names line up. A team's own page shows the upload itself,
// the logo on desktop; there a logo that won't load gives way to the icon, and an icon that won't to the
// initials, in its circle, so the name and Propose a trade stay where they are.

import {esc} from "./html.js";
import {stillFile} from "../../icon-still.js";

let pictures = new Map();
let stills = null;

const web = (value) => (typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : "");

// once per page, before anything draws: `dataBase` is where the job's files are published, null for
// a league with none, whose lists show no icons
export function useTeamPictures({dataBase, database = window.franchiseDatabase, doc = document}) {
    stills = dataBase ? new URL("icons/", dataBase).href : null;
    pictures = new Map(Object.values(database || {}).filter((team) => team && team.id && team.id !== "0000")
        .map((team) => [team.id, {icon: web(team.icon), logo: web(team.logo), name: typeof team.name === "string" ? team.name : ""}]));
    doc.addEventListener("error", (event) => {
        const image = event.target;
        // a still that won't load (not published yet) gives way to the upload it stands for
        const upload = image && image.getAttribute && image.getAttribute("data-fuad-upload");
        if (upload) {
            image.removeAttribute("data-fuad-upload");
            image.src = upload;
            return;
        }
        const spot = image && image.closest && image.closest(".fuad-team-pic, .fuad-team-banner");
        if (!spot || /^data:/.test(image.currentSrc || "")) {
            return;
        }
        // an icon that won't load gives way to the team's initials, in its place; its box stays, empty,
        // for a team whose name has none
        if (spot.classList.contains("fuad-team-pic")) {
            spot.classList.add("fuad-team-initials");
            spot.textContent = spot.getAttribute("data-fuad-initials") || "";
            spot.removeAttribute("data-fuad-initials");
            return;
        }
        // a logo that won't load gives way to the icon
        const icon = spot.parentNode && spot.parentNode.querySelector(".fuad-team-pic-xl");
        if (icon) {
            icon.classList.remove("fuad-phone-only");
            // the browser picks the icon again once its stand-in is gone
            icon.querySelectorAll("source").forEach((source) => source.remove());
        }
        spot.remove();
    }, true);
}

export const pictureOf = (team) => pictures.get(team) || {icon: "", logo: "", name: ""};

export const stillOf = (team) => {
    const {icon} = pictureOf(team);
    return stills && icon ? `${stills}${encodeURIComponent(stillFile(team, icon))}` : "";
};

// a team's initials: the first letters of its name's first two words, a leading "The" left out of a
// longer name, and words that don't start with a letter ("100%")
export function initials(name) {
    const words = String(name || "").trim().split(/\s+/).filter((word) => /^\p{L}/u.test(word));
    const kept = words.length > 2 && /^the$/i.test(words[0]) ? words.slice(1) : words;
    return kept.slice(0, 2).map((word) => [...word][0].toUpperCase()).join("");
}

// the icon's still in a list, the upload if there's none of it, the team's initials for a team without
// one (or if neither loads); nothing in a league that publishes no stills, whose lists show no icons
export function iconMarkup(team) {
    const {icon, name} = pictureOf(team);
    const letters = initials(name);
    if (!stills) {
        return "";
    }
    const still = stillOf(team);
    if (still) {
        return `<span class="fuad-team-pic" aria-hidden="true"${letters ? ` data-fuad-initials="${esc(letters)}"` : ""}><img src="${esc(still)}" data-fuad-upload="${esc(icon)}" alt="" loading="lazy" decoding="async"></span>`;
    }
    return letters ? `<span class="fuad-team-pic fuad-team-initials" aria-hidden="true">${esc(letters)}</span>` : "";
}

// a name with its icon beside it (after it, on a card's right side), so a name that wraps stays
// clear of the icon
export function withIcon(team, html, {after = false} = {}) {
    const icon = iconMarkup(team);
    return icon ? `<span class="fuad-with-pic${after ? " fuad-pic-after" : ""}">${icon}<span>${html}</span></span>` : html;
}

// the widths fuad.css's fuad-phone-only and fuad-desktop-only show at
const DESKTOP = "(min-width: 48.01em)";
const PHONE = "(max-width: 48em)";
// an empty picture in place of one at a width where it's hidden, so it isn't downloaded there
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const only = (media, url) => `<picture><source media="${media === DESKTOP ? PHONE : DESKTOP}" srcset="${NOTHING}"><img src="${esc(url)}" alt="" decoding="async"></picture>`;

// a team's page: the icon as uploaded, moving if it moves, and on desktop the logo above, if any
export function teamPicturesMarkup(team) {
    const {icon, logo, name} = pictureOf(team);
    const letters = initials(name);
    const banner = logo ? `<div class="fuad-team-banner fuad-desktop-only" aria-hidden="true">${only(DESKTOP, logo)}</div>` : "";
    const big = !icon ? ""
        : `<span class="fuad-team-pic fuad-team-pic-xl${logo ? " fuad-phone-only" : ""}" aria-hidden="true"${letters ? ` data-fuad-initials="${esc(letters)}"` : ""}>${logo ? only(PHONE, icon) : `<img src="${esc(icon)}" alt="" decoding="async">`}</span>`;
    return {banner, icon: big};
}
