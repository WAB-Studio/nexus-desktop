// @vitest-environment jsdom
// What of the web is written in more than one place, and the browser's Back.
import { readFileSync } from "node:fs";
import { createMemoryRouter } from "react-router";
import { expect, test, vi } from "vitest";
import { supabase } from "../../src-tauri/connections.json";
import type { StudyRouter } from "../studyaid/routes";
import { POLICY_VERSION } from "../window/terms";
import { followBrowser } from "./back";

test("the page may ask only its own server and the sign-in's, and runs no script but its own", () => {
  const policy = /Content-Security-Policy "([^"]+)"/.exec(readFileSync("ui/web/nginx.conf", "utf8"))![1];
  const rules = Object.fromEntries(policy.split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));
  expect(rules["connect-src"]).toEqual(["'self'", supabase.url]);
  expect(rules["script-src"] ?? rules["default-src"]).toEqual(["'self'"]);
});

test("the Terms accepted in a browser are the version Nexus asks for (RF-64)", () => {
  const core = readFileSync("src-tauri/src/core/consent.rs", "utf8");
  expect(core).toContain(`pub const POLICY_VERSION: u32 = ${POLICY_VERSION};`);
});

test("the browser's Back goes back a screen, and the page's address never changes", async () => {
  const router = createMemoryRouter([{ path: "*", element: null }]) as StudyRouter;
  const address = location.href;
  followBrowser(router);
  const at = (path: string) => vi.waitFor(() => expect(router.state.location.pathname).toBe(path));
  await router.navigate("/review");
  await router.navigate("/manual");
  history.back();
  await at("/review");
  history.back();
  await at("/");
  history.forward();
  await at("/review");
  // From inside, the browser follows.
  await router.navigate(-1);
  await at("/");
  await vi.waitFor(() => expect(history.state.at).toBe(0));
  expect(location.href).toBe(address);
});
