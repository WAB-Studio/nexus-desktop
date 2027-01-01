import deleteIcon from "@fluentui/svg-icons/icons/delete_20_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import type { DueCard } from "studyaid-client/api";
import type { ApiError } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { useConfirm } from "../../common/useConfirm";
import { api } from "../data/client";
import { useLatest } from "../lib/useLatest";
import { sayWord } from "../voice/sound";
import { VoiceNote } from "../voice/VoiceNote";
import { ShadowPanel } from "./ShadowPanel";
import { useCardAudio } from "./useCardAudio";
import { UseCard } from "./UseCard";

const RATINGS = ["again", "hard", "good", "easy"] as const;

/**
 * A card, in the way the server asks for it: read or heard, to recall what it means and rate it, or used in a sentence.
 * One that can't be heard here is read, and reviewed as read.
 */
export function CardView(props: {
  card: DueCard;
  /** It is `reviewed`, or gone: the next one comes. */
  onDone: (reviewed: boolean) => Promise<void>;
}) {
  const { card, onDone } = props;
  const { front, language } = card;
  const { t } = useTranslation("home");
  const audio = useCardAudio(card);
  const { ask, dialog } = useConfirm();
  /** How the card was asked, once its answer shows: what fails to play afterwards does not change it. */
  const [asked, setAsked] = useState<DueCard["mode"]>();
  const mode = asked ?? (card.mode === "listen" && audio.unplayable ? "recall" : card.mode);
  const hidden = mode === "listen" && !asked;
  const answer = useRef<HTMLParagraphElement>(null);
  /** Of this review: sent again because its answer was lost, it counts once. */
  const review = useRef(crypto.randomUUID());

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
  const remove = () =>
    ask({
      title: t("review.removeTitle"),
      description: t("review.removeDescription", { text: front }),
      confirm: t("review.removeConfirm"),
      onConfirm: () => finish.mutate({ action: () => api.removeCard(card.id), reviewed: false }),
    });

  return (
    <section className="panel study-card pop">
      {dialog}
      <div className="card-front">
        {hidden && (
          <Button className="button button-icon" aria-label={t("review.listenAgain")} title={t("review.listenAgain")} onClick={() => void play()}>
            <Icon svg={speakerIcon} />
          </Button>
        )}
        <h2 lang={hidden ? undefined : language}>{hidden ? t("review.listenTitle") : front}</h2>
        {!hidden && language && (
          <Button
            className="button button-icon button-ghost"
            aria-label={t("review.play", { text: front })}
            title={t("review.play", { text: front })}
            onClick={() => void sayWord(front, language)}
          >
            <Icon svg={speakerIcon} />
          </Button>
        )}
        <Button
          className="button button-icon button-ghost card-remove"
          aria-label={t("review.remove")}
          title={t("review.remove")}
          disabled={finish.isPending}
          onClick={remove}
        >
          <Icon svg={deleteIcon} />
        </Button>
      </div>
      {language && <VoiceNote language={language} />}
      {card.mode === "listen" && mode === "recall" && <p className="card-hint">{t("review.noAudio")}</p>}
      {hidden && <p className="card-hint">{t("review.listenHint")}</p>}
      {/* Only of a word with another card: which sense this one asks for, without its meaning. */}
      {card.cue && !hidden && (
        <p className="card-hint">
          {mode === "listen" && card.listen ? t("review.heard", { text: card.listen }) : t("review.cue", { cue: card.cue })}
        </p>
      )}

      {mode === "use" ? (
        <UseCard card={card} onDone={() => onDone(true)} />
      ) : asked ? (
        <>
          <p ref={answer} tabIndex={-1} className="card-back rise">
            {card.back}
          </p>
          {mode === "listen" && card.listen && language && (
            <ShadowPanel card={card.id} language={language} voice={audio} />
          )}
          <div className="card-ratings rise-list">
            {RATINGS.map((rating, index) => (
              <Button
                key={rating}
                className="button"
                disabled={finish.isPending}
                onClick={() =>
                  finish.mutate({ action: () => api.reviewCard(card.id, review.current, (index + 1) as 1 | 2 | 3 | 4, mode), reviewed: true })
                }
              >
                {t(`review.ratings.${rating}`)}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <Button
          className="button button-primary card-action"
          onClick={() => {
            flushSync(() => setAsked(mode));
            answer.current!.focus();
          }}
        >
          {t("review.showAnswer")}
        </Button>
      )}
    </section>
  );
}
