import backIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_16_regular.svg?raw";
import slowIcon from "@fluentui/svg-icons/icons/animal_turtle_16_regular.svg?raw";
import pauseIcon from "@fluentui/svg-icons/icons/pause_16_filled.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_16_filled.svg?raw";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Slider } from "../../common/Slider";
import { saySystem } from "../lib/systemVoice";
import { clock } from "../lib/time";
import { claimSound, isStopped, SLOW, stopSound } from "../voice/sound";
import { VoiceNote } from "../voice/VoiceNote";
import "./Player.css";

/** About a sentence. */
const BACK_SECONDS = 5;

/**
 * What a listening exercise plays, in the app's voice: heard, never written here. Pausing, going back, seeking and slower
 * are always there: it is how one practises, not a help. `url` is asked at each play from the start, which `play` counts,
 * for a source that changes voices. `heard`: its text, for Windows' own voice when the app's can't say it.
 */
export function Player(props: {
  url: (play: number) => string;
  heard: () => Promise<{ text: string; language: string }>;
  /** BCP-47. */
  language: string | null;
}) {
  const { url, heard, language } = props;
  const { t } = useTranslation("exercise");
  const audio = useRef<HTMLAudioElement>(null);
  const plays = useRef(0);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [unplayable, setUnplayable] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);

  useEffect(() => {
    const element = audio.current!;
    return () => {
      element.pause();
      stopSound();
    };
  }, []);

  const setRate = (slow: boolean) => {
    const element = audio.current!;
    // A new sound starts at the default one.
    element.defaultPlaybackRate = element.playbackRate = slow ? SLOW : 1;
  };
  const toggle = async () => {
    const element = audio.current!;
    if (!element.paused) return element.pause();
    if (!element.src || element.ended || element.error) element.src = url(plays.current++);
    setRate(slow);
    setUnplayable(false);
    claimSound(element);
    try {
      await element.play();
    } catch (error) {
      if (isStopped(error)) return;
      const said = await heard().then(
        ({ text, language }) => saySystem(text, language, { rate: slow ? SLOW : 1 }),
        () => false,
      );
      setUnplayable(!said);
    }
  };
  const seek = (to: number) => {
    audio.current!.currentTime = to;
    setAt(to);
  };

  return (
    <div className="player">
      <audio
        ref={audio}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
        onDurationChange={({ currentTarget: { duration } }) => setLength(Number.isFinite(duration) ? duration : 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setPlaying(false)}
      />
      <Button className="button button-small" onClick={() => void toggle()}>
        <Icon svg={playing ? pauseIcon : playIcon} small />
        {t(playing ? "work.heard.pause" : "work.heard.play")}
      </Button>
      <Button className="button button-small button-ghost" disabled={!length} onClick={() => seek(Math.max(0, at - BACK_SECONDS))}>
        <Icon svg={backIcon} small />
        {t("work.heard.back")}
      </Button>
      <Button
        className="button button-small button-ghost"
        aria-pressed={slow}
        onClick={() => {
          setSlow(!slow);
          setRate(!slow);
        }}
      >
        <Icon svg={slowIcon} small />
        {t("work.heard.slower")}
      </Button>
      <span className="player-place">
        <Slider label={t("work.heard.position")} value={at} max={length || 1} step={0.1} valueText={clock(at)} disabled={!length} onChange={seek} />
        <span className="player-time">
          {clock(at)} / {clock(length)}
        </span>
      </span>
      {language && <VoiceNote language={language} />}
      <p role="status" className="player-problem">
        {unplayable && t("work.heard.unplayable")}
      </p>
    </div>
  );
}
