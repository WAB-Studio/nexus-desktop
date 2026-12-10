import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { entries, type Entry } from "./entries";
import { useHistory, useNow } from "./live";
import { MeetingList } from "./MeetingList";
import "./MeetingsView.css";
import { Recorder } from "./Recorder";

// The detail's code loads the first time a meeting opens.
const MeetingDetail = lazy(() => import("./MeetingDetail"));

/** The Meetings view (RF-27 to RF-33): what records now, every meeting, and one meeting opened. */
export function MeetingsView() {
  const { t } = useTranslation();
  const now = useNow();
  const scroller = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(0);
  // History is read again when a meeting leaves processing or one is deleted.
  const processing = now.filter((m) => m.stage.kind === "processing").map((m) => m.id);
  const history = useHistory(`${processing.join()}|${deleted}`);
  const list = useMemo(() => entries(now, history.past ?? []), [now, history.past]);

  // Between leaving processing and the history's reread, the opened meeting is briefly in neither: keep showing it.
  const last = useRef<Entry | null>(null);
  const found = opened ? (list.find((e) => e.id === opened) ?? last.current) : null;
  last.current = found;
  const close = () => {
    last.current = null;
    setOpened(null);
  };

  return (
    <section ref={scroller} className="view meetings">
      {found ? (
        <Suspense fallback={null}>
          <MeetingDetail
            entry={found}
            scroller={scroller}
            onBack={close}
            onDeleted={() => {
              close();
              setDeleted((n) => n + 1);
            }}
          />
        </Suspense>
      ) : (
        <>
          <h1>{t("meetings.name")}</h1>
          <Recorder now={now} />
          <MeetingList
            list={list}
            past={history.past ?? []}
            loading={history.past === null}
            failed={history.failed}
            scroller={scroller}
            onOpen={(id) => {
              setOpened(id);
              scroller.current?.scrollTo?.({ top: 0 });
            }}
          />
        </>
      )}
    </section>
  );
}
