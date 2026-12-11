import backIcon from "@fluentui/svg-icons/icons/skip_back_10_20_regular.svg?raw";
import forwardIcon from "@fluentui/svg-icons/icons/skip_forward_10_20_regular.svg?raw";
import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_20_regular.svg?raw";
import volumeIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import mutedIcon from "@fluentui/svg-icons/icons/speaker_mute_20_regular.svg?raw";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { convertFileSrc } from "@tauri-apps/api/core";
import { clock } from "./live";

/**
 * A meeting's audio (both channels mixed by the core), streamed from `meeting-audio://` a range at a time when it
 * first plays, so a long meeting is never loaded whole. `null` once it turned out there is no audio on this PC.
 */
export function useAudio(id: string, removed = false) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [available, setAvailable] = useState<boolean | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const until = useRef<number | null>(null);

  /** Stops and lets the stream go; the next play loads it again. */
  const stop = () => {
    const element = audio.current;
    audio.current = null;
    if (!element) return;
    element.pause();
    element.removeAttribute("src");
    setPlaying(false);
  };
  // Another meeting, this one's audio deleted, or the page left: the stream goes.
  useEffect(() => stop, [id, removed]);

  const load = () => {
    if (audio.current) return audio.current;
    const element = new Audio(convertFileSrc(id, "meeting-audio"));
    element.ontimeupdate = () => {
      setAt(element.currentTime * 1000);
      if (until.current !== null && element.currentTime * 1000 >= until.current) element.pause();
    };
    element.onplay = () => setPlaying(true);
    element.onpause = () => setPlaying(false);
    element.oncanplay = () => setAvailable(true);
    // The core answers "not found" without audio.
    element.onerror = () => {
      setAvailable(false);
      setPlaying(false);
    };
    audio.current = element;
    return element;
  };

  /** Plays from `fromMs`, up to `toMs` if given. */
  const play = async (fromMs?: number, toMs?: number) => {
    const element = load();
    if (fromMs !== undefined) element.currentTime = fromMs / 1000;
    until.current = toMs ?? null;
    // A play the webview refuses must not leave the button on Pause with the time standing still (R3-03).
    element.play().catch(() => setPlaying(!element.paused));
  };
  const pause = () => audio.current?.pause();
  const seek = (ms: number) => {
    setAt(ms);
    load().currentTime = ms / 1000;
  };
  const setVolume = (volume: number) => {
    if (audio.current) audio.current.volume = volume;
  };
  const setRate = (rate: number) => {
    load().playbackRate = rate;
  };
  return { available: removed ? false : available, playing, at, play, pause, stop, seek, setVolume, setRate };
}

/** The playback speeds the speed button steps through. */
const RATES = [1, 1.25, 1.5, 2, 0.75];
/** How far the back and forward buttons jump. */
const JUMP_MS = 10_000;

/** The bar along the detail's bottom: back 10 s, play, forward 10 s, time, a seek track with a tick at each cited
 * moment, length, speed, mute and volume. */
export function Player(props: { audio: ReturnType<typeof useAudio>; length: number; marks?: number[] }) {
  const { audio, length } = props;
  const { t } = useTranslation();
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(RATES[0]);
  const change = (value: number, mute = false) => {
    setVolume(value);
    setMuted(mute);
    audio.setVolume(mute ? 0 : value);
  };
  const jump = (ms: number) => audio.seek(Math.min(length, Math.max(0, audio.at + ms)));
  const nextRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    audio.setRate(next);
  };
  const percent = (part: number, whole: number) => `${whole > 0 ? (Math.min(part, whole) / whole) * 100 : 0}%`;

  // Not sticky: with nothing to play it is a plain line, not a bar over the transcript (R4-03).
  if (audio.available === false) return <p className="meetings-data">{t("meetings.detail.noAudio")}</p>;
  return (
    <div className="meetings-player" role="region" aria-label={t("meetings.detail.player")}>
      <button className="meetings-player-button" aria-label={t("meetings.detail.back10")} onClick={() => jump(-JUMP_MS)}>
        <span aria-hidden dangerouslySetInnerHTML={{ __html: backIcon }} />
      </button>
      <button
        className="meetings-player-play"
        aria-label={t(audio.playing ? "meetings.detail.pause" : "meetings.detail.play")}
        onClick={() => (audio.playing ? audio.pause() : audio.play())}
      >
        <span aria-hidden dangerouslySetInnerHTML={{ __html: audio.playing ? pauseIcon : playIcon }} />
      </button>
      <button className="meetings-player-button" aria-label={t("meetings.detail.forward10")} onClick={() => jump(JUMP_MS)}>
        <span aria-hidden dangerouslySetInnerHTML={{ __html: forwardIcon }} />
      </button>
      <span className="meetings-player-time">{clock(audio.at)}</span>
      <span className="meetings-track">
        <input
          type="range"
          className="meetings-seek"
          style={{ "--played": percent(audio.at, length) } as CSSProperties}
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
      <span className="meetings-player-time">{clock(length)}</span>
      <button
        className="meetings-player-button meetings-player-rate"
        aria-label={t("meetings.detail.speed", { rate })}
        onClick={nextRate}
      >
        {t("meetings.detail.rate", { rate })}
      </button>
      <button
        className="meetings-player-button"
        aria-label={t(muted || volume === 0 ? "meetings.detail.unmute" : "meetings.detail.mute")}
        aria-pressed={muted}
        onClick={() => change(volume || 1, !muted)}
      >
        <span aria-hidden dangerouslySetInnerHTML={{ __html: muted || volume === 0 ? mutedIcon : volumeIcon }} />
      </button>
      <input
        type="range"
        className="meetings-seek meetings-volume-slider"
        style={{ "--played": percent(muted ? 0 : volume, 1) } as CSSProperties}
        aria-label={t("meetings.detail.volume")}
        min={0}
        max={1}
        step={0.05}
        value={muted ? 0 : volume}
        onChange={(event) => change(Number(event.target.value))}
      />
    </div>
  );
}
