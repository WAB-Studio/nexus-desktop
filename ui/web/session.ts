// The sign-in of Nexus web (RNF-05): the same account and code as Nexus's, with Supabase's library for a page, which keeps
// the session in this browser and renews it. It is the shell's: each app gets `token` and knows nothing of how one signs in.
import { AuthClient, isAuthRetryableFetchError, type AuthError } from "@supabase/auth-js";
import { useSyncExternalStore } from "react";
import { supabase } from "../../src-tauri/connections.json";

const KEY = "nexus.session";

const auth = new AuthClient({
  url: `${supabase.url}/auth/v1`,
  headers: { apikey: supabase.publishableKey },
  storageKey: KEY,
  detectSessionInUrl: false,
});

/** With the codes of the sign-in's own errors (`settings.account.errors`). */
async function done<T extends { error: AuthError | null }>(answer: Promise<T>) {
  const { error } = await answer;
  if (error) throw { code: isAuthRetryableFetchError(error) || error.status === 429 ? "unavailable" : "failed" };
}

/** Only addresses the apps already know get one. */
export const sendLoginCode = (email: string) => done(auth.signInWithOtp({ email, options: { shouldCreateUser: false } }));
export const login = (email: string, code: string) => done(auth.verifyOtp({ type: "email", email, token: code }));

/** How long Supabase is waited for to end a session that is already over here. */
const LEAVING_MS = 5_000;
let leaving: Promise<unknown> = Promise.resolve();
/** This device's session alone: signing out in Nexus ends them all. Here it is over even if Supabase does not answer. */
export const signOut = () => {
  const ended = done(auth.signOut({ scope: "local" }));
  leaving = Promise.race([ended.catch(() => {}), new Promise((resolve) => setTimeout(resolve, LEAVING_MS))]);
  return ended;
};

/** The session of this browser is over: the person ended it, or every one of theirs in Nexus. */
export const onSignedOut = (handler: () => void) =>
  auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") void leaving.then(handler);
  });

/** As it is kept: with no network and an expired token the person is still signed in. */
const kept = () => localStorage.getItem(KEY);

const follow = (onChange: () => void) => {
  const { subscription } = auth.onAuthStateChange(onChange).data;
  return () => subscription.unsubscribe();
};
export const useSignedIn = () => useSyncExternalStore(follow, () => kept() !== null);

/** What an app on the web gets of who is signed in. */
export interface Session {
  /** The access token; `rejected`: one that a server no longer took, so another. It rejects with `sign_in_required` or
   * `unreachable`. */
  token(rejected?: string): Promise<string>;
  /** Supabase's id of the person. */
  person(): string;
}

export const session: Session = {
  async token(rejected) {
    let { data, error } = await auth.getSession();
    if (data.session && data.session.access_token === rejected) ({ data, error } = await auth.refreshSession());
    if (data.session) return data.session.access_token;
    throw { code: error && isAuthRetryableFetchError(error) ? "unreachable" : "sign_in_required" };
  },
  person: () => (JSON.parse(kept() ?? "{}") as { user?: { id: string } }).user?.id ?? "",
};
