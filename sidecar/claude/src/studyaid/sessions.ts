import { setTimeout as sleep } from "node:timers/promises";

import type { SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import type { AgentTask, FailCode } from "studyaid-client/agent-task";

import { headers, type Run } from "./core.js";

/** Waits before the second and the third try. */
const RETRY_MS = [1_000, 2_000];
const SEND_TIMEOUT_MS = 30_000;

/**
 * One task's session, kept on the server through the core: read once to resume it, and what the task adds gathered
 * here and sent once, so a session is never left with half a turn.
 */
export class Session {
  private readonly url: string;
  private readonly added: SessionStoreEntry[] = [];
  /** Why the session to resume could not be read. */
  loadFailure: FailCode | null = null;

  constructor(
    private readonly task: AgentTask,
    private readonly run: Run,
    private readonly signedIn: () => Promise<{ email?: string; orgId?: string }>,
  ) {
    this.url = `${run.base}/api/sdk-sessions/`;
  }

  /** Its `projectKey` is this PC's folder, which the server knows nothing about: a session is only its id. */
  readonly store: SessionStore = {
    append: async (_key, entries) => void this.added.push(...entries),
    load: async ({ sessionId }) => {
      this.loadFailure = "network";
      const [answer, account] = await Promise.all([
        fetch(this.url + encodeURIComponent(sessionId), { headers: headers(this.run, this.task.id) }),
        this.signedIn(),
      ]);
      if (answer.status === 404) this.loadFailure = "session_missing";
      if (answer.status === 404) return null;
      if (!answer.ok) throw new Error(`the session could not be read: HTTP ${answer.status}`);
      const entries = withAccount(await answer.text(), account);
      this.loadFailure = null;
      return entries;
    },
  };

  /** Whether the server has everything the task added. The same task sent twice counts once there. */
  async send(sessionId: string): Promise<boolean> {
    if (!this.added.length) return false;
    const body = JSON.stringify({ taskId: this.task.id, entries: withoutAccount(this.added) });
    for (const wait of [...RETRY_MS, null]) {
      const status = await this.post(sessionId, body);
      if (status !== null && status < 300) return true;
      // Refused: the flow was cut, or the server cannot take it. Asking again changes nothing.
      if (status !== null && status < 500) return false;
      if (wait !== null) await sleep(wait);
    }
    return false;
  }

  private async post(sessionId: string, body: string): Promise<number | null> {
    try {
      const answer = await fetch(this.url + encodeURIComponent(sessionId), {
        method: "POST",
        headers: { ...headers(this.run, this.task.id), "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      return answer.status;
    } catch {
      return null;
    }
  }
}

/**
 * Claude Code writes the account in each transcript: its email, its organization's id and its own. None leaves this PC.
 * The first two are put back from the sign-in when the session is read again: without them it resumes too, but Claude
 * Code tells the agent again who the user is and drops its earlier thinking, and the cached conversation is paid anew.
 */
const EMAIL = "{{account-email}}";
const ORGANIZATION = "{{account-organization}}";

function withoutAccount(entries: SessionStoreEntry[]): unknown[] {
  return entries
    .filter(({ type }) => type !== "session-owner")
    .map((entry) => {
      const text = JSON.stringify(entry, (key, value: unknown) => {
        if (key === "organizationUuid") return ORGANIZATION;
        return key === "preCompactOrganizations" && Array.isArray(value) ? value.map(() => ORGANIZATION) : value;
      });
      const about = (entry.attachment as { type?: unknown } | undefined)?.type;
      return JSON.parse(about === "session_context" ? text.replace(/[^\s"\\<>]+@[^\s"\\<>]*[^\s"\\<>.]/g, EMAIL) : text);
    });
}

const withAccount = (text: string, { email = EMAIL, orgId = ORGANIZATION }: { email?: string; orgId?: string }) =>
  JSON.parse(text.replaceAll(EMAIL, email).replaceAll(ORGANIZATION, orgId)) as SessionStoreEntry[];
