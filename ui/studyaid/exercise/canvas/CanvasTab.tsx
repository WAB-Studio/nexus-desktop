// The canvas, where a design is drawn: a file of the exercise like any other, and a picture of it for the tutor and the
// grader.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_IMAGE_BYTES } from "studyaid-client/api";
import { CANVAS_PIECES } from "studyaid-client/canvas-pieces";
import { TABS } from "studyaid-client/views";
import { Canvas, canvasImage } from "../../../common/canvas/Canvas";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { base64 } from "../../../common/useAttachment";
import { useExercise, type TabProps } from "../contracts";
import { fileQuery, useFile } from "../files";
import "./canvas.css";

const FILE = TABS.canvas.file!;

export default function CanvasTab({ active }: TabProps) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { text, version, error, refetch, edit } = useFile(FILE);
  const tooLarge = usePicture() === text;
  // One that can't be read is not drawn over: that would lose it.
  const broken = useMemo(() => {
    try {
      JSON.parse(text || "{}");
      return null;
    } catch (error) {
      return error as Error;
    }
    // The student's own changes can be read.
  }, [text === undefined, version]);
  const failed = error ?? broken;
  // Its place is measured as it opens, so it waits for the first time it shows.
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);

  if (failed) return <LoadError message={t("canvas.loadFailed", { message: failed.message })} onRetry={refetch} />;
  if (text === undefined || !seen) return <Skeleton shape="cards" count={1} />;
  return (
    <div className="canvas-tab">
      {text !== "" && tooLarge && (
        <p role="alert" className="canvas-large">
          {t("canvas.tooLarge")}
        </p>
      )}
      <Drawing text={text} edit={edit} />
    </div>
  );
}

function Drawing({ text, edit }: { text: string; edit: (text: string) => void }) {
  const { t, i18n } = useTranslation(["exercise", "catalog"]);
  const { detail, closed } = useExercise();
  const { canvasPieces } = detail.screen;
  const pieces = useMemo(
    () =>
      canvasPieces
        ? {
            label: t("canvas.piecesBar"),
            add: (piece: string) => t("canvas.addPiece", { piece }),
            replicas: t("canvas.replicasCount"),
            items: CANVAS_PIECES[canvasPieces].map((id) => ({ id, label: t(`canvas.pieces.${id}`) })),
          }
        : undefined,
    [t, canvasPieces],
  );
  return (
    <Canvas label={t("uiLabels.canvas", { ns: "catalog" })} scene={text} onChange={edit} readOnly={closed} language={i18n.language} pieces={pieces} />
  );
}

/** Gives each turn the drawing's picture, on screen or not. It answers the drawing whose picture was too large to go. */
function usePicture() {
  const { detail, addImage } = useExercise();
  const queries = useQueryClient();
  const { id } = detail.exercise;
  const [tooLarge, setTooLarge] = useState<string | null>(null);
  useEffect(
    () =>
      addImage(async () => {
        try {
          const { content } = await queries.ensureQueryData(fileQuery(id, FILE));
          const picture = content ? await canvasImage(content) : null;
          if (!picture) return undefined;
          const fits = picture.size <= MAX_IMAGE_BYTES;
          setTooLarge(fits ? null : content);
          return fits ? { mediaType: "image/png", base64: await base64(picture) } : undefined;
        } catch {
          // The turn goes without it: the tab says why there is no drawing.
          return undefined;
        }
      }),
    [id, addImage, queries],
  );
  return tooLarge;
}
