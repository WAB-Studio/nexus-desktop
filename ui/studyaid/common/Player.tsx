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
import { audio, isStopped, playSound, SLOW, stopSound, takeSound } from "../voice/sound";
import { VoiceNote } from "../voice/VoiceNote";
import { useVoices } from "../voice/voices";
import "./Player.css";

/** About a sentence. */
const BACK_SECONDS = 5;
/** What has not moved for this long is over: an iPhone may not say that a sound ended. */
const STILL_MS = 1_000;

/**
 * What a listening exercise plays, in the app's voice: heard, never written here. Pausing, going back, seeking and slower
 * are always there: it is how one practises, not a help. It loads at the first press: an exercise has several, and the
 * app's voice makes one sound at a time. `heard`: its text, for the system's own voice when the app's can't say it.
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
  /** Whether what plays is this one's: there is one `<audio>` for all. */
  const isMine = useRef((): boolean => false);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [unplayable, setUnplayable] = useState(false);
  const coming = useVoices(language ?? "")?.state === "coming";
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);

  useEffect(() => {
    const element = audio();
    const leaving = new AbortController();
    const on = (event: string, tell: () => void) => element.addEventListener(event, () => isMine.current() && tell(), { signal: leaving.signal });
    on("timeupdate", () => setAt(element.currentTime));
    on("durationchange", () => setLength(Number.isFinite(element.duration) ? element.duration : 0));
    on("play", () => setPlaying(true));
    on("waiting", () => setWaiting(true));
    on("playing", () => setWaiting(false));
    for (const event of ["pause", "error"]) on(event, () => setPlaying(false));
    return () => {
      if (isMine.current()) stopSound();
      leaving.abort();
    };
  }, []);
  useEffect(() => {
    if (!playing || waiting) return;
    const element = audio();
    let last = -1;
    const timer = setInterval(() => {
      if (element.currentTime === last) {
        element.pause();
        setPlaying(false);
      }
      last = element.currentTime;
    }, STILL_MS);
    return () => clearInterval(timer);
  }, [playing, waiting]);

  const setRate = (slow: boolean) => {
    const element = audio();
    element.defaultPlaybackRate = element.playbackRate = slow ? SLOW : 1;
  };
  const play = async (slow: boolean) => {
    const element = audio();
    // Where it was, and from the beginning once it ended.
    const from = length && at >= length - 0.1 ? 0 : at;
    setUnplayable(false);
    try {
      if (isMine.current() && !element.error) {
        setRate(slow);
        element.currentTime = from;
        await element.play();
      } else {
        isMine.current = takeSound(() => {
          setPlaying(false);
          setWaiting(false);
        });
        setPlaying(true);
        setWaiting(true);
        await playSound(sound(), { rate: slow ? SLOW : 1, at: from, isMine: isMine.current });
      }
    } catch (error) {
      if (isStopped(error)) return;
      isMine.current = () => false;
      setPlaying(false);
      setWaiting(false);
      const said = await heard().then(
        ({ text, language }) => saySystem(text, language, { rate: slow ? SLOW : 1 }),
        () => false,
      );
      setUnplayable(!said);
    }
  };
  const pause = () => {
    // On its way, nobody waits for it any more.
    if (waiting) stopSound();
    else audio().pause();
  };
  /** Heard at once: what was played and has stopped plays again, and what plays goes on at the new speed. */
  const changeSpeed = () => {
    setSlow(!slow);
    if (!isMine.current()) return;
    setRate(!slow);
    if (audio().paused) void play(!slow);
  };
  const seek = (to: number) => {
    if (isMine.current()) audio().currentTime = to;
    setAt(to);
  };

  return (
    <div className="player">
      <Button className="button button-small" onClick={() => (playing ? pause() : void play(slow))}>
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
