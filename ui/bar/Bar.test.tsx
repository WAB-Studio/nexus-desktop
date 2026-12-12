// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { hideBar, showBarResult } from "../api/bar";
import type { BarReply, CardProblems, Command } from "../api/interpret";
import i18n from "../i18n";
import { Bar } from "./Bar";

// The bar's blur handler, to hide it as a click outside does.
const blur = vi.hoisted(() => ({ current: () => {} }));

vi.mock("../api/bar", () => ({
  hideBar: vi.fn(),
  fitBarTo: () => () => {},
  onPhrase: () => Promise.resolve(() => {}),
  onBarBlur: (handler: () => void) => {
    blur.current = handler;
    return Promise.resolve(() => {});
  },
  onBarShown: () => Promise.resolve(() => {}),
  openMainWindow: () => Promise.resolve(),
  barFocusLeftNexus: () => Promise.resolve(true),
  logBarKept: () => Promise.resolve(),
  reportBarState: () => {},
  showBarResult: vi.fn(() => Promise.resolve()),
}));

afterEach(() => {
  cleanup();
  vi.mocked(hideBar).mockClear();
  vi.mocked(showBarResult).mockClear();
});

const command: Command = {
  id: "5f0c7e2e-1c1e-4a1a-9a51-6a3c4b8f0d11",
  module: "homefund",
  action: "expense",
  payload: { amount: 41000, description: "lunch" },
};

// The core's answer to `card_problems` (its rules are tested in `src-tauri/tests/homefund_cards.rs`).
const clear: CardProblems = { canSave: true, missing: [], amounts: {}, splitsGap: null, currency: null };
const withoutChecks = (calls: { cmd: string; args: unknown }[]) => calls.filter(({ cmd }) => cmd !== "card_problems");
const checks = (calls: (string | { cmd: string })[]) =>
  calls.filter((call) => (typeof call === "string" ? call : call.cmd) === "card_problems").length;
// The interpret args without the answer's text channel (RF-05).
function phraseArgs(args: unknown) {
  const { onText: _, ...rest } = args as Record<string, unknown>;
  return rest;
}

function typeAndEnter(text: string) {
  const input = screen.getByRole("textbox", { name: i18n.t("bar.input") });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
  return input;
}

test("phrase → thinking → card → Enter confirms the command and closes the bar", async () => {
  let answer: (reply: BarReply) => void = () => {};
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: cmd === "interpret" ? phraseArgs(args) : args });
    if (cmd === "interpret") return new Promise((resolve) => (answer = resolve));
    if (cmd === "card_problems") return clear;
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByText(i18n.t("bar.thinking"));
  // Enter while thinking is ignored: the phrase isn't queued again.
  fireEvent.keyDown(input, { key: "Enter" });
  answer({
    kind: "card",
    card: {
      command,
      labels: {},
      fields: [
        { name: "amount", value: 41000 },
        { name: "description", value: "lunch" },
      ],
      formats: {},
    },
  });
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(hideBar).toHaveBeenCalled());
  expect(withoutChecks(calls)).toEqual([
    { cmd: "interpret", args: { text: "41000 lunch", previous: null, current: null, module: null, asSecret: false, image: null, pasted: null } },
    { cmd: "confirm", args: { command, labels: {} } },
  ]);
});

test("RF-01: after Enter a click outside keeps the card; Close hides it without cancelling and the result comes back", async () => {
  let answer: (reply: BarReply) => void = () => {};
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "interpret") return new Promise((resolve) => (answer = resolve));
  }, { shouldMockEvents: true });
  render(<Bar />);

  typeAndEnter("41000 lunch");
  await screen.findByText(i18n.t("bar.thinking"));
  blur.current();
  await new Promise((resolve) => setTimeout(resolve));
  expect(hideBar).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: i18n.t("bar.close") }));
  expect(hideBar).toHaveBeenCalled();
  answer({ kind: "card", card: { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} } });
  await screen.findByDisplayValue("lunch");
  await waitFor(() => expect(showBarResult).toHaveBeenCalled());
  expect(calls).not.toContain("cancel_interpret");
});

