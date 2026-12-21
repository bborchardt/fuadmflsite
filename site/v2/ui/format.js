// How v2 writes amounts, counts and times, the same on every screen

import {cents} from "../lib/payouts.js";
import {TIME_ZONE, zoneLabel} from "../lib/zone.js";

export {cents, ordinal} from "../lib/payouts.js";

// "$12", "$12.50", "$0.01"
export function money(amount) {
    const value = cents(Number(amount));
    return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

// an amount in millions, as NFL contracts are: "$55.0M", or "$915K" under a million
export function millions(amount) {
    const thousands = Math.round(amount * 1000);
    return thousands >= 1000 ? `$${(thousands / 1000).toFixed(1)}M` : `$${thousands}K`;
}

// "12.5" to `digits` places; "—" for a number not known (NaN: lib/mfl.js numberOf)
export const figure = (value, digits = 0) => (typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—");

// cap used within this many dollars of the cap reads as tight (Rosters, Moves)
export const CAP_TIGHT = 10;

export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;


// a time's "p.m." kept with it, where a narrow column breaks a line: "Sun 12:00\u00a0p.m."
export const oneLineTimes = (text) => String(text).replace(/\b(\d{1,2}:\d{2}) ([ap]\.m\.)/g, "$1\u00a0$2");

// a contract's length: "1 yr", "3 yrs"
export const yearsText = (years) => `${years} yr${years === 1 ? "" : "s"}`;
// a rostered player's years as every view writes them: "2 yrs", the commissioner's "RFA" (no salary
// shown), or "length due" (draft day or an add's hour; lib/league.js markContracts)
export const contractYears = (player) => (player.years > 0 ? yearsText(player.years) : player.lengthDue ? "length due" : "RFA");

// "Thu Oct 8"
export const dayText = (seconds) => new Date(seconds * 1000).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric", timeZone: TIME_ZONE}).replace(",", "");
// Winners' and Accounting's money: always to the cent, thousands separated ("$1,234.50", "−$15.00"); "—" not known
export const ledger = (value) => (typeof value !== "number" || !Number.isFinite(value) ? "—"
    : `${value < 0 ? "−" : ""}$${Math.abs(value).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`);

// "2026-10-08", the league's day, as a spreadsheet reads a date
export function isoDate(seconds) {
    const parts = new Intl.DateTimeFormat("en-US", {year: "numeric", month: "2-digit", day: "2-digit", timeZone: TIME_ZONE}).formatToParts(new Date(seconds * 1000));
    const part = (type) => parts.find((each) => each.type === type).value;
    return `${part("year")}-${part("month")}-${part("day")}`;
}
// "Oct 8"
export const dateText = (seconds) => new Date(seconds * 1000).toLocaleDateString("en-US", {month: "short", day: "numeric", timeZone: TIME_ZONE});
// "7:42 p.m.", or "7:42 p.m. CT" where the device's clock differs
export const clock = (seconds) => new Date(seconds * 1000).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE})
    .replace(/\s?AM$/, " a.m.").replace(/\s?PM$/, " p.m.") + zoneLabel(seconds);
// "Thu Oct 8, 7:42 p.m."
export const whenText = (seconds) => `${dayText(seconds)}, ${clock(seconds)}`;
// "Sun 7:42 p.m."
export const weekdayClock = (seconds) => `${new Date(seconds * 1000).toLocaleDateString("en-US", {weekday: "short", timeZone: TIME_ZONE})} ${clock(seconds)}`;

// trade values: "10,980", a dash for none
export const valueText = (value) => (value === null || value === undefined ? "—" : value.toLocaleString("en-US"));

// "▲ 1,129 in 30 days", or null without a trend
export function trendText(trend) {
    if (trend === null || trend === undefined) {
        return null;
    }
    return trend === 0 ? "No change in 30 days" : `${trend > 0 ? "▲" : "▼"} ${Math.abs(trend).toLocaleString("en-US")} in 30 days`;
}

// "Dec 5": the day the values were asked for, in the member's time
export const askedDay = (asked) => new Date(asked).toLocaleDateString("en-US", {month: "short", day: "numeric"});
