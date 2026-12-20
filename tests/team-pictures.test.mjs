import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseHTML} from "./fixtures/dom.mjs";
import {iconMarkup, initials, stillOf, teamPicturesMarkup, useTeamPictures, withIcon} from "../site/v2/ui/team-pictures.js";
import {stillFile} from "../site/icon-still.js";
import {restyleTopic} from "../site/v2/ui/topic.js";

const DATA = "https://bborchardt.github.io/fuadmflsite/data/";
const database = {
    fid_0000: {id: "0000", name: "Commissioner", icon: "https://www44.myfantasyleague.com/fflnetdynamic2008/75574_avatar.jpg", logo: ""},
    fid_0001: {id: "0001", name: "Alpha", icon: "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png", logo: "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_logo0001.png"},
    fid_0002: {id: "0002", name: "Beta", icon: "https://i.example/beta.gif", logo: ""},
    fid_0003: {id: "0003", name: "Gamma", icon: "", logo: ""},
    fid_0004: {id: "0004", name: "Delta", icon: "javascript:alert(1)", logo: "javascript:alert(1)"}
};

test("before the page is set up, no team has a picture", () => {
    assert.equal(iconMarkup("0001"), "");
    assert.equal(withIcon("0001", "Alpha"), "Alpha");
});

test("lists show the job's still for a team with an icon; the team's page the uploads", () => {
    const {document} = parseHTML("<html><body></body></html>");
    useTeamPictures({dataBase: DATA, database, doc: document});
    // named for the upload this page has: a past season's site asks for that one's
    assert.match(iconMarkup("0001"), /<img src="https:\/\/bborchardt\.github\.io\/fuadmflsite\/data\/icons\/0001-56ca09b6\.webp" data-fuad-upload="https:\/\/www44\.myfantasyleague\.com\/fflnetdynamic2026\/48571_franchise_icon0001\.png" alt="" loading="lazy"/);
    assert.equal(stillOf("0002"), `${DATA}icons/${stillFile("0002", "https://i.example/beta.gif")}`);
    // no icon, or not a web address: the team's initials in the icon's place; the commissioner, or a
    // team the page doesn't list, nothing
    assert.equal(iconMarkup("0003"), '<span class="fuad-team-pic fuad-team-initials" aria-hidden="true">G</span>');
    assert.equal(iconMarkup("0004"), '<span class="fuad-team-pic fuad-team-initials" aria-hidden="true">D</span>');
    for (const team of ["0000", "0099"]) {
        assert.equal(iconMarkup(team), "", team);
    }
    assert.equal(withIcon("0003", "Gamma"), '<span class="fuad-with-pic"><span class="fuad-team-pic fuad-team-initials" aria-hidden="true">G</span><span>Gamma</span></span>');
    // a still carries the initials for if neither it nor the upload loads
    assert.match(iconMarkup("0001"), /^<span class="fuad-team-pic" aria-hidden="true" data-fuad-initials="A"><img /);
    assert.match(withIcon("0001", "Alpha", {after: true}), /^<span class="fuad-with-pic fuad-pic-after"><span class="fuad-team-pic"/);

    // a logo: the banner on desktop, the icon on phones, each downloaded only where it shows
    const alpha = teamPicturesMarkup("0001");
    assert.match(alpha.banner, /fuad-team-banner fuad-desktop-only.*<source media="\(max-width: 48em\)" srcset="data:image\/gif;base64,[^"]+"><img src="[^"]+logo0001\.png"/);
    assert.match(alpha.icon, /fuad-team-pic-xl fuad-phone-only.*<source media="\(min-width: 48\.01em\)"[^>]*><img src="[^"]+icon0001\.png"/);
    // no logo: the icon at every width, as uploaded
    const beta = teamPicturesMarkup("0002");
    assert.equal(beta.banner, "");
    assert.match(beta.icon, /^<span class="fuad-team-pic fuad-team-pic-xl" aria-hidden="true" data-fuad-initials="B"><img src="https:\/\/i\.example\/beta\.gif"/);
    assert.deepEqual(teamPicturesMarkup("0003"), {banner: "", icon: ""});
});