test("R7-15: a card closed unconfirmed doesn't come back; its phrase does, and the next phrase is a new interpretation", async () => {
  const interpreted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "interpret") return;
    interpreted.push(phraseArgs(args));
    return {
      kind: "card",
      card: { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} },
    };
  }, { shouldMockEvents: true });
  render(<Bar />);

  typeAndEnter("41000 lunch");
  await screen.findByDisplayValue("lunch");
  fireEvent.click(screen.getByRole("button", { name: i18n.t("bar.close") }));
  expect(hideBar).toHaveBeenCalled();
  await screen.findByDisplayValue("41000 lunch");
  expect(screen.queryByDisplayValue("lunch")).toBeNull();
  expect(showBarResult).not.toHaveBeenCalled();

  typeAndEnter("25000 taxi");
  await waitFor(() => expect(interpreted).toHaveLength(2));
  expect(interpreted[1]).toEqual({ text: "25000 taxi", previous: null, current: null, module: null, asSecret: false, image: null, pasted: null });
});

test("choices: picking a module interprets the phrase again for that module; a follow-up keeps the answer", async () => {
  const replies: BarReply[] = [
    { kind: "choices", modules: ["nodex", "wordbook"] },
    { kind: "answer", text: "Saved notes: 3", sources: [] },
    { kind: "answer", text: "The last one: Panels", sources: [] },
  ];
  const interpreted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "interpret") {
      interpreted.push(phraseArgs(args));
      return replies.shift();
    }
  }, { shouldMockEvents: true });
  render(<Bar />);

  typeAndEnter("panels");
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("wordbook.name") }));

  await screen.findByText("Saved notes: 3");
  // RF-03: a follow-up after a text answer carries that exchange.
  typeAndEnter("the last one?");
  await waitFor(() => expect(interpreted).toHaveLength(3));
  expect(interpreted).toEqual([
    { text: "panels", previous: null, current: null, module: null, asSecret: false, image: null, pasted: null },
    { text: "panels", previous: null, current: null, module: "wordbook", asSecret: false, image: null, pasted: null },
    { text: "the last one?", previous: { phrase: "panels", answer: "Saved notes: 3" }, current: null, module: null, asSecret: false, image: null, pasted: null },
  ]);
});

test("card: ids show their names and are picked from a list, amounts show as money and stay integer cents", async () => {
  const payment: Command = {
    ...command,
    action: "debt_payment",
    payload: { amountCents: 50_000_000, fromAccountId: "acc-bank", toAccountId: "acc-amex" },
  };
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "interpret")
      return {
        kind: "card",
        card: {
          command: payment,
          labels: { "/fromAccountId": "Bancolombia", "/toAccountId": "AMEX", "/amountCents": "COP" },
          fields: Object.entries(payment.payload).map(([name, value]) => ({ name, value })),
          formats: {
            amountCents: { kind: "money" },
            fromAccountId: { kind: "options", tool: "list_accounts", label: "name" },
            toAccountId: { kind: "options", tool: "list_accounts", label: "name" },
          },
        },
      } satisfies BarReply;
    if (cmd === "card_problems") return clear;
    if (cmd === "card_options")
      return [
        { id: "acc-bank", label: "Bancolombia" },
        { id: "acc-nu", label: "Nu" },
        { id: "acc-amex", label: "AMEX" },
      ];
  });
  render(<Bar />);

  const input = typeAndEnter("pagué 500 mil a la AMEX desde Bancolombia");
  const from = await screen.findByRole("combobox", { name: i18n.t("homefund.fields.fromAccountId") });
  await waitFor(() => expect(from.textContent).toBe("Bancolombia"));
  const amount = screen.getByRole("textbox", { name: i18n.t("homefund.fields.amountCents") });
  expect((amount as HTMLInputElement).value).toBe(
    new Intl.NumberFormat(i18n.language, { style: "currency", currency: "COP", minimumFractionDigits: 0 }).format(500_000),
  );

  fireEvent.click(from);
  fireEvent.click(screen.getByRole("option", { name: "Nu" }));
  fireEvent.change(amount, { target: { value: "450.000,5" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(calls.some((c) => c.cmd === "confirm")).toBe(true));
  expect(calls).toContainEqual({
    cmd: "card_options",
    args: { module: "homefund", action: "debt_payment", field: "fromAccountId" },
  });
  // The app gets the picked id and the amount in integer cents; the labels are only kept for the history.
  expect(calls.filter((c) => c.cmd === "confirm").at(-1)?.args).toEqual({
    command: { ...payment, payload: { ...payment.payload, amountCents: 45_000_050, fromAccountId: "acc-nu" } },
    labels: { "/amountCents": "COP", "/fromAccountId": "Nu", "/toAccountId": "AMEX" },
  });
});

