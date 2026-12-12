import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import { meetingsHistory, type PastMeeting } from "../../api/meetings";
import { meetingNotes, sendMeetingNote, type NoteState } from "../../api/meetingsSettings";
import { stamp } from "../live";
import { PageError } from "./Error";
import type { usePrefs } from "./usePrefs";
import { Button } from "../../common/Button";
import { Skeleton } from "../../common/Skeleton";
import { Switch } from "../../common/Switch";

type Row = { meeting: PastMeeting; state: NoteState | undefined };

type Status = "synced" | "refused" | "pending" | "unsent" | "unsummarised" | "trashed" | "gone";

/** Where a meeting's note is: in Nodex, out of it (RF-65), refused, waiting, not sent, or nothing to send yet. */
function status({ meeting, state }: Row): Status {
  // Out of Nodex: only the meeting's own Restore or Send again writes it.
  if (meeting.note_removed) return meeting.note_removed;
  // An edit Nodex didn't answer waits: the note isn't as the meeting shows it yet (R4-02).
  if (meeting.note_waiting) return "pending";
  if (state?.synced_at_ms || meeting.note?.status === "sent") return "synced";
  if (state?.last_error || meeting.note?.status === "failed") return "refused";
  if (meeting.note?.status === "pending") return "pending";
  return meeting.summary ? "unsent" : "unsummarised";
}

/** Meetings ⚙ › Summaries' Nodex group, as Meeting Transcriber's Nodex page: "Sync to Nodex" (RF-32), each meeting's
 * note and its state, sending one again, and sending the past meetings that never reached Nodex. Nodex's server and
 * key are Nexus's own sign-in. With the switch off nothing is sent, so the send buttons go. */
export function Nodex({ prefs }: { prefs: ReturnType<typeof usePrefs> }) {
  const { t } = useTranslation();
  const syncing = prefs.view?.settings.syncNodex ?? true;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sending, setSending] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    Promise.all([meetingsHistory(), meetingNotes()]).then(
      ([past, notes]) => setRows(past.map((meeting) => ({ meeting, state: notes.find((n) => n.id === meeting.id) }))),
      (e) => setError(errorCode(e)),
    );
  useEffect(() => {
    load();
  }, []);
  // One at a time, as the outbox sends them.
  const send = async (ids: string[]) => {
    setSending(ids);
    for (const id of ids) {
      await sendMeetingNote(id).then(
        () => setError(null),
        (e) => setError(errorCode(e)),
      );
      setSending((left) => left.filter((x) => x !== id));
    }
    load();
  };
  const unsent = (rows ?? []).filter((row) => status(row) === "unsent").map((row) => row.meeting.id);

  return (
    <section className="settings-group" aria-label={t("meetingsSettings.nodex.title")}>
      <h2>{t("meetingsSettings.nodex.title")}</h2>
      <PageError code={error} />
      {prefs.view && (
        <Switch
          label={t("meetingsSettings.nodex.sync")}
          checked={syncing}
          onChange={(syncNodex) => prefs.change({ syncNodex })}
        />
      )}
      {syncing && (
        <div className="settings-row">
          <Button
            className="settings-button"
            disabled={unsent.length === 0}
            pending={sending.length > 1}
            onClick={() => send(unsent)}
          >
            {t("meetingsSettings.nodex.sendPast", { count: unsent.length })}
          </Button>
        </div>
      )}
      {!rows && !error && <Skeleton count={4} />}
      {rows?.length === 0 && <p className="settings-hint">{t("meetingsSettings.nodex.empty")}</p>}
      <ul className="meetings-settings-list">
        {rows?.map((row) => {
          const { meeting, state } = row;
          const now = status(row);
          return (
            <li key={meeting.id} className="settings-row">
              <span>
                {meeting.title || t("meetingsSettings.untitled")}
                <span className="settings-hint">
                  {" · "}
                  {stamp(meeting.started_at_ms)} ·{" "}
                  {t(`meetingsSettings.nodex.status.${now}`, {
                    when: state?.synced_at_ms ? stamp(state.synced_at_ms) : "",
                  })}
                </span>
                {now === "refused" && state?.last_error && <span className="settings-error">: {state.last_error}</span>}
              </span>
              {syncing && !["unsummarised", "pending", "trashed", "gone"].includes(now) && (
                <Button
                  className="settings-button"
                  pending={sending.includes(meeting.id)}
                  onClick={() => send([meeting.id])}
                >

                  {t(
                    sending.includes(meeting.id)
                      ? "meetingsSettings.nodex.sending"
                      : now === "unsent"
                        ? "meetingsSettings.nodex.send"
                        : "meetingsSettings.nodex.retry",
                  )}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
