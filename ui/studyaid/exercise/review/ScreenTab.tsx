// The Screen tab: a screen to critique, where a click on an element, or Enter on it, comments on it. The tutor and the
// grader see it as a picture.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { TABS } from "studyaid-client/views";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { useExercise } from "../contracts";
import { useFile } from "../files";
import { NewComment, SavedComment } from "./Comment";
import { HtmlScreen, pictureOf, type Laid } from "./HtmlScreen";
import { ReviewPage } from "./ReviewPage";
import { useReview } from "./useReview";

/** What the screen calls an element. */
const NAME = "data-id";

export default function ScreenTab() {
  const { t } = useTranslation("exercise");
  const { addImage } = useExercise();
  const review = useReview();
  const { text, error, refetch } = useFile(TABS.screen.file!);
  const [laid, setLaid] = useState<Laid | null>(null);
  useEffect(() => {
    if (!laid) return;
    // It never changes: drawn once, when it is first asked for.
    let picture: ReturnType<typeof pictureOf> | undefined;
    return addImage(() => (picture ??= pictureOf(laid).catch(() => undefined)));
  }, [laid, addImage]);
  return (
    <ReviewPage review={review} empty={t("screen.empty")}>
      {error ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : text === undefined ? (
        <Skeleton shape="cards" />
      ) : (
        <>
          {!review.readOnly && <p className="review-hint">{t("screen.hint")}</p>}
          <HtmlScreen html={text} onLaid={setLaid}>
            {laid && <Elements laid={laid} review={review} />}
          </HtmlScreen>
        </>
      )}
    </ReviewPage>
  );
}

/** The elements over the screen: each has its place, how many comments it has and, once chosen, them under it. */
function Elements({ laid: { document: page, height }, review }: { laid: Laid; review: ReturnType<typeof useReview> }) {
  const { t } = useTranslation("exercise");
  const { comments, drafts, readOnly } = review;
  // Its height tells it was laid out again.
  const places = useMemo(
    () => new Map([...page.querySelectorAll(`[${NAME}]`)].map((element) => [element.getAttribute(NAME)!, element.getBoundingClientRect()])),
    [page, height],
  );
  const [hovered, setHovered] = useState<string | null>(null);
  // One left half written is open again.
  const [chosen, setChosen] = useState(() => [...places.keys()].find((element) => drafts[element]?.body) ?? null);
  const over = useRef<HTMLDivElement>(null);
  const countOf = (name: string) => comments.filter((comment) => "element" in comment && comment.element === name).length;
  // By what is drawn on top, as a click in the screen itself would.
  const at = ({ clientX, clientY }: MouseEvent) => {
    const { left, top } = over.current!.getBoundingClientRect();
    return page.elementFromPoint(clientX - left, clientY - top)?.closest(`[${NAME}]`)?.getAttribute(NAME) ?? null;
  };
  const close = () => {
    [...over.current!.querySelectorAll("button")].find(({ dataset }) => dataset.element === chosen)?.focus();
    setChosen(null);
  };
  const place = chosen !== null && !readOnly && places.get(chosen);
  return (
    <>
      <div
        ref={over}
        role="group"
        aria-label={t("screen.hint")}
        className="screen-elements"
        data-off={readOnly || undefined}
        onPointerMove={(event) => setHovered(at(event))}
        onPointerLeave={() => setHovered(null)}
        onClick={(event) => setChosen(at(event))}
      >
        {[...places].map(([name, { left, top, width, height }]) => {
          const count = countOf(name);
          const written = !!drafts[name]?.body.trim();
          return (
            <button
              key={name}
              type="button"
              data-element={name}
              className="screen-element"
              style={{ left, top, width, height }}
              aria-label={count ? `${name}. ${t("review.yourCommentsCount", { count })}` : name}
              aria-expanded={name === chosen}
              data-hovered={name === hovered || undefined}
              disabled={readOnly}
              // The pointer's clicks are the layer's: these are the keyboard's.
              onClick={(event) => {
                event.stopPropagation();
                setChosen(name === chosen ? null : name);
              }}
            >
              {(count > 0 || written) && <span className="screen-mark chip chip-count" aria-hidden>{count || "…"}</span>}
            </button>
          );
        })}
      </div>
      {place && (
        <div
          key={chosen}
          className="screen-comments pop"
          style={{ "--top": `${place.bottom}px` } as CSSProperties}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            close();
          }}
        >
          {comments.map((comment, index) => "element" in comment && comment.element === chosen && <SavedComment key={index} review={review} comment={comment} />)}
          <NewComment review={review} place={{ element: chosen! }} onDone={close} />
        </div>
      )}
    </>
  );
}
