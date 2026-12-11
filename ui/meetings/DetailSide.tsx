import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  archiveMeeting,
  deleteMeeting,
  deleteMeetingAudio,
  deleteMeetingTranscript,
  removeMeetingNote,
  type PastMeeting,
} from "../api/meetings";
import { navigate } from "../window/navigate";
import { CorrectionsCard } from "./CorrectionsCard";
import type { MenuItem } from "./MoreMenu";
import type { Resummary } from "./resummary";
import { SummaryCard } from "./SummaryCard";
import type { Entry, Line } from "./entries";
import { useSpeaker } from "./Transcript";
import { participants } from "./WhoIsWho";

type RunCall = (call: () => Promise<unknown>, then?: () => void) => Promise<unknown>;


interface Props {
  entry: Entry;
  lines: Line[] | null | undefined;
  resummary: Resummary;
  onWho: () => void;
  onCorrections: () => void;
}

/** The detail's right column: the summary's index, who is who, how it was processed and its Nodex note. What
 * changes or deletes it is in the header's ⋯ menu (`menuItems`). */
export function DetailSide(props: Props) {
  const { entry, lines, resummary, onWho, onCorrections } = props;
  const { t } = useTranslation();
  const meeting = entry.kind === "past" ? entry.meeting : null;
  const speaker = useSpeaker(meeting?.voices ?? {});
  if (!meeting) return null;

  return (
    <aside className="meetings-side">
      <SummaryIndex meeting={meeting} transcript={!!lines} />
      {lines && <WhoCard lines={lines} speaker={speaker} onWho={onWho} />}
      <SummaryCard meeting={meeting} resummary={resummary} />
      {lines && <CorrectionsCard id={meeting.id} lines={lines} onEdit={onCorrections} />}
      <section className="meetings-card">
        <h2 className="meetings-label">{t("meetings.detail.note")}</h2>
        {meeting.note || meeting.note_waiting ? (
          <>
            {meeting.note && (
              <p className="meetings-said">{[meeting.note.folder, meeting.note.title].filter(Boolean).join("/")}</p>
            )}
            <p className="meetings-data">
              {meeting.note_waiting
                ? t("meetings.detail.noteWaiting")
                : meeting.note && t(`window.status.${meeting.note.status}`)}
            </p>
            <button className="meetings-button" onClick={() => navigate("nodex")}>
              {t("meetings.detail.openNodex")}
            </button>
          </>
        ) : (
          <p className="meetings-data">{t("meetings.detail.noNote")}</p>
        )}
      </section>
    </aside>
  );
}

/** The ⋯ menu's items: summarise again (or stop it), archive, remove the Nodex note (RF-64), and what can be deleted,
 * each removal asked first. */
export function menuItems(
  entry: Entry,
  transcribed: boolean,
  resummary: Resummary,
  run: RunCall,
  done: { onChanged: () => void; onDeleted: () => void; onTranscriptDeleted: () => void },
  t: TFunction,
): MenuItem[] {
  const meeting = entry.kind === "past" ? entry.meeting : null;
  const items: MenuItem[] = [];
  // Not while Claude works on it: the core refuses that too, as MT's (R6-24).
  const working = resummary.working;
  if (meeting && working) items.push({ label: t("meetings.detail.stopSummary"), onSelect: resummary.stop });
  else if (meeting && transcribed) items.push({ label: t("meetings.detail.summariseAgain"), onSelect: resummary.again });
  if (meeting)
    items.push({
      label: t(meeting.archived ? "meetings.detail.unarchive" : "meetings.detail.archive"),
      onSelect: () => run(() => archiveMeeting(meeting.id, !meeting.archived), meeting.archived ? done.onChanged : done.onDeleted),
    });
  if (meeting?.removable.audio && !working)
    items.push({
      label: t("meetings.detail.deleteAudio"),
      confirm: { ask: t("meetings.detail.deleteAudioAsk"), yes: t("meetings.detail.deleteAudioYes") },
      onSelect: () => run(() => deleteMeetingAudio(meeting.id), done.onChanged),
    });
  if (meeting?.removable.transcript && !working)
    items.push({
      label: t("meetings.detail.deleteTranscript"),
      confirm: { ask: t("meetings.detail.deleteTranscriptAsk"), yes: t("meetings.detail.deleteTranscriptYes") },
      onSelect: () => run(() => deleteMeetingTranscript(meeting.id), done.onTranscriptDeleted),
    });
  if (meeting?.note?.status === "sent" && !working)
    items.push({
      label: t("meetings.detail.removeNote"),
      confirm: { ask: t("meetings.detail.removeNoteAsk"), yes: t("meetings.detail.removeNoteYes") },
      onSelect: () => run(() => removeMeetingNote(meeting.id), done.onChanged),
    });
  if (deletable(entry) && !working)
    items.push({
      label: t(meeting ? "meetings.detail.delete" : "meetings.detail.discard"),
      confirm: {
        ask: t(meeting ? "meetings.detail.deleteAsk" : "meetings.detail.discardAsk"),
        yes: t(meeting ? "meetings.detail.deleteYes" : "meetings.detail.discardYes"),
      },
      onSelect: () => run(() => deleteMeeting(entry.id), done.onDeleted),
    });
  return items;
}

