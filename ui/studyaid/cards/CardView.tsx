import deleteIcon from "@fluentui/svg-icons/icons/delete_20_regular.svg?raw";
import wrongIcon from "@fluentui/svg-icons/icons/flag_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { DueCard } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Menu } from "../../common/Menu";
import { Credit } from "../common/Credit";
import { Listen } from "../common/Listen";
import { MathText } from "../common/MathText";
import { SoundFigure } from "../common/SoundFigure";
import { api, keys } from "../data/client";
import type { ApiError } from "../data/server";
import { mathName } from "../lib/mathName";
import { sayWord } from "../voice/sound";
import { spokenOf, Take, type Said } from "../voice/Take";
import { VoiceNote } from "../voice/VoiceNote";
import { secondsSince } from "./secondsSince";
import { ShadowPanel } from "./ShadowPanel";
import { useCardAudio } from "./useCardAudio";
import { UseCard } from "./UseCard";

/** A question of no more letters than this is written large. */
const SHORT = 14;

const RATINGS = ["again", "hard", "good", "easy"] as const;

/**
 * A card, in the way the server asks for it: read or heard, to recall what it means, or said from what it means, and
 * rated by the student; or used in a sentence. One that can't be heard here is read, and reviewed as read.
 *
 * It is the top one of the pile, its question in the middle, and a touch anywhere on it turns it: the button that does
 * covers it, under what has a use of its own. Its question then goes up as much as the answer needs.
 */
export function CardView(props: {
  card: DueCard;
  /** It is `reviewed`, or gone: the next one comes. */
  onDone: (reviewed: boolean) => Promise<void>;
}) {
  const { card, onDone } = props;
  const { front, language, sound } = card;
  const { t } = useTranslation(["home", "exercise"]);
  const queries = useQueryClient();
  const audio = useCardAudio(card);
  /** How the card was asked, once its answer shows: what fails to play afterwards does not change it. */
  const [asked, setAsked] = useState<Exclude<DueCard["mode"], "use">>();
  const [said, setSaid] = useState<Said | null>(null);
  /** Whom to thank for what the word's own button played. */
  const [thanks, setThanks] = useState<DueCard["credit"] | null>(null);
  const mode = asked ?? (card.mode === "listen" && audio.unplayable ? "recall" : card.mode);
  const listening = mode === "listen" && !asked;
  const saying = mode === "say" && !asked;
  const question = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  /** Of this review: sent again because its answer was lost, it counts once. */
  const review = useRef(crypto.randomUUID());
  const since = useRef(Date.now());

  const { play } = audio;
  const finish = useMutation({
    mutationFn: async ({ action, reviewed }: { action: () => Promise<void>; reviewed: boolean }) => {
      await action().catch(async (error: ApiError) => {
        // Another PC removed it.
        if (error.status === 404) await onDone(false);
        throw error;
      });
      await onDone(reviewed);
    },
    onSuccess: () => {
      review.current = crypto.randomUUID();
    },
  });
  const undo = () =>
    api.restoreCard(card.id).then(
      () => queries.invalidateQueries({ queryKey: keys.cardsDue }),
      (error: ApiError) => toast.error(error.message),
    );
  const remove = (wrong: boolean) =>
    finish.mutate({
      action: async () => {
        await api.removeCard(card.id, wrong);
        toast(t("review.removed"), { action: { label: t("review.undo"), onClick: () => void undo() } });
      },
      reviewed: false,
    });
  const show = (mode: Exclude<DueCard["mode"], "use">) => {
    const top = () => question.current!.getBoundingClientRect().top;
    const before = top();
    flushSync(() => setAsked(mode));
    // None with reduced motion: the token is zero.
    const duration = parseFloat(getComputedStyle(question.current!).getPropertyValue("--duration-slide"));
    question.current!.animate?.([{ translate: `0 ${before - top()}px` }, { translate: "0 0" }], { duration, easing: "ease-out" });
    answer.current!.focus({ preventScroll: true });
    if (mode === "say") void play();
  };
  const rate = (rating: 1 | 2 | 3 | 4) =>
    finish.mutate({
      action: () =>
        api.reviewCard(card.id, {
          key: review.current,
          rating,
          mode: asked,
          seconds: secondsSince(since.current),
          ...(said && { spoken: spokenOf(said) }),
        }),
      reviewed: true,
    });

  const words = listening ? t("review.listenTitle") : saying ? (card.means ?? "") : front;
  const [meaning, ...more] = card.back.split("\n");
  const rated = !!asked && mode !== "use";
  return (
    <>
      <section className="pile study-card pop">
        <div className="card-menu">
          <Menu
            label={t("submission.more", { ns: "exercise" })}
            disabled={finish.isPending}
            items={[
              { label: t("review.remove"), icon: deleteIcon, onSelect: () => remove(false) },
              ...(rated ? [{ label: t("review.wrong"), icon: wrongIcon, onSelect: () => remove(true) }] : []),
            ]}
          />
        </div>
        <div className="card-body">
          <div ref={question} className="card-question" data-short={words.length <= SHORT || undefined}>
            {/* Of a sound, a question in the student's language. */}
            <h2 lang={listening || saying || sound ? undefined : language}>{listening ? words : <MathText text={words} />}</h2>
            {rated && card.reading && <p className="card-reading">{card.reading}</p>}
            {listening && <Listen className="button button-icon card-sound" label={t("review.listenAgain")} play={play} auto />}
            {!listening && !saying && !sound && language && (
              <Listen className="button button-icon card-sound" label={t("review.play", { text: mathName(front) ?? front })} play={() => sayWord(front, language, setThanks)} />
            )}
            {language && <VoiceNote language={language} />}
            {card.mode === "listen" && mode === "recall" && <p className="card-hint">{t("review.noAudio")}</p>}
            {listening && <p className="card-hint">{t(sound ? "review.soundHint" : "review.listenHint")}</p>}
            {saying && <p className="card-hint">{t("review.sayHint")}</p>}
            {/* To say, its sentence without the word; else only of a word with another card: which sense this one asks for,
                without its meaning. */}
            {card.cue && !listening && (
              <div className="card-hint">
                <MathText text={mode === "listen" && card.listen ? t("review.heard", { text: card.listen }) : t("review.cue", { cue: card.cue })} />
              </div>
            )}
          </div>
          {mode === "say" && language && <Take place={`card/${card.id}`} language={language} said={said} onSaid={setSaid} readOnly={!!asked} />}
          {mode === "use" && <UseCard card={card} onDone={() => onDone(true)} />}
          {rated && (
            <>
              <div ref={answer} tabIndex={-1} className="card-back rise">
                <p className="card-meaning">
                  <MathText text={meaning!} />
                </p>
                {more.map((line, index) => (
                  <p key={index}>
                    <MathText text={line} />
                  </p>
                ))}
              </div>
              {sound && language ? <SoundFigure sounds={[sound]} language={language} /> : <Credit credit={thanks ?? card.credit} />}
              {mode === "listen" && !sound && card.listen && language && <ShadowPanel card={card.id} language={language} voice={audio} />}
            </>
          )}
        </div>
        {!asked && mode !== "use" && (
          <Button className="card-turn" onClick={() => show(mode)}>
            {t("review.showAnswer")}
          </Button>
        )}
      </section>
      {rated && (
        <div className="card-ratings rise">
          {RATINGS.map((name, index) => (
            <Button key={name} className="button" disabled={finish.isPending} onClick={() => rate((index + 1) as 1 | 2 | 3 | 4)}>
              {t(`review.ratings.${name}`)}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
