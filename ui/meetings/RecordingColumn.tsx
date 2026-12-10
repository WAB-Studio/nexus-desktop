import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_20_regular.svg?raw";
import warningIcon from "@fluentui/svg-icons/icons/warning_20_regular.svg?raw";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { changeMeetingMic, changeMeetingOthers, pauseMeeting, stopMeeting, type CurrentMeeting } from "../api/meetings";
import { CaptionText } from "./CaptionText";
import { micChoices, micOf, micValue, othersChoices, othersOf, othersValue } from "./choice";
import { elapsed, useCaptions, useClock, useMeetingName } from "./live";
import { useDevices, useLevels } from "./meter";
import { Picker } from "./Picker";
import { Channel, Stopwatch } from "./Recorder";
import { RecorderNotices } from "./RecorderNotices";

type Recording = Extract<CurrentMeeting["stage"], { kind: "recording" }>;

/**
 * One meeting recording now, as a column beside the others (RF-28, RF-29, RF-30): its app and title, its microphone
 * and audio source (changeable while it records), a warning when it may hear another recording, its timer, both
 * channels' cones, Pause and "Stop and summarise", what went wrong with a channel, and its live captions.
 */
export function RecordingColumn(props: {
  meeting: CurrentMeeting;
  /** The other meetings recording at the same time. */
  others: CurrentMeeting[];
  devices: ReturnType<typeof useDevices>;
}) {
  const { meeting, devices } = props;
  const stage = meeting.stage as Recording;
  const { t } = useTranslation();
  const name = useMeetingName();
  const time = useClock(true);
  const readings = useLevels(meeting.id, stage.others, stage.mic);
  const othersPicker = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState(false);
  const [notice, setNotice] = useState<{ key: string; name?: string } | null>(null);
  const title = meeting.title || name(meeting) || t("meetings.untitled");
  const picked = othersValue(stage.others);
  const recorded = stage.others.kind === "program" ? stage.others : null;

  // A choice changes what the recording hears.
  const change = (call: Promise<void>, failure: { key: string; name?: string }) => {
    setSwitching(true);
    setNotice(null);
    call.then(
      () => setSwitching(false),
      () => {
        setSwitching(false);
        setNotice(failure);
      },
    );
  };
  const pickOthers = (value: string) => {
    const next = othersOf(value, devices.sources);
    if (!next) return;
    const failure =
      next.kind === "all" ? { key: "meetings.recorder.allFailed" } : { key: "meetings.recorder.programFailed", name: next.name };
    change(changeMeetingOthers(meeting.id, next), failure);
  };
  const pickMic = (value: string) =>
    change(changeMeetingMic(meeting.id, micOf(value, devices.mics)), { key: "meetings.recorder.micFailed" });
  const failed = () => setNotice({ key: "meetings.errors.failed" });

  return (
    <article className="recording" aria-label={title}>
      <div className="recording-head">
        <span className="recorder-badge">{t(`meetings.apps.${meeting.app}`)}</span>
        <span className="recording-title">{title}</span>
      </div>
      <div className="recording-sources">
        <span className="recording-source">
          {t("meetings.recorder.micLine")}
          <Picker
            label={t("meetings.recorder.me")}
            value={micValue(stage.mic)}
            disabled={switching}
            onOpen={devices.reload}
            onChange={pickMic}
            choices={micChoices(t, devices.mics)}
          />
        </span>
        <span className="recording-source">
          {t("meetings.recorder.audioLine")}
          <Picker
            buttonRef={othersPicker}
            label={t("meetings.recorder.others")}
            value={picked}
            disabled={switching}
            onOpen={devices.reload}
            onChange={pickOthers}
            choices={othersChoices(t, devices.sources, picked, recorded)}
          />
        </span>
        <DoubleAudio stage={stage} others={props.others} onOnlyOne={() => othersPicker.current?.focus()} />
      </div>
      <Stopwatch ms={elapsed(stage, time)} />
      <div className="recording-meters">
        <Channel name={t("meetings.recorder.othersShort")} reading={readings.app} paused={stage.paused} meter={t("meetings.recorder.meterOthers")} />
        <Channel name={t("meetings.recorder.me")} reading={readings.mic} paused={stage.paused} meter={t("meetings.recorder.meterMe")} />
      </div>
      <div className="recording-actions">
        <button
          className="owl-button outline"
          aria-label={t(stage.paused ? "meetings.recorder.resumeOne" : "meetings.recorder.pauseOne", { title })}
          onClick={() => pauseMeeting(meeting.id, !stage.paused).catch(failed)}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: stage.paused ? playIcon : pauseIcon }} />
          {t(stage.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
        </button>
        <button
          className="owl-button"
          aria-label={t("meetings.recorder.stopOne", { title })}
          onClick={() =>
            stopMeeting(meeting.id).then((kept) => kept || setNotice({ key: "meetings.recorder.tooShort" }), failed)
          }
        >
          {t("meetings.recorder.stopAndSummarise")}
        </button>
      </div>
      <div className="recording-notices">
        {notice && (
          <p className="meetings-status attention" role="alert">
            {t(notice.key, { name: notice.name })}
          </p>
        )}
        <RecorderNotices id={meeting.id} stage={stage} time={time} onChange={() => othersPicker.current?.focus()} />
      </div>
      <LiveCaptions id={meeting.id} />
    </article>
  );
}

/**
 * The amber ⚠ when this recording may hear another one: both on one microphone (RF-29), or this one records all
 * system audio while another records too. Its popover says why and offers to record just one source.
 */
function DoubleAudio({ stage, others, onOnlyOne }: { stage: Recording; others: CurrentMeeting[]; onOnlyOne: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const allAudio = stage.others.kind === "all" && others.length > 0;
  if (!allAudio && !stage.shares_mic) return null;
  return (
    <>
      <button className="recording-warning" popoverTarget={id} aria-label={t("meetings.recorder.sharedAudio")}>
        <span aria-hidden dangerouslySetInnerHTML={{ __html: warningIcon }} />
      </button>
      <div id={id} popover="auto" className="recording-popover">
        {allAudio && <p>{t("meetings.recorder.sharedAudioHelp")}</p>}
        {stage.shares_mic && <p>{t("meetings.live.micShared", { name: stage.mic?.name || t("meetings.recorder.defaultOnly") })}</p>}
        {allAudio && (
          <button className="recording-popover-action" popoverTarget={id} popoverTargetAction="hide" onClick={onOnlyOne}>
            {t("meetings.recorder.recordOnlyOne")}
          </button>
        )}
      </div>
    </>
  );
}

/** What Deepgram hears now: the last lines and the one being heard, newest at the bottom (RF-30). */
function LiveCaptions({ id }: { id: string }) {
  const { t } = useTranslation();
  const caption = useCaptions().find((c) => c.id === id);
  return (
    <div className="recording-live">
      <span className="recording-live-head">
        <span className="meeting-dot" aria-hidden />
        {t("meetings.recorder.live")}
      </span>
      <div className="meetings-captions" role="log" aria-live="polite" aria-label={t("meetings.captions.title")}>
        <CaptionText caption={caption} />
      </div>
    </div>
  );
}
