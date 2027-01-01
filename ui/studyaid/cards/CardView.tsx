import deleteIcon from "@fluentui/svg-icons/icons/delete_20_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { DueCard } from "studyaid-client/api";
import type { ApiError } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Credit } from "../common/Credit";
import { SoundFigure } from "../common/SoundFigure";
import { api, keys } from "../data/client";
import { useLatest } from "../lib/useLatest";
import { sayWord } from "../voice/sound";
import { spokenOf, Take, type Said } from "../voice/Take";
import { VoiceNote } from "../voice/VoiceNote";
import { secondsSince } from "./secondsSince";
import { ShadowPanel } from "./ShadowPanel";
import { useCardAudio } from "./useCardAudio";
import { UseCard } from "./UseCard";

const RATINGS = ["again", "hard", "good", "easy"] as const;

/**
 * A card, in the way the server asks for it: read or heard, to recall what it means, or said from what it means, and
 * rated by the student; or used in a sentence. One that can't be heard here is read, and reviewed as read.
 */
export function CardView(props: {
  card: DueCard;
  /** It is `reviewed`, or gone: the next one comes. */
  onDone: (reviewed: boolean) => Promise<void>;
}) {
  const { card, onDone } = props;
  const { front, language, sound } = card;
  const { t } = useTranslation("home");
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
  const answer = useRef<HTMLParagraphElement>(null);
  /** Of this review: sent again because its answer was lost, it counts once. */
  const review = useRef(crypto.randomUUID());
  const since = useRef(Date.now());

  const { play } = audio;
  const answered = useLatest(asked);
  useEffect(() => {
    if (card.mode === "listen" && !answered.current) void play();
  }, [card.mode, play, answered]);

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
    flushSync(() => setAsked(mode));
    answer.current!.focus();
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

  return (
    <section className="panel study-card pop">
      <div className="card-front">
        {listening && (
          <Button className="button button-icon" aria-label={t("review.listenAgain")} title={t("review.listenAgain")} onClick={() => void play()}>
            <Icon svg={speakerIcon} />
          </Button>
        )}
        {/* Of a sound, a question in the student's language. */}
        <h2 lang={listening || saying || sound ? undefined : language}>
          {listening ? t("review.listenTitle") : saying ? card.means : front}
        </h2>
        {!listening && !saying && !sound && language && (
          <Button
            className="button button-icon button-ghost"
            aria-label={t("review.play", { text: front })}
            title={t("review.play", { text: front })}
            onClick={() => void sayWord(front, language, setThanks)}
          >
            <Icon svg={speakerIcon} />
          </Button>
        )}
        <Button
          className="button button-icon button-ghost card-remove"
          aria-label={t("review.remove")}
          title={t("review.remove")}
          disabled={finish.isPending}
          onClick={() => remove(false)}
        >
          <Icon svg={deleteIcon} />
        </Button>
      </div>
      {language && <VoiceNote language={language} />}
      {card.mode === "listen" && mode === "recall" && <p className="card-hint">{t("review.noAudio")}</p>}
      {listening && <p className="card-hint">{t(sound ? "review.soundHint" : "review.listenHint")}</p>}
      {saying && <p className="card-hint">{t("review.sayHint")}</p>}
      {/* To say, its sentence without the word; else only of a word with another card: which sense this one asks for, without
          its meaning. */}
      {card.cue && !listening && (
        <p className="card-hint">
          {mode === "listen" && card.listen ? t("review.heard", { text: card.listen }) : t("review.cue", { cue: card.cue })}
        </p>
      )}
      {mode === "say" && language && <Take language={language} said={said} onSaid={setSaid} readOnly={!!asked} />}

      {mode === "use" ? (
        <UseCard card={card} onDone={() => onDone(true)} />
      ) : asked ? (
        <>
          <p ref={answer} tabIndex={-1} className="card-back rise">
            {card.back}
          </p>
          {sound && language ? <SoundFigure sounds={[sound]} language={language} /> : <Credit credit={thanks ?? card.credit} />}
          {mode === "listen" && !sound && card.listen && language && <ShadowPanel card={card.id} language={language} voice={audio} />}
          <div className="card-ratings rise-list">
            {RATINGS.map((name, index) => (
              <Button key={name} className="button" disabled={finish.isPending} onClick={() => rate((index + 1) as 1 | 2 | 3 | 4)}>
                {t(`review.ratings.${name}`)}
              </Button>
            ))}
          </div>
          <Button className="button button-small button-ghost card-wrong" disabled={finish.isPending} onClick={() => remove(true)}>
            {t("review.wrong")}
          </Button>
        </>
      ) : (
        <Button className="button button-primary card-action" onClick={() => show(mode)}>
          {t("review.showAnswer")}
        </Button>
      )}
    </section>
  );
}
