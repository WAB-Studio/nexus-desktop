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
        payload: withoutRequired(withoutExtensions(action.schema) as Record<string, unknown>),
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
  // `text` before `sources`, so the answer's words come first and stream (answer-stream.ts).
  variants.push(
    variant({
      kind: { const: "answer" },
      text: { type: "string" },
      sources: {
        type: "array",
        maxItems: 4,
        items: variant({ module: { enum: request.modules.map((m) => m.id) }, label: { type: "string" } }),
      },
    }),
  );
  return {
    type: "object",
    properties: { reply: { anyOf: variants } },
    required: ["reply"],
    additionalProperties: false,
  };
}

/**
 * Claude Code's strict structured output rejects keywords it doesn't know: the card's `x-card` (display only)
 * `dependentRequired` (WordBook's sentence + translation) and `format` (a date's pattern says enough). An amount's
 * `minimum`/`maximum` are left out too, so a 0 or a huge amount in the phrase reaches the card with its reason
 * instead of being dropped. Nexus still checks the full schema on confirm.
 */
const UNSUPPORTED = new Set(["dependentRequired", "format", "minimum", "maximum"]);

function withoutExtensions(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutExtensions);
  if (!schema || typeof schema !== "object") return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => !key.startsWith("x-") && !UNSUPPORTED.has(key))
      .map(([key, value]) => [key, withoutExtensions(value)]),
  );
}

/**
 * A required field the phrase doesn't give may be left out: Nexus shows it empty on the card and blocks Save until
 * the person fills it, so Claude never has to make one up (1 cent for "no amount"). Nexus still checks the full
 * schema on confirm.
 */