test("an amount in another currency than its account's blocks Save until it is typed again", async () => {
  const coffee: Command = {
    ...command,
    // Its own id: the card's lists are read once per command.
    id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    payload: { amountCents: 123_456, fromAccountId: "acc-card", description: "Café" },
  };
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "interpret")
      return {
        kind: "card",
        card: {
          command: coffee,
          labels: { "/amountCents": "EUR", "/fromAccountId": "Test card" },
          fields: Object.entries(coffee.payload).map(([name, value]) => ({ name, value })),
          formats: {
            amountCents: { kind: "money" },
            fromAccountId: { kind: "options", tool: "list_accounts", label: "name" },
          },
        },
      } satisfies BarReply;
    if (cmd === "card_options") return [{ id: "acc-card", label: "Test card", currency: "COP" }];
    if (cmd === "card_problems") {
      const { labels, currencies } = (args as { card: { labels: Record<string, string>; currencies: Record<string, string> } }).card;
      const euros = labels["/amountCents"] === "EUR" && currencies["/fromAccountId"] === "COP";
      return euros ? { ...clear, canSave: false, currency: { amount: "EUR", account: "COP", sent: "COP" } } : clear;
    }
  });
  render(<Bar />);

  const input = typeAndEnter("gasté 1.234,56 € en café con la tarjeta");
  await screen.findByText(i18n.t("bar.errors.currency", { account: "COP", amount: "EUR", sent: "COP" }));
  const asked = checks(calls);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(checks(calls)).toBeGreaterThan(asked));
  expect(calls.map(({ cmd }) => cmd)).not.toContain("confirm");

  fireEvent.change(screen.getByRole("textbox", { name: i18n.t("homefund.fields.amountCents") }), {
    target: { value: "5.400.000" },
  });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(calls.some((c) => c.cmd === "confirm")).toBe(true));
  expect(calls.filter((c) => c.cmd === "confirm").at(-1)?.args).toEqual({
    command: { ...coffee, payload: { ...coffee.payload, amountCents: 540_000_000 } },
    labels: { "/amountCents": "COP", "/fromAccountId": "Test card" },
  });
});

test("app down: a picker says its list couldn't load, Claude's guess is never sent and Save waits", async () => {
  const taxi: Command = {
    ...command,
    id: "0b6f3c2a-8d4e-4f1a-b2c3-7e9d1a2b3c4d",
    payload: { amountCents: 1_200_000, fromAccountId: "efectivo", categoryId: "Transporte", description: "Taxi" },
  };
  const calls: string[] = [];
  const interpreted: unknown[] = [];
  let down = true;
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === "interpret") interpreted.push(phraseArgs(args));
    if (cmd === "interpret")
      return {
        kind: "card",
        card: {
          command: taxi,
          labels: {},
          fields: Object.entries(taxi.payload).map(([name, value]) => ({ name, value })),
          formats: {
            amountCents: { kind: "money" },
            fromAccountId: { kind: "options", tool: "list_accounts", label: "name" },
            categoryId: { kind: "options", tool: "list_categories", label: "name" },
          },
        },
      } satisfies BarReply;
    if (cmd === "card_options") return down ? Promise.reject({ code: "unavailable", detail: "503" }) : [];
    if (cmd === "card_problems") {
      const { payload } = (args as { card: { command: Command } }).card.command;
      return payload.categoryId ? clear : { ...clear, canSave: false };
    }
  });
  render(<Bar />);

  const input = typeAndEnter("gasté 12000 en taxi en efectivo");
  await waitFor(() => expect(screen.getAllByRole("button", { name: i18n.t("bar.send.retry") })).toHaveLength(2));
  const category = screen.getByRole("combobox", { name: i18n.t("homefund.fields.categoryId") });
  expect(category.textContent).toBe("");
  const asked = checks(calls);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(checks(calls)).toBeGreaterThan(asked));
  expect(calls).not.toContain("confirm");

  // HomeFund is back: Retry reads the card again, with what the phrase gave, against its lists (R4-08).
  down = false;
  fireEvent.click(screen.getAllByRole("button", { name: i18n.t("bar.send.retry") })[0]);
  await waitFor(() => expect(interpreted).toHaveLength(2));
  expect(interpreted[1]).toMatchObject({
    text: "gasté 12000 en taxi en efectivo",
    module: "homefund",
    current: { command: { payload: { fromAccountId: "efectivo", categoryId: "Transporte" } } },
  });

  // Retry went away as it was pressed; Esc still cancels the card from wherever the focus went (R4-09).
  await screen.findByRole("combobox", { name: i18n.t("homefund.fields.categoryId") });
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
});

