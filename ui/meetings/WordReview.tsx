import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import type { PastMeeting } from "../api/meetings";
import {
  meetingWordForms,
  meetingWordReview,
  saveMeetingCorrection,
  type Correction,
  type CorrectionScope,
  type Suspect,
  type WordReview as Review,
  type WrittenForm,
} from "../api/meetingsSettings";
import "./Detail.css";
import { isoStamp } from "./live";
import { Picker } from "../common/Picker";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";
import { Icon } from "../common/Icon";

/** How long typing rests before the meetings are searched. */
const TYPING_MS = 300;

interface Props {
  meeting: PastMeeting;
  /** `changed`: corrections were saved; the transcript and summary are read again. */
  onDone: (changed: boolean) => void;
}

/** Meeting Transcriber's "Words that come out wrong", opened from the meeting's Corrections card (R5-10): the word
 * as it should be, how it came out written across the meetings to tick and save, this meeting's possible mistakes,
 * and the corrections that already reach it. */
export function WordReview({ meeting, onDone }: Props) {
  const { t } = useTranslation();
  const [review, setReview] = useState<Review | null>(null);
  const [typed, setTyped] = useState("");
  const [where, setWhere] = useState("everywhere");
  const [forms, setForms] = useState<WrittenForm[] | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  // "Yes, that one": the suspect's form is ticked once the search finds it.
  const [pinned, setPinned] = useState<string | null>(null);
  // "No": not shown again while the view is open (Nexus keeps no list of right spellings).
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => meetingWordReview(meeting.id).then(setReview, (e) => setError(errorCode(e)));
  useEffect(() => {
    load();
  }, [meeting.id]);
  useEffect(() => {
    setForms(null);
    if (!typed.trim()) return;
    const timer = setTimeout(
      () =>
        meetingWordForms(typed).then((found) => {
          setForms(found);
          setTicked(pinned && found.some((form) => form.text === pinned) ? [pinned] : []);
          setPinned(null);
        }, (e) => setError(errorCode(e))),
      TYPING_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  const scope = (): CorrectionScope =>
    where === "meeting"
      ? { kind: "meeting", id: meeting.id }
      : where.startsWith("label:")
        ? { kind: "label", path: where.slice("label:".length) }
        : { kind: "everywhere" };
  const saving = useAction(async () => {
    const right = typed.trim();
    try {
      for (const wrong of ticked)
        await saveMeetingCorrection({ id: crypto.randomUUID(), wrong, right, match_mode: "ignore_case", scope: scope() });
      setError(null);
    } catch (e) {
      setError(errorCode(e));
    }
    setChanged(true);
    setTyped("");
    setTicked([]);
    load();
  });
  const thatOne = (suspect: Suspect) => {
    setPinned(suspect.word);
    setTyped(suspect.looks_like);
  };
  const toggle = (text: string) =>
    setTicked(ticked.includes(text) ? ticked.filter((other) => other !== text) : [...ticked, text]);
  const suspects = (review?.suspects ?? []).filter((suspect) => !dismissed.includes(suspect.word));

  return (
    <article
      className="meetings-review"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !(event.target as HTMLElement).closest("input, select")) onDone(changed);
      }}
    >
      <header className="meetings-detail-head">
        <button className="meetings-icon-button" aria-label={t("meetings.detail.back")} onClick={() => onDone(changed)}>
          <Icon svg={back} />
        </button>
        <div>
          <h1>{t("meetings.review.title")}</h1>
          <p className="meetings-data">{`${meeting.title ?? meeting.context} · ${isoStamp(meeting.started_at_ms)}`}</p>
        </div>
      </header>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      <div className="meetings-columns">
        <div className="meetings-main">
          <section className="meetings-card">
            <div className="meetings-review-word">
              <label className="meetings-field">
                <span className="meetings-label">{t("meetings.review.asItShouldBe")}</span>
                <input className="meetings-select" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
              </label>
              <Picker
                label={t("meetingsSettings.corrections.where")}
                value={where}
                onChange={setWhere}
                choices={[
                  { value: "everywhere", label: t("meetingsSettings.corrections.everywhere") },
                  { value: "meeting", label: t("meetings.correct.thisMeeting") },
                  ...meeting.labels.map((path) => ({ value: `label:${path}`, label: t("meetings.review.onlyUnder", { path }) })),
                ]}
              />
            </div>
            <h2 className="meetings-label">{t("meetings.review.cameOut")}</h2>
            {forms?.length === 0 && <p className="meetings-data">{t("meetings.review.noMatches")}</p>}
            {forms?.map((form) => (
              <label key={form.text} className="meetings-review-form">
                <input type="checkbox" className="check" checked={ticked.includes(form.text)} onChange={() => toggle(form.text)} />
                <span>{form.text}</span>
                <span className="meetings-data">
                  {`${t("meetings.review.times", { count: form.times })} · ${t("meetings.labels.count", { count: form.meetings })}`}
                </span>
              </label>
            ))}
            <Button
              className="meetings-button primary meetings-end"
              disabled={!typed.trim() || ticked.length === 0}
              pending={saving.pending}
              onClick={() => void saving.run()}
            >
              {t("meetings.review.save", { count: ticked.length })}
            </Button>
            {suspects.length > 0 ? (
              <div className="meetings-review-suspects">
                <h2 className="meetings-label">{t("meetings.review.possible")}</h2>
                {suspects.map((suspect) => (
                  <div key={suspect.word} className="meetings-review-suspect">
                    <div>
                      <p>{suspect.word}</p>
                      <p className="meetings-data">
                        {t("meetings.review.looksLike", {
                          times: t("meetings.review.times", { count: suspect.times }),
                          like: suspect.looks_like,
                          likeTimes: t("meetings.review.times", { count: suspect.looks_like_times }),
                        })}
                      </p>
                    </div>
                    <button className="meetings-button" onClick={() => setDismissed([...dismissed, suspect.word])}>
                      {t("meetings.review.no")}
                    </button>
                    <button className="meetings-button" onClick={() => thatOne(suspect)}>
                      {t("meetings.review.yes")}
                    </button>
                  </div>
                ))}
              </div>
            ) : review ? (
              <p className="meetings-data">{t("meetings.review.nothing")}</p>
            ) : (
              !error && <Skeleton shape="lines" count={3} />
            )}

          </section>
        </div>
        <aside className="meetings-side">
          <section className="meetings-card">
            <h2 className="meetings-label">{t("meetings.review.fixed")}</h2>
            {review?.fixed.length === 0 && <p className="meetings-data">{t("meetings.review.noneFixed")}</p>}
            {fixedByRight(review?.fixed ?? []).map(([right, list]) => (
              <div key={right}>
                <p>{right}</p>
                <p className="meetings-data">{list.map((c) => c.wrong).join(", ")}</p>
              </div>
            ))}
          </section>
        </aside>
      </div>
    </article>
  );
}

/** As MT lists them: each right spelling once, with the forms it fixes. */
function fixedByRight(fixed: Correction[]): [string, Correction[]][] {
  const by = new Map<string, Correction[]>();
  for (const correction of fixed) by.set(correction.right, [...(by.get(correction.right) ?? []), correction]);
  return [...by.entries()];
}
