import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { onInboxEdit } from "../api/inbox";
import { listModules, onModulesChanged, type ModuleInfo } from "../api/modules";
import { sessionStatus } from "../api/session";
import { requestEdit } from "../inbox/Inbox";
import { hideWebViews, onFocusSidebar } from "../api/window";
import { moduleViews, nativeEntries } from "./entries";
import { onNavigate } from "./navigate";
import { Sidebar } from "./Sidebar";
import { WebView } from "./WebView";
import "./App.css";

/** The full window (RF-07): one entry per enabled module, then the native views. */
export function App() {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  // Opened by a notification's Edit: the window starts on the Inbox with that delivery (RF-12).
  const [selected, setSelected] = useState<string | null>(() => {
    const edit = new URLSearchParams(window.location.search).get("edit");
    if (edit) requestEdit(edit);
    return edit ? "inbox" : null;
  });
  // Remounts the native view, so an Inbox already on screen also opens the delivery Edit asked for.
  const [opened, setOpened] = useState(0);
  // Asks the website on screen to take the keyboard again.
  const [webFocus, setWebFocus] = useState(0);
  const sidebar = useRef<HTMLElement>(null);
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    listModules().then(setModules);
    // First run (RNF-05): signed out, the window opens on Settings, where the Account section waits.
    sessionStatus()
      .then((status) => {
        if (!status.signedIn) setSelected((chosen) => chosen ?? "settings");
      })
      .catch(() => {});
    const stops = [
      onModulesChanged(setModules),
      onInboxEdit((id) => {
        requestEdit(id);
        setSelected("inbox");
        setOpened((count) => count + 1);
      }),
    ];
    return () => stops.forEach((stop) => stop.then((unlisten) => unlisten()));
  }, []);

  const enabled = modules.filter((module) => module.enabled);
  const module = enabled.find((m) => m.id === selected);
  const native = nativeEntries.find((entry) => entry.id === selected);
  // Nothing chosen yet, or the chosen module was turned off: the first entry.
  const current = module ?? native ?? enabled[0] ?? nativeEntries[0];
  const web = "view" in current && current.view.kind !== "native";
  const ModuleView = module && moduleViews[module.id];

  useEffect(() => onNavigate(setSelected), []);

  useEffect(() => {
    if (!web) hideWebViews().catch(() => {});
  }, [web]);

  // RNF-16: F6 moves between the sidebar and the content, like Windows' panes; inside a website the core
  // catches it and sends `focus-sidebar`.
  useEffect(() => {
    const toSidebar = () => sidebar.current?.querySelector<HTMLElement>("[aria-current=page]")?.focus();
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
    <div className="window">
      <Sidebar
        modules={enabled.map(({ id }) => ({ id, label: t(`${id}.name`) }))}
        native={nativeEntries.map(({ id, label }) => ({ id, label: t(label) }))}
        selected={current.id}
        onSelect={setSelected}
        ref={sidebar}
      />
      <main ref={content} className="content" tabIndex={-1}>
        {"View" in current ? (
          <current.View key={opened} />
        ) : ModuleView ? (
          <ModuleView />
        ) : web ? (
          <WebView
            key={current.id}
            module={current.id}
            local={current.view.kind === "local"}
            focus={webFocus}
          />
        ) : (
          <p className="view view-message">{t("window.noView")}</p>
        )}
      </main>
    </div>
  );
}
