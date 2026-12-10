import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_20_regular.svg?raw";
import volumeIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import mutedIcon from "@fluentui/svg-icons/icons/speaker_mute_20_regular.svg?raw";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingAudio } from "../api/meetings";
import { longClock } from "./live";

/**
 * A meeting's audio (both channels mixed by the core), loaded the first time it plays: a long meeting is
 * tens of megabytes. `null` once it turned out there is no audio on this PC.
 */
export function useAudio(id: string, removed = false) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const until = useRef<number | null>(null);

  // Another meeting, or this one's audio deleted: what was loaded goes.
  useEffect(
    () => () => {
      audio.current?.pause();
      if (audio.current) URL.revokeObjectURL(audio.current.src);
      audio.current = null;
    },
    [id, removed],
  );

  const load = async () => {
    if (audio.current) return audio.current;
    const bytes = await meetingAudio(id).catch(() => new ArrayBuffer(0));
    if (bytes.byteLength === 0) {
      setAvailable(false);
      return null;
    }
    const element = new Audio(URL.createObjectURL(new Blob([bytes], { type: "audio/wav" })));
    element.ontimeupdate = () => {
      setAt(element.currentTime * 1000);
      if (until.current !== null && element.currentTime * 1000 >= until.current) element.pause();
    };
    element.onplay = () => setPlaying(true);
    element.onpause = () => setPlaying(false);
    audio.current = element;
    setAvailable(true);
    return element;
  };

  /** Plays from `fromMs`, up to `toMs` if given. */
  const play = async (fromMs?: number, toMs?: number) => {
    const element = await load();
    if (!element) return;
    if (fromMs !== undefined) element.currentTime = fromMs / 1000;
    until.current = toMs ?? null;
    element.play().catch(() => {});
  };
  const pause = () => audio.current?.pause();
  const seek = (ms: number) => {
    setAt(ms);
    if (audio.current) audio.current.currentTime = ms / 1000;
    else play(ms).then(pause);
  };
  const setVolume = (volume: number) => {
    if (audio.current) audio.current.volume = volume;
  };
  return { available: removed ? false : available, playing, at, play, pause, seek, setVolume };
}

/** The bar under the detail, as Meeting Transcriber's: play, time, a seek track with a tick at each cited moment,
 * length, volume and mute. */
export function Player(props: { audio: ReturnType<typeof useAudio>; length: number; marks?: number[] }) {
  const { audio, length } = props;
  const { t } = useTranslation();
  const [volume, setVolume] = useState(1);
  // What mute gives back, as Meeting Transcriber keeps it.
  const [before, setBefore] = useState(1);
  const [showVolume, setShowVolume] = useState(false);
  const change = (value: number) => {
    if (value > 0) setBefore(value);
    setVolume(value);
    audio.setVolume(value);
  };

  if (audio.available === false) return <p className="meetings-player meetings-data">{t("meetings.detail.noAudio")}</p>;
  return (
    <div className="meetings-player">
      <button
        className="meetings-square"
        aria-label={t(audio.playing ? "meetings.detail.pause" : "meetings.detail.play")}
        onClick={() => (audio.playing ? audio.pause() : audio.play())}
      >
        <span aria-hidden dangerouslySetInnerHTML={{ __html: audio.playing ? pauseIcon : playIcon }} />
      </button>
      <span className="meetings-data">{longClock(audio.at)}</span>
      <span className="meetings-track">
        <input
          type="range"
          className="meetings-seek"
          aria-label={t("meetings.detail.seek")}
          min={0}
          max={Math.max(1, length)}
          step={1000}
          value={Math.min(audio.at, length)}
          onChange={(event) => audio.seek(Number(event.target.value))}
        />
        {length > 0 &&
          (props.marks ?? []).map((at, index) => (
            <span
              key={index}
              aria-hidden
              className="meetings-mark"
              style={{ left: `${Math.min(100, Math.max(0, (at / length) * 100))}%` }}
            />
          ))}
      </span>
      <span className="meetings-data">{longClock(length)}</span>
      <span className="meetings-volume">
        <button
          className="meetings-square"
          aria-label={t("meetings.detail.volume")}
          aria-expanded={showVolume}
          onClick={() => setShowVolume(!showVolume)}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: volume > 0 ? volumeIcon : mutedIcon }} />
        </button>
        {showVolume && (
          <input
            type="range"
            className="meetings-volume-slider"
            aria-label={t("meetings.detail.volume")}
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => change(Number(event.target.value))}
          />
        )}
      </span>
      <button
        className="meetings-square"
        aria-label={t(volume > 0 ? "meetings.detail.mute" : "meetings.detail.unmute")}
        aria-pressed={volume === 0}
        onClick={() => change(volume > 0 ? 0 : before)}
      >
        <span aria-hidden dangerouslySetInnerHTML={{ __html: volume > 0 ? mutedIcon : volumeIcon }} />
      </button>
    </div>
  );
}
