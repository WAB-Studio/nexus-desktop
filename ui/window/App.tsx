import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { onInboxEdit } from "../api/inbox";
import { listModules, onModulesChanged, type ModuleInfo } from "../api/modules";
import { requestEdit } from "../inbox/Inbox";
import { hideWebViews } from "../api/window";
import { nativeEntries } from "./entries";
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

  useEffect(() => {
    listModules().then(setModules);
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
  const web = "view" in current && current.view.kind === "web";

  useEffect(() => {
    if (!web) hideWebViews().catch(() => {});
  }, [web]);

  return (
    <div className="window">
      <Sidebar
        modules={enabled.map(({ id }) => ({ id, label: t(`${id}.name`) }))}
        native={nativeEntries.map(({ id, label }) => ({ id, label: t(label) }))}
        selected={current.id}
        onSelect={setSelected}
      />
      <main className="content">
        {"View" in current ? (
          <current.View key={opened} />
        ) : web ? (
          <WebView key={current.id} module={current.id} />
        ) : (
          <p className="view view-message">{t("window.noView")}</p>
        )}
      </main>
    </div>
  );
}
