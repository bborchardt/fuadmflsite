const entities = {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#x27;", "`": "&#x60;", "=": "&#x3D;"};

// the characters Handlebars escaped, so output matches the old site
export function esc(value) {
    return String(value === undefined || value === null ? "" : value).replace(/[&<>"'`=]/g, (c) => entities[c]);
}

// MFL's text with its runs of spaces, non-breaking ones too ("League&nbsp;Calendar"), as one space
export const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();

// "All Hands on Beck" → "AH"
export function initials(name) {
    return String(name || "").split(/\s+/).filter((word) => /^[A-Za-z0-9]/.test(word)).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}

const ENTITIES = {amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–"};

// markup as plain text: tags dropped, a <br> a space, entities decoded, spaces run together
export function text(markup) {
    return String(markup || "")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code) => {
            if (code[0] === "#") {
                const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
                return Number.isFinite(number) ? String.fromCodePoint(number) : whole;
            }
            return code.toLowerCase() in ENTITIES ? ENTITIES[code.toLowerCase()] : whole;
        })
        .replace(/\s+/g, " ")
        .trim();
}
