import gear from "@fluentui/svg-icons/icons/settings_20_regular.svg?raw";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import logo from "../assets/logos/meetings.svg";
import { onMeetingsHistoryChanged, type CurrentMeeting } from "../api/meetings";
import { onNavigateTo } from "../api/window";
import { entries, type Entry } from "./entries";
import { LabelPage } from "./LabelPage";
import { useHistory, useNow } from "./live";
import { MeetingList } from "./MeetingList";
import { MeetingsSettings, pageOf, type Page } from "./MeetingsSettings";
import "./MeetingsView.css";
import "./MeetingDetail.css";
import { Recorder } from "./Recorder";
import { onMeetingsSettings, openMeetingsSettings, takeMeetingsSettings } from "./settingsLink";
import { remember, restored } from "../window/reloadState";
import { Icon } from "../common/Icon";
import { useView } from "../journey/journey";

// What the view showed, kept for a reload (F5) and dropped when the view is left.
const OPENED_KEY = "meetings.opened";
const SETTINGS_KEY = "meetings.settings";

// The detail's code loads the first time a meeting opens.
const MeetingDetail = lazy(() => import("./MeetingDetail"));

/** The Meetings view (RF-27 to RF-33): what records now, every meeting, and one meeting opened. */
export function MeetingsView() {
  const { t } = useTranslation();
  const now = useNow();
  const scroller = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState<string | null>(() => restored(OPENED_KEY));
  // Opened from a search hit: the moment it was said.
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [changed, setChanged] = useState(0);
  const [searching, setSearching] = useState(false);
  // A label's page, and the meeting it was opened from (back returns there).
  const [tag, setTag] = useState<{ path: string; from: string | null } | null>(null);
  // Meetings ⚙ open on this page, as Meeting Transcriber's gear; a link may have asked for it before this mounted.
  const [settingsPage, setSettingsPage] = useState<Page | null>(() => {
    const asked = takeMeetingsSettings();
    if (asked !== undefined) return pageOf(asked);
    const kept = restored(SETTINGS_KEY);
    return kept === null ? null : pageOf(kept);
  });
  useEffect(() => {
    remember(OPENED_KEY, opened);
    remember(SETTINGS_KEY, settingsPage);
    return () => {
      remember(OPENED_KEY, null);
      remember(SETTINGS_KEY, null);
    };
  }, [opened, settingsPage]);
  // History is read again when a meeting leaves processing, or one is changed or deleted.
  const processing = now.filter((m) => m.stage.kind === "processing").map((m) => m.id);
  const reload = `${processing.join()}|${changed}`;
  const history = useHistory(reload);
  const list = useMemo(() => entries(now, history.past ?? []), [now, history.past]);

  // Between leaving processing and the history's reread, the opened meeting is briefly in neither: keep showing it.
  const last = useRef<Entry | null>(null);
  const found = opened ? (list.find((e) => e.id === opened) ?? last.current) : null;
  last.current = found;
  const close = () => {
    last.current = null;
    setOpened(null);
    setTag(null);
    setSettingsPage(null);
  };
  const open = (id: string, atMs?: number) => {
    setNotice(null);
    setTag(null);
    setOpened(id);
    setOpenedAt(atMs ?? null);
    scroller.current?.scrollTo?.({ top: 0 });
  };
  // R3-13: meetings removed elsewhere (a test reset) are read again, so an open one that went closes below; and
  // being sent to Meetings (`open_main_window`) shows its list.
  useEffect(() => {
    const stops = [
      onMeetingsHistoryChanged(() => setChanged((n) => n + 1)),
      onNavigateTo((view) => view === "meetings" && close()),
    ];
    const stopSettings = onMeetingsSettings(() => {
      const asked = takeMeetingsSettings();
      close();
      setSettingsPage(pageOf(asked));
      scroller.current?.scrollTo?.({ top: 0 });
    });
    return () => {
      stopSettings();
      stops.forEach((stop) => stop.then((unlisten) => unlisten()));
    };
  }, []);
  // The opened meeting was deleted elsewhere (another window, a test reset): back to the list, saying so.
  const [notice, setNotice] = useState<string | null>(null);
  const missing =
    opened !== null && history.readFor === reload && !list.some((e) => e.id === opened);
  useEffect(() => {
    if (!missing) return;
    close();
    setNotice("meetings.detail.gone");
  }, [missing]);

  useView(
    "meetings",
    settingsPage ? `settings ${settingsPage}` : tag && !found ? "label" : found ? `detail ${found.id}` : "list",
  );

  return (
    <section ref={scroller} className="view meetings theme-meetings">
      {settingsPage ? (
        <MeetingsSettings page={settingsPage} onPage={setSettingsPage} onBack={() => setSettingsPage(null)} />
      ) : tag && !found ? (
        <LabelPage
          tag={tag.path}
          list={list}
          onTag={(path) => setTag({ ...tag, path })}
          onOpen={(id) => open(id)}
          onBack={() => (tag.from ? open(tag.from) : setTag(null))}
        />
      ) : found ? (
        <Suspense fallback={null}>
          <MeetingDetail
            entry={found}
            atMs={openedAt}
            scroller={scroller}
            onBack={close}
            onTag={(path) => {
              setTag({ path, from: opened });
              setOpened(null);
              scroller.current?.scrollTo?.({ top: 0 });
            }}
            onChanged={() => setChanged((n) => n + 1)}
            onDeleted={() => {
              close();
              setChanged((n) => n + 1);
            }}
            onDiscarded={() => {
              close();
              setNotice("meetings.recorder.tooShort");
            }}
          />
        </Suspense>
      ) : (
        <>
          {/* The owl, the view's title and Meetings' own settings. */}
          <header className="meetings-header">
            <img className="meetings-logo" src={logo} alt="" />
            <h1>{t("meetings.name")}</h1>
            <button
              className="meetings-gear"
              aria-label={t("meetings.gear")}
              title={t("meetings.gear")}
              onClick={() => setSettingsPage(pageOf(null))}
            >
              <Icon svg={gear} />
            </button>
          </header>
          {notice && (
            <p className="meetings-status attention" role="alert">
              {t(notice)}
            </p>
          )}
          <KeyWaiting now={now} />
          {/* Searching or shown whole, the list gets the window, as Meeting Transcriber's; never while something records. */}
          {(!searching || now.some((m) => m.stage.kind === "recording")) && <Recorder now={now} />}
          <MeetingList
            list={list}
            past={history.past ?? []}
            loading={history.past === null}
            failed={history.failed}
            scroller={scroller}
            onOpen={open}
            onSearching={setSearching}
          />
        </>
      )}
    </section>
  );
}

/** RF-30: every meeting waiting for the Deepgram key, in one line here instead of a notification each. */
function KeyWaiting({ now }: { now: CurrentMeeting[] }) {
  const { t } = useTranslation();
  const count = now.filter((m) => m.stage.kind === "processing" && m.stage.step === "deepgram_key").length;
  if (count === 0) return null;
  return (
    <section className="meetings-card attention" aria-label={t("meetings.keyWaiting.label")}>
      <p className="meetings-status attention">{t("meetings.keyWaiting.count", { count })}</p>
      <button className="meetings-button primary" onClick={() => openMeetingsSettings("deepgram")}>
        {t("meetings.keyWaiting.open")}
      </button>
    </section>
  );
}
