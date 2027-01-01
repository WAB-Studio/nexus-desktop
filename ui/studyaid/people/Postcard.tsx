import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MyCommunity } from "studyaid-client/community";
import { savePostcard } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { Copy } from "../../common/Copy";
import { Dialog } from "../../common/Dialog";
import { RadioGroup } from "../../common/RadioGroup";
import { base64 } from "../../common/useAttachment";
import { ActionError } from "../common/ActionError";
import { useCurriculum, useCurriculumProgress } from "../curriculum/useCurriculum";
import { courseShare } from "../lib/roadmap";
import { Capybara } from "../rest/Capybara";
import "../rest/rest.css";
import { drawPostcard, pictureOf, type Said } from "./drawPostcard";

type Choice = "studies" | "mastered" | "finished";

interface Props extends Pick<MyCommunity, "tracks"> {
  profile: NonNullable<MyCommunity["profile"]>;
  onClose: () => void;
}

/** An image of the student's to share: they see it whole and choose what it says. Nothing is sent. */
export function Postcard({ profile, tracks, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const animal = useRef<HTMLDivElement>(null);
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const names = [profile.name, `@${profile.handle}`] as const;
  const [who, setWho] = useState<string>(names[0]);
  const [without, setWithout] = useState<Choice[]>([]);

  // Theirs are also the paused ones and, published, those they no longer have.
  const active = curriculum?.tracks.filter((track) => track.active).map(({ id }) => id);
  const studies = tracks.filter(({ track }) => active?.includes(track)).map(({ card }) => card.name);
  const mastered = Object.values(progress?.topics ?? {}).filter(({ phase }) => phase === "mastered").length;
  const finished = curriculum?.courses.filter((course) => courseShare(course, progress) >= 1).length ?? 0;
  const counted = (choice: "mastered" | "finished", count: number) => ({ choice, count, label: t(`studyaid.view.postcard.${choice}`, { count }) });
  const counts = [counted("mastered", mastered), counted("finished", finished)].filter(({ count }) => count > 0);
  const heading = t("studyaid.view.postcard.studies");
  const choices: { choice: Choice; label: string }[] = [
    ...(studies.length ? [{ choice: "studies" as const, label: heading }] : []),
    ...counts.map(({ choice, count, label }) => ({ choice, label: `${count} ${label}` })),
  ];
  const has = (choice: Choice) => !without.includes(choice);
  const said: Said = {
    who,
    studies: studies.length && has("studies") ? { heading, names: studies } : undefined,
    counts: counts.filter(({ choice }) => has(choice)),
  };
  const shown = JSON.stringify(said);
  useEffect(() => {
    const draw = () => canvas.current && drawPostcard(canvas.current, JSON.parse(shown) as Said);
    draw();
    // With its own letters, if they were not here yet.
    void document.fonts.ready.then(draw);
  }, [shown]);

  const picture = () => pictureOf(canvas.current!, animal.current!.querySelector("svg")!);
  const save = useMutation({ mutationFn: async () => savePostcard(await base64(await picture())), meta: { inlineError: true } });
  const spoken = [who, ...(said.studies ? [`${heading}: ${studies.join(", ")}`] : []), ...said.counts.map(({ count, label }) => `${count} ${label}`)];
  return (
    <Dialog
      size="wide"
      title={t("studyaid.view.postcard.title")}
      onClose={onClose}
      actions={
        <>
          <span role="status">{save.data && t("common.saved")}</span>
          <Copy text={picture} />
          <Button className="button button-small" pending={save.isPending} onClick={() => save.mutate()}>
            {t("studyaid.view.postcard.save")}
          </Button>
        </>
      }
    >
      <div className="postcard">
        <canvas ref={canvas} role="img" aria-label={spoken.join(". ")} lang={i18n.language} />
        <div ref={animal} aria-hidden className="postcard-animal">
          <Capybara mood="idle" />
        </div>
      </div>
      <div className="postcard-choices">
        <RadioGroup inline label={t("studyaid.view.postcard.signature")} value={who} choices={names.map((name) => ({ value: name, label: name }))} onChange={setWho} />
        {choices.map(({ choice, label }) => (
          <label key={choice} className="postcard-choice">
            <input
              type="checkbox"
              className="check"
              checked={has(choice)}
              onChange={({ target }) => setWithout(target.checked ? without.filter((each) => each !== choice) : [...without, choice])}
            />
            {label}
          </label>
        ))}
      </div>
      {save.error && <ActionError>{t("studyaid.view.postcard.failed")}</ActionError>}
    </Dialog>
  );
}