test("offline: a clear line, the phrase stays to try again and nothing else is called", async () => {
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "interpret") return Promise.reject({ code: "unavailable", detail: "offline" });
  }, { shouldMockEvents: true });
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByText(i18n.t("bar.down.offline"));
  expect((input as HTMLInputElement).value).toBe("41000 lunch");
  // The failure is only recorded in the log (RF-67).
  expect(calls).toEqual(["interpret", "log_ui_events"]);
  expect(hideBar).not.toHaveBeenCalled();
  online.mockRestore();
});

test("app down: the card stays with Retry, which sends the same command and then closes", async () => {
  const card = { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} };
  const confirmed: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "interpret") return { kind: "card", card } satisfies BarReply;
    if (cmd === "card_problems") return clear;
    if (cmd === "confirm") {
      confirmed.push(args);
      if (confirmed.length === 1) return Promise.reject({ code: "unavailable", detail: "down" });
    }
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });

  await screen.findByText(i18n.t("bar.send.unavailable", { module: i18n.t("homefund.name") }));
  // The app may have applied it: the card can't change under the same id, Enter retries it as it is.
  expect(screen.getByDisplayValue("lunch").matches(":disabled")).toBe(true);
  expect(hideBar).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(hideBar).toHaveBeenCalled());
  expect(confirmed).toEqual([{ command, labels: {} }, { command, labels: {} }]);
});

test("saved with HomeFund's warnings: the bar says so and stays open until Esc (RF-11)", async () => {
  const card = { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} };
  const warning = "This category reads like a debt payment";
  mockIPC((cmd) => {
    if (cmd === "interpret") return { kind: "card", card } satisfies BarReply;
    if (cmd === "confirm") return [warning];
    if (cmd === "card_problems") return clear;
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });

  const notice = i18n.t("bar.warnings", { module: i18n.t("homefund.name"), warnings: warning });
  await screen.findByText(notice);
  // Past the moment a plain save closes the bar.
  await new Promise((resolve) => setTimeout(resolve, 800));
  expect(screen.getByText(notice)).toBeTruthy();
  vi.mocked(hideBar).mockClear();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(hideBar).toHaveBeenCalled();
});

test("a person already in HomeFund: the refusal reads in the person's language and the card stays (RF-10)", async () => {
  const card = { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} };
  mockIPC((cmd) => {
    if (cmd === "interpret") return { kind: "card", card } satisfies BarReply;
    if (cmd === "confirm") return Promise.reject({ code: "homefund.errors.personExists", detail: "Ana" });
    if (cmd === "card_problems") return clear;
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("Ana me debe 385 mil desde marzo");
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });

  await screen.findByText(i18n.t("homefund.errors.personExists"));
  expect(screen.getByDisplayValue("lunch")).toBeTruthy();
});

