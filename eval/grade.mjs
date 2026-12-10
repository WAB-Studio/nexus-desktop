// Compares a sidecar reply with a phrase's expectation. Only the fields the phrase names are checked; a value can
// be exact or one of these matchers:
//   { "$in": [a, b] }   any of them          { "$has": "text" }  a string containing it (case and accents ignored)
//   { "$date": -1 }     today plus N days    { "$absent": true } the field is left out
// An array matches when it has the same length and each expected item matches a different actual item.

const fold = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function localDate(offsetDays) {
  const day = new Date();
  day.setDate(day.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Mismatches between `expected` and `actual`, as `path: expected vs actual` strings; empty when it matches. */
export function diff(expected, actual, path = "") {
  const show = (value) => (value === undefined ? "(absent)" : JSON.stringify(value));
  const miss = [`${path || "/"}: want ${JSON.stringify(expected)}, got ${show(actual)}`];
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    if ("$in" in expected) return expected.$in.some((e) => !diff(e, actual).length) ? [] : miss;
    if ("$has" in expected) return typeof actual === "string" && fold(actual).includes(fold(expected.$has)) ? [] : miss;
    if ("$date" in expected) return actual === localDate(expected.$date) ? [] : miss;
    if ("$absent" in expected) return actual === undefined ? [] : miss;
    if (!actual || typeof actual !== "object") return miss;
    return Object.keys(expected).flatMap((key) => diff(expected[key], actual[key], `${path}/${key}`));
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return miss;
    const free = [...actual];
    for (const item of expected) {
      const at = free.findIndex((candidate) => !diff(item, candidate).length);
      if (at < 0) return miss;
      free.splice(at, 1);
    }
    return [];
  }
  return actual === expected ? [] : miss;
}

/** `expect` is `module.action`, `choices` or `answer`; `also` lists other acceptable outcomes. */
export function grade(phrase, outcome) {
  if (outcome.error) return [`error ${outcome.error.kind}: ${outcome.error.message}`];
  const reply = outcome.reply;
  const options = [{ expect: phrase.expect, payload: phrase.payload }, ...(phrase.also ?? [])];
  let best;
  for (const option of options) {
    const problems = check(option, reply);
    if (!problems.length) return [];
    best ??= problems;
  }
  return best;
}

function check({ expect, payload }, reply) {
  if (expect === "answer" || expect === "choices") {
    return reply.kind === expect ? [] : [`kind: want ${expect}, got ${describe(reply)}`];
  }
  const got = describe(reply);
  if (got !== expect) return [`command: want ${expect}, got ${got}`];
  return payload ? diff(payload, oneCategory(reply.payload)) : [];
}

/** A single category for the whole amount, given as `categoryId` or as splits that all share it, is the same. */
function oneCategory(payload) {
  const categories = new Set(payload?.splits?.map((split) => split.categoryId));
  if (payload?.categoryId || categories.size !== 1) return payload;
  return { ...payload, categoryId: [...categories][0] };
}

const describe = (reply) => (reply.kind === "command" ? `${reply.module}.${reply.action}` : reply.kind);
