import type { Step } from "../api/interpret";

/** RF-74: the i18n key and values that name what Claude is doing, from the tool it calls; null keeps "Thinking…". */
export function stepText(step: Step): [string, Record<string, string>] | null {
  const [, server, tool] = step.tool.split("__");
  if (step.tool === "StructuredOutput") return ["bar.steps.reply", {}];
  if (!server || !tool) return null;
  if (server === "screen") return ["bar.steps.screen", {}];
  if (server !== "pc") return ["bar.steps.read", { module: server }];
  if (tool === "open") return step.target ? ["bar.steps.open", { target: step.target }] : ["bar.steps.openAny", {}];
  const keys: Record<string, string> = {
    window: "bar.steps.window",
    media: "bar.steps.media",
    clipboard_read: "bar.steps.clipboardRead",
    clipboard_write: "bar.steps.clipboardWrite",
    nexus: "bar.steps.nexus",
  };
  return keys[tool] ? [keys[tool], {}] : null;
}
