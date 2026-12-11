// Where each voice can be heard alone, as Meeting Transcriber's speaker map finds it: the parts of its turns that no
// other voice talks over, to play as samples in Participants.
import type { Line } from "./entries";

/** How long a sample plays at most. */
export const SAMPLE_MS = 15_000;
/** Samples of one voice: the main one and up to two "other stretches". */
const MOST_CLIPS = 3;

export type Clip = { from: number; to: number };
type Piece = Clip & { ordinal: number };

/** `[start, end]` with every other voice's turn cut out of it. */
function alone(line: Line, others: Line[]): Piece[] {
  let pieces: Clip[] = [{ from: line.ms, to: line.endMs }];
  for (const other of others)
    pieces = pieces.flatMap((piece) =>
      other.endMs <= piece.from || other.ms >= piece.to
        ? [piece]
        : [
            ...(other.ms > piece.from ? [{ from: piece.from, to: other.ms }] : []),
            ...(other.endMs < piece.to ? [{ from: other.endMs, to: piece.to }] : []),
          ],
    );
  return pieces.filter((piece) => piece.to > piece.from).map((piece) => ({ ...piece, ordinal: line.ordinal }));
}

/** The turns of `others` (sorted by start; none longer than `longest`) that overlap `line`: a binary search for the first one that may, instead
 * of every turn of the meeting for every line, which froze Participants on a long meeting. */
function overlapping(line: Line, others: Line[], longest: number): Line[] {
  let low = 0;
  let high = others.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (others[mid].ms < line.ms - longest) low = mid + 1;
    else high = mid;
  }
  const found: Line[] = [];
  for (let i = low; i < others.length && others[i].ms < line.endMs; i++)
    if (others[i].endMs > line.ms) found.push(others[i]);
  return found;
}

const longestFirst = (a: Piece, b: Piece) => b.to - b.from - (a.to - a.from) || a.from - b.from;
const offered = (piece: Clip): Clip => ({ from: piece.from, to: Math.min(piece.to, piece.from + SAMPLE_MS) });

/**
 * A voice's samples: its longest stretch heard alone (`null` when somebody always spoke over it) and, when that one
 * is shorter than a full sample, up to two more from other turns, in the order they were said.
 */
export function clipsOf(voice: string, lines: Line[]): { clip: Clip | null; more: Clip[] } {
  const others = lines.filter((line) => line.speaker !== voice).sort((a, b) => a.ms - b.ms);
  const longest = others.reduce((most, other) => Math.max(most, other.endMs - other.ms), 0);
  const pieces = lines
    .filter((line) => line.speaker === voice)
    .flatMap((line) => alone(line, overlapping(line, others, longest)));
  if (pieces.length === 0) return { clip: null, more: [] };
  const main = [...pieces].sort(longestFirst)[0];
  if (main.to - main.from >= SAMPLE_MS) return { clip: offered(main), more: [] };
  const earliest = Math.min(...pieces.map((piece) => piece.from));
  const perTurn = new Map<number, Piece>();
  for (const piece of [...pieces].sort(longestFirst))
    if (piece.ordinal !== main.ordinal && piece.from !== earliest && !perTurn.has(piece.ordinal))
      perTurn.set(piece.ordinal, piece);
  const more = [...perTurn.values()]
    .sort(longestFirst)
    .slice(0, MOST_CLIPS - 1)
    .sort((a, b) => a.from - b.from)
    .map(offered);
  return { clip: offered(main), more };
}