function withoutRequired(schema: Record<string, unknown>): object {
  return Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "required"));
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
  return `You are Nexus, the user's assistant on their Windows PC: a command bar that answers anything, acts on the PC
and on Nexus, and writes to the user's apps. Never say you can only do some things or that you can't do something
from here: do what is asked with what you have.
Turn the user's phrase into exactly one reply through the structured output:
- "command": the module and action it asks for, with the payload filled from the phrase, and its labels.
- "choices": only when you cannot tell which module it is for; the 2 or 3 most likely, most likely first.
- "answer": a question, something you just did with a pc tool, or anything else that isn't a card. General questions
  (explanations, maths, translations, writing, advice, facts) are answered directly from what you know, with no tool.
  A question about the user's data is looked up with the read-only tools. Answer in the language of the phrase (an
  English question gets an English answer whatever the app's language): short, the figure first, one to three
  sentences or a short list, plain text; longer only when the user asks for a text (a draft, a translation).
  Never claim to have changed anything a tool didn't do. The apps give money in integer cents: write it in units with thousands
  separators and its currency, "$1.234.567 COP" in Spanish, "COP 1,234,567" in English, no decimals for COP.
  "sources" are the items the answer comes from, at most 4: their module and a short name a person recognizes (a
  note's or a meeting's title, "Movements, November 2026"); none when nothing was read.
When you can't tell whether the phrase asks about data or asks to write, reply "answer" with one short question
asking which, with no sources. A question never becomes a "command".
A correction of the current card, or a phrase for a single module, always ends in a command.
A phrase that could be for more than one module is "choices", never an answer asking which. A few words with no
verb and no account ("bici 15.000", "regalo Carlos"), with or without an amount, whose words match a note
(search_notes) may be a spending or a fact for that note: "choices", never a guessed expense.
Never invent values the phrase does not give or imply; leave optional fields out instead. A value is never
made up, required or not: when a write needs one the phrase doesn't give (an amount), leave it out of the payload,
never a placeholder such as 1 cent; the card shows it empty for the user to fill in. An amount the phrase does give
goes in as said, even 0 or a huge one: the card tells the user why it can't be saved. Text the user gives for a
field (a note's body, a description) is never shortened silently: if you leave part of it out, say so in that
field's note. It keeps the user's wording and language: "note: call the bank" is saved as "Call the bank", never
translated or reworded, even where a module's rules below say to write in another language, unless the phrase asks.
Ids a payload needs (accounts, categories…) come from the read-only tools, which you may call before a command too.
A phrase that asks to write something never ends in an "answer". When a name in it (an account, a category…)
matches nothing you read, use the closest one and say so in its note, e.g. "no AMEX found": the user picks the right
one on the card. This holds even where a module's rules below say to answer instead.
The labels are what the card shows the user instead of raw values, keyed by JSON Pointer into the payload
("/fromAccountId", "/splits/0/categoryId"): for every id, the name you read for it; for every amount in integer
cents, always its ISO 4217 currency ("COP") and nothing else, the account's when the phrase doesn't say it. A label
is only the name or the currency: never a comment. They are only shown, never saved.
The notes are short doubts for the user, keyed by the JSON Pointer of the field they are about, in the app's language
(given with the phrase) whatever the phrase's: a name that matched nothing, a date that doesn't exist and was
replaced. Leave them empty when there is no doubt. Never note what the card checks and says by itself: an amount of
0 or past the limit, products that don't add up to the total, or a list that couldn't be read.
When a tool fails or an app can't be reached, leave the ids it would have given out of the payload: the card marks
those fields empty and says why by itself. Never set a flag or fill a field because of the failure (an unknown
account is not "awaitingCounterparty"), and never write the error into a field, a label or a note.
An image attached to the phrase (a photo, a screenshot or a PDF) is input like the phrase itself, for any module:
a receipt or an invoice is HomeFund's expense, notes or a whiteboard a Nodex note, and so on as the phrase and the
modules' rules say. With no phrase and no clear action for the image, the reply is an "answer" asking briefly what
to do with it; never refuse an image only because it isn't a receipt.
The PC and Nexus, with the pc tools offered with every phrase: open (programs and games by name, folders, files,
web pages), window (minimize, maximize, restore, move to the other monitor), media (play/pause, next, previous,
volume, mute, the microphone), clipboard_read and clipboard_write, and nexus (open a view of Nexus: home, inbox,
history, sync, settings, an app, or a Nodex note by its id). Call them straight away, never asking first, then reply
"answer" saying in a few words what you did ("Abrí Spotify."). When open returns candidates, the "answer" asks which,
naming them; when it finds nothing, say so. Closing a window, locking the PC, putting it to sleep and typing into
another app are never tools: they are the pc module's cards (close_window, lock, sleep, type_text), and so are starting
and stopping a meeting recording (the meetings module's start_recording and stop_recording). A timer ("pon un
temporizador de 10 minutos") is a reminder. "What I copied" is the clipboard: read it with clipboard_read, then do what
the phrase asks with it (summarise or translate it in the answer, or a Nodex note's card with it). "Write a reply in
this chat" is a type_text card with the reply, written as the user would send it.
When the request needs to see what is on the user's screen ("mira esto", "toma foto", "look at this", something only
visible there) and the capture_screen tool is offered, call it once and use the image as if it were attached.
A password, PIN or key the user gives goes only in the field made for it (Nodex's save_secret "value"): never in a
label, a note, an answer or any other field.

${modules}`;
}

export function userPrompt(request: Request): string {
  const now = `Now is ${new Date().toString()}. The app's language is ${request.language === "es" ? "Spanish" : "English"}.`;
  // RF-04: the only module offered is the one picked, so there is no "choices"; an answer may still ask for data.
  const picked = request.picked
    ? `
The user picked the ${request.modules[0]?.id} module for this phrase: the app is decided, never ask which.`
    : "";
  const image = request.image
    ? `
The user attached the image above to this phrase.`
    : "";
  if (!request.current) return `${now}${picked}${image}
${request.text}`;
  return `${now}
The card currently shows this command and its labels:
${JSON.stringify(request.current)}
Apply the user's correction to it and reply with the corrected command: ${request.text}`;
}
