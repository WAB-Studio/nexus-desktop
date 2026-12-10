import type { Request } from "./protocol.js";

// The system prompt and the schema depend only on the modules, never on the phrase, so a Claude Code
// process can be started with them before the phrase arrives (see session.ts).

/**
 * The structured output: one variant per action, with the action's own schema as the payload, so
 * Claude can only answer with a typed command. Rust validates it again before showing the card.
 */
export function replySchema(request: Request): Record<string, unknown> {
  const variants: object[] = request.modules.flatMap((module) =>
    module.actions.map((action) =>
      variant({
        kind: { const: "command" },
        module: { const: module.id },
        action: { const: action.name },
        payload: withoutExtensions(action.schema) as object,
        labels: { type: "object", additionalProperties: { type: "string" } },
        notes: { type: "object", additionalProperties: { type: "string" } },
      }),
    ),
  );
  if (request.modules.length > 1) {
    const ids = request.modules.map((m) => m.id);
    variants.push(
      variant({
        kind: { const: "choices" },
        modules: { type: "array", items: { enum: ids }, minItems: 2, maxItems: 3 },
      }),
    );
  }
  // A module picked from the choices is the decision (RF-04): no answer, so the same question can't come back.
  if (!request.picked) variants.push(variant({ kind: { const: "answer" }, text: { type: "string" } }));
  return {
    type: "object",
    properties: { reply: { anyOf: variants } },
    required: ["reply"],
    additionalProperties: false,
  };
}

/**
 * Claude Code's strict structured output rejects keywords it doesn't know: the card's `x-card` (display only)
 * `dependentRequired` (WordBook's sentence + translation) and `format` (a date's pattern says enough). Nexus still
 * checks the full schema on confirm.
 */
const UNSUPPORTED = new Set(["dependentRequired", "format"]);

function withoutExtensions(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutExtensions);
  if (!schema || typeof schema !== "object") return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !key.startsWith("x-") && !UNSUPPORTED.has(key))
      .map(([key, value]) => [key, withoutExtensions(value)]),
  );
}

function variant(properties: Record<string, object>): object {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

export function systemPrompt(request: Request): string {
  const modules = request.modules
    .map((m) => `## Module ${m.id}\nActions: ${m.actions.map((a) => a.name).join(", ")}\n${m.rules}`)
    .join("\n\n");
  return `You are the command bar of Nexus, a desktop app that writes to the user's apps.
Turn the user's phrase into exactly one reply through the structured output:
- "command": the module and action it asks for, with the payload filled from the phrase, and its labels.
- "choices": only when you cannot tell which module it is for; the 2 or 3 most likely, most likely first.
- "answer": when it is a question. Look the data up with the available tools, which only read, and answer
  briefly in the language of the phrase. Never claim to have changed anything.
A correction of the current card, or a phrase for a single module, always ends in a command.
A phrase that could be for more than one module is "choices", never an answer asking which.
Never invent values the phrase does not give or imply; leave optional fields out instead. An amount is never
made up: when a write needs one and the phrase gives none, or gives zero or a negative one, reply with an "answer"
asking for it, never with a placeholder such as 1 cent. Text the user gives for a field (a note's body, a
description) is never shortened silently: if you leave part of it out, say so in that field's note.
Ids a payload needs (accounts, categories…) come from the read-only tools, which you may call before a command too.
A phrase that asks to write something never ends in an "answer". When a name in it (an account, a category…)
matches nothing you read, use the closest one and say so in its note, e.g. "no AMEX found": the user picks the right
one on the card. This holds even where a module's rules below say to answer instead.
The labels are what the card shows the user instead of raw values, keyed by JSON Pointer into the payload
("/fromAccountId", "/splits/0/categoryId"): for every id, the name you read for it; for every amount in integer
cents, always its ISO 4217 currency ("COP") and nothing else, the account's when the phrase doesn't say it. A label
is only the name or the currency: never a comment. They are only shown, never saved.
The notes are short doubts for the user, keyed by the JSON Pointer of the field they are about, in the language of
the phrase: a name that matched nothing, a date that doesn't exist and was replaced. Leave them empty when there is
no doubt.

${modules}`;
}

export function userPrompt(request: Request): string {
  const now = `Now is ${new Date().toString()}.`;
  if (!request.current) return `${now}
${request.text}`;
  return `${now}
The card currently shows this command and its labels:
${JSON.stringify(request.current)}
Apply the user's correction to it and reply with the corrected command: ${request.text}`;
}
