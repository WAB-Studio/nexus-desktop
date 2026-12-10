import addIcon from "@fluentui/svg-icons/icons/add_20_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  archiveMeeting,
  deleteMeeting,
  deleteMeetingAudio,
  deleteMeetingTranscript,
  setMeetingLabels,
  type PastMeeting,
} from "../api/meetings";
import { setMeetingTypes } from "../api/meetingDirectory";
import { Discard } from "../window/Discard";
import { navigate } from "../window/navigate";
import { CorrectionsCard } from "./CorrectionsCard";
import { SummaryCard } from "./SummaryCard";
import type { Entry, Line } from "./entries";
import { useSpeaker } from "./Transcript";
import { participants } from "./WhoIsWho";

interface Props {
  entry: Entry;
  lines: Line[] | null | undefined;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onLabels: () => void;
  /** A label or type chip pressed: its page (R5-15). */
  onTag: (tag: string) => void;
  onWho: () => void;
  onCorrections: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  /** The transcript was deleted or replaced: read it again. */
  onTranscriptDeleted: () => void;
}

/** The detail's right column: how it was processed, its labels, who spoke, its Nodex note and what can be deleted. */
export function DetailSide(props: Props) {
  const { entry, lines, run, onLabels, onTag, onWho, onCorrections, onChanged, onDeleted, onTranscriptDeleted } = props;
  const { t } = useTranslation();
  const meeting = entry.kind === "past" ? entry.meeting : null;
  const speaker = useSpeaker(meeting?.voices ?? {});
  const [summarising, setSummarising] = useState(false);
  const removeTag = (m: PastMeeting, tag: string) =>
    run(() => setMeetingLabels(m.id, m.labels.filter((other) => other !== tag)), onChanged);

  return (
    <aside className="meetings-side">
      {meeting && (
        <>
          <SummaryCard
            meeting={meeting}
            transcribed={!!lines}
            run={run}
            onChanged={onChanged}
            onTranscribed={onTranscriptDeleted}
            onSummarising={setSummarising}
          />
          <section className="meetings-card">
            <h2 className="meetings-label">{t("meetings.labels.title")}</h2>
            <div className="meetings-chips">
              {meeting.labels.map((tag) => (
                <span key={tag} className="meetings-chip">
                  <button className="meetings-chip-open" onClick={() => onTag(tag)}>
                    {tag.split("/").join(" › ")}
                  </button>
                  <button
                    className="meetings-chip-remove"
                    aria-label={t("meetings.labels.remove", { label: tag })}
                    onClick={() => removeTag(meeting, tag)}
                  >
                    <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
                  </button>
                </span>
              ))}
              {meeting.types.map((type) => (
                <span key={type} className="meetings-chip">
                  <button className="meetings-chip-open" onClick={() => onTag(type)}>
                    {`#${type}`}
                  </button>
                  <button
                    className="meetings-chip-remove"
                    aria-label={t("meetings.labels.remove", { label: `#${type}` })}
                    onClick={() => run(() => setMeetingTypes(meeting.id, meeting.types.filter((other) => other !== type)), onChanged)}
                  >
                    <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
                  </button>
                </span>
              ))}
              <button className="meetings-square" aria-label={t("meetings.labels.add")} onClick={onLabels}>
                <span aria-hidden dangerouslySetInnerHTML={{ __html: addIcon }} />
              </button>
            </div>
          </section>
          {lines && (
            <section className="meetings-card">
              <h2 className="meetings-label">{t("meetings.detail.participants")}</h2>
              <ul className="meetings-participants">
                {participants(lines, speaker).map(({ name, turns }) => (
                  <li key={name} className="meetings-data">
                    {`${name} · ${t("meetings.who.turns", { count: turns })}`}
                  </li>
                ))}
              </ul>
              <button className="meetings-button meetings-end" onClick={onWho}>
                {t("meetings.detail.edit")}
              </button>
            </section>
          )}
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
        </>
      )}
      {deletable(entry) && (
        <section className="meetings-card meetings-text-actions">
          {meeting && (
            <>
              <button
                className="row-button"
                onClick={() =>
                  run(() => archiveMeeting(meeting.id, !meeting.archived), meeting.archived ? onChanged : onDeleted)
                }
              >
                {t(meeting.archived ? "meetings.detail.unarchive" : "meetings.detail.archive")}
              </button>
              {meeting.removable.audio && !summarising && (
                <Discard
                  label={t("meetings.detail.deleteAudio")}
                  ask={t("meetings.detail.deleteAudioAsk")}
                  yes={t("meetings.detail.deleteAudioYes")}
                  onYes={() => run(() => deleteMeetingAudio(meeting.id), onChanged)}
                />
              )}
              {meeting.removable.transcript && !summarising && (
                <Discard
                  label={t("meetings.detail.deleteTranscript")}
                  ask={t("meetings.detail.deleteTranscriptAsk")}
                  yes={t("meetings.detail.deleteTranscriptYes")}
                  onYes={() => run(() => deleteMeetingTranscript(meeting.id), onTranscriptDeleted)}
                />
              )}
              {/* MT's rule (docs/decisions.md): one half stays. Say so, instead of a button that just vanished (R3-08). */}
              {lines !== undefined && meeting.audio_removed !== !lines && (
                <p className="meetings-data">{t("meetings.detail.halfStays")}</p>
              )}
            </>
          )}
          {!summarising && (
            <Discard
              label={t(meeting ? "meetings.detail.delete" : "meetings.detail.discard")}
              ask={t(meeting ? "meetings.detail.deleteAsk" : "meetings.detail.discardAsk")}
              yes={t(meeting ? "meetings.detail.deleteYes" : "meetings.detail.discardYes")}
              onYes={() => run(() => deleteMeeting(entry.id), onDeleted)}
            />
          )}
        </section>
      )}
    </aside>
  );
}

/** Not while Deepgram or Claude work on it: the core refuses that too. Anything that waits can go; a recording too
 * short to process unasked has its Discard beside Process already (R5-18). */
const deletable = (entry: Entry) =>
  entry.kind === "past" ||
  (entry.meeting.stage.kind === "processing" &&
    !(entry.meeting.stage.short && entry.meeting.stage.step === "approval") &&
    ["deepgram_key", "approval", "failed", "server", "paused", "unreachable"].includes(entry.meeting.stage.step));
