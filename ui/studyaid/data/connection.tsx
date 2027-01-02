// Whether what needs a computer can be done now. It is asked in one place for all the screens: a client that is a computer
// itself (Nexus) always can; any other (the web) needs one of the student's there, whose Claude can work.
import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import type { Status } from "studyaid-client/api";
import { useNow } from "../lib/useNow";
import { platform } from "../platform";
import { useStatus } from "./status";

type Computer = NonNullable<Status["computer"]>;

/** Why not. */
export type Off =
  /** No computer of theirs has ever asked for work. */
  | { why: "none" }
  /** `since`: when it was last heard of, in Unix ms. */
  | { why: "away"; name: string; since: number }
  | { why: "claude"; name: string; claude: NonNullable<Computer["claude"]> }
  | { why: "limit"; until: number };

export function whyOff({ computer, limitUntil }: Pick<Status, "computer" | "limitUntil">, now: number): Off | null {
  if (!computer) return { why: "none" };
  const { name, awaySince, claude } = computer;
  if (awaySince) return { why: "away", name, since: Date.parse(awaySince) };
  if (claude) return { why: "claude", name, claude };
  const until = limitUntil ? Date.parse(limitUntil) : 0;
  return until > now ? { why: "limit", until } : null;
}

interface Connection {
  connected: boolean;
  /** Null while it is not known, too. */
  off: Off | null;
  /** The name of the computer that works, or that should; null for a client that is one itself. */
  computer: string | null;
  /** Why not is on screen: until it is put away, and again the next time. */
  told: boolean;
  tell: (on: boolean) => void;
}

const OWN = { connected: true, off: null, computer: null };
const Context = createContext<Connection>({ ...OWN, told: false, tell: () => {} });

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const { data: status } = useStatus();
  const { hold } = platform;
  // Nobody says anything when the limit ends.
  const now = useNow(!!hold && !!status?.limitUntil, 15_000);
  const [told, tell] = useState(true);
  const connection = useMemo<Connection>(() => {
    if (!hold) return { ...OWN, told, tell };
    const off = status ? whyOff(status, now) : null;
    return { connected: !!status && !off, off, computer: status?.computer?.name ?? null, told, tell };
  }, [hold, status, now, told]);
  if (connection.connected && !told) tell(true);
  // Before any effect of a screen asks for something.
  useLayoutEffect(() => hold?.(!connection.connected), [hold, connection.connected]);
  return <Context value={connection}>{children}</Context>;
}

export const useConnection = () => useContext(Context);
/** The one question of a screen that records, answers or asks something. */
export const useConnected = () => useConnection().connected;