test("a team's initials: its name's first two words, a leading The out of a longer name, words without a letter skipped", () => {
    assert.equal(initials("Cool Runnings"), "CR");
    assert.equal(initials("The Fighting Injured Reserves!"), "FI");
    assert.equal(initials("The Obliterators "), "TO");
    assert.equal(initials("Not 100% A Dick"), "NA");
    assert.equal(initials("So your saying there’s a chance?"), "SY");
    assert.equal(initials("élan vital"), "ÉV");
    assert.equal(initials("Gamma"), "G");
    for (const none of ["", "   ", "100%", null, undefined]) {
        assert.equal(initials(none), "", String(none));
    }
});

test("an icon that won't load leaves the team's initials; a logo that won't, the icon; a still that won't, the upload", () => {
    const {document} = parseHTML("<html><body><div id='list'></div><div id='team'></div><div id='post'></div></body></html>");
    useTeamPictures({dataBase: DATA, database, doc: document});
    // a picture's error doesn't bubble, which the page's capturing listener catches
    const fail = (image) => image.dispatchEvent(new document.defaultView.Event("error"));

    // a still that isn't there (an icon since changed) gives way to the upload; an upload that won't, to
    // the initials, so the name stays in line with the others
    document.getElementById("list").innerHTML = withIcon("0001", "Alpha");
    fail(document.querySelector("#list img"));
    assert.match(document.querySelector("#list img").getAttribute("src"), /icon0001\.png$/);
    fail(document.querySelector("#list img"));
    const pic = document.querySelector("#list .fuad-team-pic");
    assert.ok(!pic.querySelector("img"));
    assert.ok(pic.classList.contains("fuad-team-initials"));
    assert.equal(pic.textContent, "A");
    assert.ok(!pic.hasAttribute("data-fuad-initials"));
    assert.match(document.getElementById("list").textContent, /Alpha/);

    // on a team's page a logo gives way to the icon, and an icon to the initials in its circle, so the
    // name and Propose a trade stay put
    const {banner, icon} = teamPicturesMarkup("0001");
    document.getElementById("team").innerHTML = `${banner}<div class="fuad-team-head">${icon}<h2>Alpha</h2></div>`;
    fail(document.querySelector("#team .fuad-team-banner img"));
    assert.ok(!document.querySelector("#team .fuad-team-banner"));
    const big = document.querySelector("#team .fuad-team-pic-xl");
    assert.equal(big.classList.contains("fuad-phone-only"), false);
    assert.ok(!big.querySelector("source"));
    fail(big.querySelector("img"));
    assert.ok(document.querySelector("#team .fuad-team-pic-xl") === big);
    assert.ok(big.classList.contains("fuad-team-initials"));
    assert.equal(big.textContent, "A");

    document.getElementById("post").innerHTML = `<span class="fuad-post-avatar"><img src="${DATA}icons/0002.webp" data-fuad-upload="https://i.example/beta.gif"></span>`;
    fail(document.querySelector("#post img"));
    assert.equal(document.querySelector("#post img").getAttribute("src"), "https://i.example/beta.gif");
});

test("a board post's badge is the poster's still, MFL's upload kept for if it won't load", () => {
    const doc = parseHTML(readFileSync(new URL("./fixtures/pages/member/mb-topic_show.html", import.meta.url), "utf8")).document;
    useTeamPictures({dataBase: DATA, database, doc});
    assert.equal(restyleTopic(doc), true);
    const avatar = doc.querySelector(".fuad-post-avatar img");
    assert.equal(avatar.getAttribute("src"), `${DATA}icons/${stillFile("0001", "https://www44.myfantasyleague.com/fflnetdynamic2026/48571_franchise_icon0001.png")}`);
    assert.match(avatar.getAttribute("data-fuad-upload"), /48571_franchise_icon0001\.png$/);
});

test("a league with no published data shows no stills in lists, and its team's page still has the uploads", () => {
    const {document} = parseHTML("<html><body></body></html>");
    useTeamPictures({dataBase: null, database, doc: document});
    assert.equal(iconMarkup("0001"), "");
    // nor initials, which stand in for an icon its lists don't show
    assert.equal(iconMarkup("0003"), "");
    assert.equal(stillOf("0001"), "");
    assert.match(teamPicturesMarkup("0001").icon, /icon0001\.png/);
    useTeamPictures({dataBase: DATA, database, doc: document});
});
