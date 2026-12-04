// The name the daily job publishes a team icon's still under (jobs/team-icons.mjs), and the one v2's
// lists ask for: its team's and its upload's, so a past season's page, whose icon may be another,
// finds the still only if it's the same one. Outside every version, as each one's lists and the job
// must agree on it.

// FNV-1a, 32 bits, in hex: short and the same in Node and every browser v2 runs in
const hash = (text) => {
    let value = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
        value ^= text.charCodeAt(index);
        value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value.toString(16).padStart(8, "0");
};

export const stillFile = (team, upload) => `${team}-${hash(String(upload).trim())}.webp`;
