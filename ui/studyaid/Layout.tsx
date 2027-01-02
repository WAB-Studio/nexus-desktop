import { Activity, createContext, Suspense, useContext, useEffect, useRef, useState, type CSSProperties, type MouseEvent as Click } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useLocation, useMatches, useNavigate, type NavigateFunction } from "react-router";
import { Toaster } from "sonner";
import { Button } from "../common/Button";
import { inEditor } from "../common/code/inEditor";
import { openLink } from "../common/links";
import { usePhone } from "../common/usePhone";
import { Opening, Waiting } from "../common/Opening";
import { Skeleton } from "../common/Skeleton";
import { ViewBoundary } from "../window/ViewBoundary";
import { useActivityLog } from "./activityLog";
import { Capybara } from "./capybara/Capybara";
import { ConnectionGate } from "./Connection";
import { useStatus } from "./data/status";
import { ExerciseSkeleton } from "./exercise/ExerciseSkeleton";
import { Foot, Header } from "./Header";
import { useLanguage } from "./i18n";
import { LinkGate } from "./LinkGate";
import { NewsAlerts } from "./notifications/NewsAlerts";
import type { Screen } from "./routes";
import { Unanswered } from "./Unanswered";

/** Whether studyAid is what is on screen: in Nexus's window, another sidebar entry may be. */
export const Shown = createContext(true);

/** Under the router, so a place changed while hidden is the one that shows. */
export function Layout() {
  return (
    <>
      <Activity mode={useContext(Shown) ? "visible" : "hidden"}>
        <Frame />
      </Activity>
      <NewsAlerts />
    </>
  );
}

/** The frame of every screen: its header, what is wrong with the server, and the toasts. */
function Frame() {
  const { t, i18n } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { ownHeader, alone } = useMatches().at(-1)!.handle as Screen;
  const phone = usePhone();
  const framed = !ownHeader && !(alone && phone);
  useLanguage(useStatus().data?.language);
  useBackKeys(navigate);
  useSelectAll();
  useActivityLog(root);

  return (
    <div
      ref={root}
      className="study theme-studyaid"
      lang={i18n.language}
      // It would underline the answers with the wrong dictionary.
      spellCheck={false}
      onClick={(event) => followLink(event, navigate)}
      onAuxClick={(event) => followLink(event, navigate)}
    >
      <LinkGate>
        <ConnectionGate>
          <Unanswered />
          {framed && <Header />}
          {/* A section starts over when it is opened; moving inside it (another exercise, a tab) keeps it. */}
          <Page key={pathname.split("/")[1]} ownHeader={ownHeader} />
          {framed && phone && <Foot />}
        </ConnectionGate>
      </LinkGate>
      {/* Where a screen has the least: on the right are the tutor's box and what runs the tests; on a phone, at the foot, all that is touched. */}
      <div className="study-notices">
        <Toaster
          position={phone ? "top-center" : "bottom-left"}
          theme="system"
          visibleToasts={4}
          closeButton
          className="study-toasts"
          style={{ "--width": "calc(27 * var(--font-size-label))" } as CSSProperties}
          containerAriaLabel={t("common.notices")}
          toastOptions={{ closeButtonAriaLabel: t("common.close") }}
        />
      </div>
    </div>
  );
}

function Page({ ownHeader }: Pick<Screen, "ownHeader">) {
  const { t } = useTranslation(["settings", "common"]);
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="study-page fade">
      <ViewBoundary
        key={attempt}
        fallback={
          <div className="web-state" role="alert">
            <p className="web-title">{t("routeError.failed")}</p>
            <Button className="button" onClick={() => setAttempt((count) => count + 1)}>
              {t("tryAgain", { ns: "common" })}
            </Button>
          </div>
        }
      >
        {ownHeader ? (
          <Opening skeleton={<ExerciseSkeleton />}>
            <Suspense fallback={<Waiting />}>
              <Outlet />
            </Suspense>
          </Opening>
        ) : (
          <Suspense fallback={<Skeleton shape="cards" />}>
            <Outlet />
          </Suspense>
        )}
      </ViewBoundary>
    </div>
  );
}

export function NotFound() {
  const { t } = useTranslation("settings");
  return (
    <div className="web-state">
      <Capybara scene="map" />
      <h1 className="web-title">{t("router.notFound")}</h1>
    </div>
  );
}

/** Every link of the module, whatever drew it and however it is pressed: the page is never left, and what is
 * outside opens in the default browser. The router's own have already moved by now. */
function followLink(event: Click, navigate: NavigateFunction) {
  const href = (event.target as Element).closest("a[href]")?.getAttribute("href");
  // `#…` stays: the page scrolls to it. Button 2 is the right one.
  if (!href || href.startsWith("#") || event.defaultPrevented || event.button === 2) return;
  event.preventDefault();
  if (href.startsWith("/")) void navigate(href);
  else openLink(href);
}

/** Alt+← and Alt+→, and the mouse's side buttons, as in a browser. */
function useBackKeys(navigate: NavigateFunction) {
  useEffect(() => {
    const go = (event: Event, step: number | undefined) => {
      if (!step || event.defaultPrevented) return;
      event.preventDefault();
      void navigate(step);
    };
    const onKey = (event: KeyboardEvent) =>
      go(event, event.altKey ? { ArrowLeft: -1, ArrowRight: 1 }[event.key] : undefined);
    const onMouse = (event: MouseEvent) => go(event, { 3: -1, 4: 1 }[event.button]);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
    };
  }, [navigate]);
}

/** Ctrl+A, or ⌘A, outside a box takes the text the last press was in, or nothing: never the whole interface. */
function useSelectAll() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // By its number, as Windows does: with Russian letters its `key` is not an A.
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.keyCode !== 65) return;
      const target = event.target as Element;
      if (target.closest("textarea, input:not([type=checkbox], [type=radio]), math-field, [contenteditable=true]") || inEditor(target)) return;
      event.preventDefault();
      const selection = getSelection();
      const place = selection?.anchorNode?.parentElement;
      const text = place?.closest(".book") ?? place?.closest(".markdown, .log");
      if (text) selection!.selectAllChildren(text);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
