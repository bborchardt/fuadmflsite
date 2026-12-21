// All moves' download (ui/csv-model.js): the moves listed (home-model.js recentMoves', newest first),
// a row a move: its day, kind, team and the sentence the page shows

import {asText, csvText, known} from "./csv-model.js";
import {isoDate} from "./format.js";

export const movesCsv = (moves) => csvText([["Date", "Kind", "Team", "Move"],
    ...moves.map((move) => [known(move.at) ? isoDate(move.at) : "", move.kind || "", asText(move.team), asText(move.what)])]);

export const movesLabel = (count) => `Download ${count === 1 ? "this move" : `these ${count} moves`}`;
