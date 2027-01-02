import { Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { acceptTerms, consentStatus, quit, type ConsentStatus } from "../api/consent";
import { onInboxEdit } from "../api/inbox";
import { listModules, onModulesChanged, setModuleOrder, type ModuleInfo } from "../api/modules";
import { onSessionChanged, sessionStatus } from "../api/session";
import { ChatPanel } from "../chat/ChatPanel";
import { setChatOpen, useChatOpen } from "../chat/chatOpen";
import { requestEdit } from "../inbox/Inbox";
import { useInbox } from "../inbox/store";
import { useView } from "../journey/journey";
import { hideWebViews, onFocusSidebar, onNavigateTo, onToggleSidebar } from "../api/window";
import { keptViews, moduleViews, nativeEntries } from "./entries";
import { routed } from "../meetings/settingsLink";
import { onNavigate } from "./navigate";
import { Sidebar } from "./Sidebar";
import { Consent } from "./Consent";
import { SignIn } from "./SignIn";
import { remember, restored } from "./reloadState";
import { useModelChoice, VoiceModel } from "./VoiceModel";
import { nextMode, saveMode, savedMode, type SidebarMode } from "./sidebarMode";
import { ViewBoundary } from "./ViewBoundary";
import { WebView } from "./WebView";
import "./App.css";

/** RF-64: the Terms and Privacy screen comes first, once. RNF-05: signed out, the window is only the sign-in; it becomes the
 * app as soon as the session exists, once it knows which model writes down what is said. */
export function App() {
  // `undefined` while the first status is read.
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [consent, setConsent] = useState<ConsentStatus | undefined>(undefined);

  useEffect(() => {
    consentStatus().then(setConsent, () => setConsent({ accepted: false, version: 0 }));
  }, []);

  useEffect(() => {
    sessionStatus().then(
      (status) => setSignedIn(status.signedIn),
      () => setSignedIn(false),
    );
    const stop = onSessionChanged(setSignedIn);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const ready = !!signedIn && !!consent?.accepted;
  const { models, done } = useModelChoice(ready);

  useEffect(() => {
    if (signedIn === false || consent?.accepted === false || models) hideWebViews().catch(() => {});
  }, [signedIn, consent, models]);

  useView("window", consent?.accepted === false ? "consent" : signedIn === false ? "signin" : models ? "voice-model" : "app");

  if (signedIn === undefined || consent === undefined) return null;
  if (!consent.accepted)
    return <Consent onAccept={() => acceptTerms(consent.version).then(() => setConsent({ ...consent, accepted: true }))} onQuit={quit} />;
  if (!signedIn) return <SignIn />;
  if (models === undefined) return null;
  return models ? <VoiceModel models={models} onDone={done} /> : <Shell />;
}

const VIEW_KEY = "window.view";

/** The full window (RF-07): the native views, one entry per enabled module, and Settings at the foot. */
function Shell() {
  const { t } = useTranslation();
  const inbox = useInbox().items;
  const chat = useChatOpen();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  // Opened by a notification's Edit: the window starts on the Inbox with that delivery (RF-12); opened on a view
  // (`?view=settings`), on that view. The address is then cleared, so a reload (F5) comes back to the view last
  // shown instead.
  const [selected, setSelected] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const edit = params.get("edit");
    const view = params.get("view");
    if (edit || view) window.history.replaceState(null, "", window.location.pathname);
    if (edit) requestEdit(edit);
    return edit ? "inbox" : (routed(view) ?? restored(VIEW_KEY));
  });
  // Remounts the native view, so an Inbox already on screen also opens the delivery Edit asked for.
  const [opened, setOpened] = useState(0);
  // Asks the website on screen to take the keyboard again.
  const [webFocus, setWebFocus] = useState(0);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(savedMode);
  const toggleSidebar = () => setSidebarMode(nextMode);
  const sidebar = useRef<HTMLElement>(null);
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    listModules().then(setModules, () => {});
    const stops = [
      onModulesChanged(setModules),
      onInboxEdit((id) => {
        requestEdit(id);
        setSelected("inbox");
        setOpened((count) => count + 1);
      }),
      onNavigateTo((view) => setSelected(routed(view))),
    ];
    return () => stops.forEach((stop) => stop.then((unlisten) => unlisten()));
  }, []);

  useEffect(() => saveMode(sidebarMode), [sidebarMode]);
  // The choice, not the view on screen: while the modules load a restored app shows Home, and must not overwrite it.
  useEffect(() => remember(VIEW_KEY, selected), [selected]);
  // RF-07: Ctrl+B here, or inside a website where the core catches it and sends `toggle-sidebar`. A field that already
  // used it (bold) keeps it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    const stop = onToggleSidebar(toggleSidebar);
    return () => {
      window.removeEventListener("keydown", onKey);
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const enabled = modules.filter((module) => module.enabled);
  const module = enabled.find((m) => m.id === selected);
  const native = nativeEntries.find((entry) => entry.id === selected);
  // Nothing chosen yet, or the chosen module was turned off: Home.
  const current = module ?? native ?? nativeEntries[0];
  const web = "view" in current && current.view.kind !== "native";
  const ModuleView = module && moduleViews[module.id];
  const kept = module && module.id in keptViews;

  useEffect(() => onNavigate(setSelected), []);
  // RF-67: every sidebar entry opened, in the journey.
  useView("main", current.id);

  // RF-61: the review belongs to Home and the Inbox, where it opens; leaving them closes it instead of squeezing
  // another view. The core keeps the conversation, so opening it again resumes it.
  useEffect(() => {
    if (current.id !== "home" && current.id !== "inbox") setChatOpen(false);
  }, [current.id]);

  useEffect(() => {
    if (!web) hideWebViews().catch(() => {});
  }, [web]);

  // RNF-16: F6 moves between the sidebar and the content, like Windows' panes; inside a website the core
  // catches it and sends `focus-sidebar`.
  useEffect(() => {
    const toSidebar = () =>
      (
        sidebar.current?.querySelector<HTMLElement>("[aria-current=page]") ?? sidebar.current?.querySelector("button")
      )?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F6") return;
      event.preventDefault();
      if (!sidebar.current?.contains(document.activeElement)) toSidebar();
      else if (web) setWebFocus((count) => count + 1);
      else content.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    const stop = onFocusSidebar(toSidebar);
    return () => {
      window.removeEventListener("keydown", onKey);
      stop.then((unlisten) => unlisten());
    };
  }, [web]);

  return (
    // The website's bounds follow the sidebar's width through WebView's ResizeObserver.
    <div className="window" data-sidebar={sidebarMode}>
      <Sidebar
        top={nativeEntries.filter(({ foot }) => !foot).map(({ id, label }) => ({ id, label: t(label) }))}
        modules={enabled.map(({ id }) => ({ id, label: t(`${id}.name`) }))}
        foot={nativeEntries.filter(({ foot }) => foot).map(({ id, label }) => ({ id, label: t(label) }))}
        counts={{ inbox: inbox?.length ?? 0 }}
        selected={current.id}
        onSelect={setSelected}
        // The new order comes back through `modules-changed`.
        onReorder={(order) => setModuleOrder(order).catch(() => {})}
        mode={sidebarMode}
        onToggle={toggleSidebar}
        ref={sidebar}
      />
      <div className="window-body">
        <main ref={content} className={web ? "content content-web" : "content"} tabIndex={-1}>
          {enabled.map(({ id }) => id in keptViews && <Kept key={id} id={id} shown={current.id === id} />)}
          {/* Keyed by the entry, so choosing another one gets a fresh view after a failure. */}
          {!kept && (
            <ViewBoundary key={current.id}>
              {"View" in current ? (
                <current.View key={opened} />
              ) : ModuleView ? (
                <ModuleView />
              ) : web ? (
                <WebView key={current.id} module={current.id} focus={webFocus} />
              ) : (
                <p className="view view-message">{t("window.noView")}</p>
              )}
            </ViewBoundary>
          )}
        </main>
        {/* RF-61: beside the view, which narrows; a website's bounds follow it. */}
        {chat && <ChatPanel />}
      </div>
    </div>
  );
}

/** A view of `keptViews`, from its first opening on. */
function Kept({ id, shown }: { id: string; shown: boolean }) {
  const [opened, setOpened] = useState(shown);
  if (shown && !opened) setOpened(true);
  const View = keptViews[id];
  return (
    opened && (
      <ViewBoundary fallback={shown ? undefined : <></>}>
        <Suspense>
          <View shown={shown} />
        </Suspense>
      </ViewBoundary>
    )
  );
}