test("dictation: the words show while said, a blur doesn't end it, and the text takes the same path as a typed phrase", async () => {
  const interpreted: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "interpret") {
        interpreted.push(phraseArgs(args));
        return { kind: "answer", text: "ok", sources: [] } satisfies BarReply;
      }
    },
    { shouldMockEvents: true },
  );
  render(<Bar />);

  // What Whisper sends from Rust: the words while they are said, "Transcribing…" after the pause, then the text.
  await waitFor(async () => {
    await emit("dictation-changed", { state: "recording" });
    screen.getByText(i18n.t("dictation.recording"));
  });
  await emit("dictation-changed", { state: "partial", text: "41000" });
  await screen.findByDisplayValue("41000");
  // RF-06: a window taking the focus (a game) never ends the dictation.
  blur.current();
  await emit("dictation-changed", { state: "transcribing" });
  await screen.findByText(i18n.t("dictation.transcribing"));
  expect(hideBar).not.toHaveBeenCalled();
  await emit("dictation-changed", { state: "text", text: "41000 almuerzo" });

  await screen.findByText("ok");
  expect(interpreted).toEqual([{ text: "41000 almuerzo", previous: null, current: null, module: null, asSecret: false, image: null, pasted: null }]);
});

test("Esc while a card is being saved doesn't hide it: the bar says it is saving, then saved (RF-03, RF-39)", async () => {
  const card = { command, labels: {}, fields: [{ name: "description", value: "lunch" }], formats: {} };
  let delivered: () => void = () => {};
  const confirmed: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "interpret") return { kind: "card", card } satisfies BarReply;
    if (cmd === "confirm") {
      confirmed.push(args);
      return new Promise<void>((resolve) => (delivered = resolve));
    }
    if (cmd === "card_problems") return clear;
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });
  const module = i18n.t("homefund.name");
  await screen.findByText(i18n.t("bar.sending", { module }));
  fireEvent.keyDown(input, { key: "Escape" });
  // Enter again doesn't send it twice.
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByDisplayValue("lunch")).toBeTruthy();

  delivered();
  await screen.findByText(i18n.t("bar.saved", { module }));
  expect(confirmed).toHaveLength(1);
});

test("RF-56: 'Hey Nexus' starts clean, shows 'I heard you' and a dictation that ends by itself", async () => {
  mockIPC(() => undefined, { shouldMockEvents: true });
  render(<Bar />);
  // What the last session left in the bar.
  const input = screen.getByRole("textbox", { name: i18n.t("bar.input") });
  fireEvent.change(input, { target: { value: "¿Me escuchas?" } });

  // What the wake-word listener sends from Rust, then the hands-free dictation it started.
  await waitFor(async () => {
    await emit("wake-word-heard", { score: 0.93 });
    screen.getByText(i18n.t("dictation.heard"));
  });
  expect((input as HTMLTextAreaElement).value).toBe("");
  await emit("dictation-changed", { state: "recording" });
  await screen.findByText(i18n.t("dictation.recordingHandsFree"));
});

test("RF-70: several notes are one card; ✕ leaves one out, nothing is sent before Enter, then the batch goes once", async () => {
  const note = (n: number) => ({ title: `Doc ${n}`, folder: "TechSed/Corresur", body: `Summary ${n}.` });
  const batch: Command = { ...command, module: "nodex", action: "notes", payload: { notes: [1, 2, 3].map(note) } };
  const card = { command: batch, labels: {}, fields: [{ name: "notes", value: batch.payload.notes }], formats: { notes: { kind: "batch" as const } } };
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "interpret") return { kind: "card", card } satisfies BarReply;
    if (cmd === "card_problems") return clear;
  }, { shouldMockEvents: true });
  render(<Bar />);

  const input = typeAndEnter("una nota por documento en TechSed › Corresur");
  await screen.findByDisplayValue("Doc 3");
  expect(calls.map(({ cmd }) => cmd)).not.toContain("confirm");
  fireEvent.click(screen.getByRole("button", { name: i18n.t("bar.remove", { item: "2. Doc 2" }) }));
  // The note below keeps its own fields.
  expect(screen.getByRole("button", { name: i18n.t("bar.remove", { item: "2. Doc 3" }) })).toBeTruthy();
  expect(screen.queryByDisplayValue("Doc 2")).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(hideBar).toHaveBeenCalled());
  const sent = { ...batch, payload: { notes: [note(1), note(3)] } };
  expect(withoutChecks(calls).filter(({ cmd }) => cmd === "confirm")).toEqual([{ cmd: "confirm", args: { command: sent, labels: {} } }]);
});