/** Not while Deepgram or Claude work on it: the core refuses that too. Anything that waits can go; a recording too
 * short to process unasked has its Discard beside Process already (R5-18). */
const deletable = (entry: Entry) =>
  entry.kind === "past" ||
  (entry.meeting.stage.kind === "processing" &&
    !(entry.meeting.stage.short && entry.meeting.stage.step === "approval") &&
    ["deepgram_key", "approval", "failed", "server", "paused", "unreachable"].includes(entry.meeting.stage.step));

/** The summary's index: its parts and the transcript, each scrolled to on a click. */
function SummaryIndex({ meeting, transcript }: { meeting: PastMeeting; transcript: boolean }) {
  const { t } = useTranslation();
  const parts = [
    { id: "summary", text: t("meetings.detail.summary"), count: null, shown: !!meeting.summary },
    { id: "decided", text: t("meetings.detail.decided"), count: meeting.decisions.length },
    { id: "pending", text: t("meetings.detail.pending"), count: meeting.actions.length },
    { id: "questions", text: t("meetings.detail.questions"), count: meeting.open_questions.length },
    { id: "transcript", text: t("meetings.detail.transcript"), count: null, shown: transcript },
  ].filter((part) => part.shown ?? (part.count ?? 0) > 0);
  if (parts.length === 0) return null;
  return (
    <nav className="meetings-toc" aria-label={t("meetings.detail.index")}>
      <span className="meetings-toc-title">{t("meetings.detail.index")}</span>
      {parts.map((part) => (
        <button
          key={part.id}
          onClick={() => document.getElementById(`meeting-${part.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          {part.text}
          {part.count !== null && <span className="meetings-count">{` · ${part.count}`}</span>}
        </button>
      ))}
    </nav>
  );
}

/** "Who is who": each person heard, with their voice's colour and share of the turns, and the way to name them. */
function WhoCard(props: { lines: Line[]; speaker: (voice: string) => string; onWho: () => void }) {
  const { t } = useTranslation();
  const people = participants(props.lines, props.speaker);
  const total = people.reduce((sum, person) => sum + person.turns, 0) || 1;
  return (
    <section className="meetings-card meetings-who">
      <h2>{t("meetings.who.title")}</h2>
      <ul className="meetings-participants">
        {people.map(({ name, turns }, index) => (
          <li key={name} title={t("meetings.who.turns", { count: turns })}>
            <span className={`meetings-voice-dot voice-${(index % 4) + 1}`} aria-hidden />
            <span className="meetings-who-name">{name}</span>
            <span className="meetings-data">{t("meetings.detail.share", { value: Math.round((turns / total) * 100) })}</span>
          </li>
        ))}
      </ul>
      <button className="meetings-button" onClick={props.onWho}>
        {t("meetings.detail.nameVoices")}
      </button>
    </section>
  );
}
