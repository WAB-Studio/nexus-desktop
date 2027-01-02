import backIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_16_regular.svg?raw";
import slowIcon from "@fluentui/svg-icons/icons/animal_turtle_16_regular.svg?raw";
import pauseIcon from "@fluentui/svg-icons/icons/pause_16_filled.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_16_filled.svg?raw";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Spinner } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Slider } from "../../common/Slider";
import { saySystem } from "../lib/systemVoice";
import { clock } from "../lib/time";
import { claimSound, isStopped, SLOW, stopSound } from "../voice/sound";
import { VoiceNote } from "../voice/VoiceNote";
import { useQwen, useVoices } from "../voice/voices";
import "./Player.css";

/** About a sentence. */
const BACK_SECONDS = 5;

/**
 * What a listening exercise plays, in the app's voice: heard, never written here. Pausing, going back, seeking and slower
 * are always there: it is how one practises, not a help. It loads at the first press: an exercise has several, and the
 * app's voice makes one sound at a time. Played again, it is the same sound. `heard`: its text, for Windows' own voice when
 * the app's can't say it.
 */
export function Player(props: {
  sound: () => Promise<string>;
  heard: () => Promise<{ text: string; language: string }>;
  /** BCP-47. */
  language: string | null;
  /** Once nothing can say it here, and no voice is on its way. */
  unable?: ReactNode;
}) {
  const { sound, heard, language, unable } = props;
  const { t } = useTranslation("exercise");
  const audio = useRef<HTMLAudioElement>(null);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [unplayable, setUnplayable] = useState(false);
  const coming = useVoices(language ?? "")?.state === "coming";
  const qwen = useQwen();
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);

  useEffect(() => {
    const element = audio.current!;
    return () => {
      element.pause();
      stopSound();
      // Still on its way: nobody waits for it any more.
      if (element.hasAttribute("src") && element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        element.removeAttribute("src");
        element.load();
      }
    };
  }, []);

  const setRate = (slow: boolean) => {
    const element = audio.current!;
    // A new sound starts at the default one.
    element.defaultPlaybackRate = element.playbackRate = slow ? SLOW : 1;
  };
  const play = async (slow: boolean) => {
    const element = audio.current!;
    setUnplayable(false);
    claimSound(element);
    try {
      // The browser keeps what an address played for some minutes: another voice is another address.
      if (!element.hasAttribute("src") || element.error) element.src = `${await sound()}#${qwen ? "qwen" : "piper"}`;
      setRate(slow);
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
  /** Heard at once: what was played and has stopped plays again, and what plays goes on at the new speed. */
  const changeSpeed = () => {
    const element = audio.current!;
    setSlow(!slow);
    setRate(!slow);
    if (element.hasAttribute("src") && element.paused) void play(!slow);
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
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onPause={() => setPlaying(false)}
        onError={() => setPlaying(false)}
      />
      <Button className="button button-small" onClick={() => (audio.current!.paused ? void play(slow) : audio.current!.pause())}>
        {playing && waiting ? <Spinner /> : <Icon svg={playing ? pauseIcon : playIcon} small />}
        {t(playing ? "work.heard.pause" : "work.heard.play")}
      </Button>
      <Button className="button button-small button-ghost" disabled={!length} onClick={() => seek(Math.max(0, at - BACK_SECONDS))}>
        <Icon svg={backIcon} small />
        {t("work.heard.back")}
      </Button>
      <Button className="button button-small button-ghost" aria-pressed={slow} onClick={changeSpeed}>
        <Icon svg={slowIcon} small />
        {t("work.heard.slower")}
      </Button>
      <span className="player-place">
        <Slider label={t("work.heard.position")} value={at} max={Math.ceil(length * 10) / 10 || 1} step={0.1} valueText={clock(at)} disabled={!length} onChange={seek} />
        <span className="player-time">
          {clock(at)} / {clock(length)}
        </span>
      </span>
      {language && <VoiceNote language={language} />}
      <p role="status" className="player-problem">
        {unplayable && !coming && t("work.heard.unplayable")}
      </p>
      {unplayable && !coming && unable}
    </div>
  );
}
