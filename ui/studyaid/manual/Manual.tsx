import checkIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useRef, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import "../common/book.css";
import { MathText } from "../common/MathText";
import { TaughtLanguage } from "../common/SoundFigure";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { Capybara } from "../capybara/Capybara";
import { api, keys } from "../data/client";
import { useNews } from "../data/live";
import { useCurriculum } from "../curriculum/useCurriculum";
import { Contents } from "./Contents";
import "./manual.css";
import { usePlace } from "./usePlace";

/**
 * A course's manual, as a page or in a card beside an exercise: its index, and what is written of it, a check beside each
 * block a lesson showed. It fills its box and scrolls by itself.
 */
export default function Manual(props: {
  track: string;
  level: number;
  /** The section (`<topic>`) or the block in it (`<topic>/<block>`) to open at. */
  at?: string;
  /** What followed the link (an object or a key of its own each time): the same link followed again goes there again,
   * and the same opening shown again stays where it was left. */
  opening?: unknown;
  /** Follows a link inside it; without it, it only moves. */
  onGo?: (id: string) => void;
}) {
  const { track, level, at } = props;
  const { t } = useTranslation(["home", "translation"]);
  const { data, error, refetch } = useQuery({ queryKey: keys.manual(track, level), queryFn: () => api.manual(track, level) });
  // The newest news of this manual: written or failed, it is not being written.
  const writing = useNews().items.find((news) => news.type.startsWith("manual_") && news.track === track && news.level === level)?.type === "manual_writing";
  const taught = useCurriculum().data?.tracks.find(({ id }) => id === track)?.targetLanguage ?? null;
  const box = useRef<HTMLDivElement>(null);
  const move = usePlace(box, data, at, props.opening ?? `${track}/${level}#${at}`);

  if (data === undefined)
    return <div className="manual">{error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="lines" count={6} />}</div>;
  if (!data)
    return (
      <div className={writing ? "web-state" : "manual view-message"}>
        {writing && <Capybara scene="writes" phase="write" />}
        <p>{writing ? t("studyaid.view.manualWriting", { ns: "translation" }) : t("manual.none")}</p>
      </div>
    );

  const shown = new Set(data.shown);
  const follow = (event: MouseEvent) => {
    const href = (event.target as Element).closest("a[href^='#']")?.getAttribute("href");
    if (!href || event.button === 2) return;
    event.preventDefault();
    const id = decodeURIComponent(href.slice(1));
    (props.onGo ?? move)(id);
    // The keyboard goes on from there.
    const place = box.current!.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    (place?.querySelector<HTMLElement>("h2, h3, h4") ?? place)?.focus({ preventScroll: true });
  };
  return (
    <div ref={box} className="manual" onClick={follow} onAuxClick={follow}>
      <div className="manual-columns">
        <Disclosure className="manual-folded" summary={t("manual.contents")}>
          <Contents chapters={data.chapters} />
        </Disclosure>
        <aside className="manual-beside">
          <Contents chapters={data.chapters} />
        </aside>
        <TaughtLanguage value={taught}>
          <article className="book">
            <h1>{data.title}</h1>
            {data.preface && <StudyMarkdown math className="book-preface" text={data.preface} />}
            {data.chapters.map(({ id, name, sections }, index) => {
              const written = sections.filter(({ blocks }) => blocks);
              return (
                written.length > 0 && (
                  <section key={id} id={id}>
                    <p className="book-chapter">{t("manual.chapter", { n: index + 1 })}</p>
                    <h2 tabIndex={-1}>{name}</h2>
                    {written.map((section) => (
                      <section key={section.id} id={section.id}>
                        <h3 tabIndex={-1}>{section.name}</h3>
                        {section.blocks!.map((block) => {
                          const id = `${section.id}/${block.id}`;
                          return (
                            <section key={id} id={id}>
                              <h4 tabIndex={-1}>
                                <MathText text={block.heading} />
                                {shown.has(id) && (
                                  <span role="img" className="manual-shown" aria-label={t("manual.shown")} title={t("manual.shown")}>
                                    <Icon svg={checkIcon} small />
                                  </span>
                                )}
                              </h4>
                              <StudyMarkdown math text={block.body} />
                            </section>
                          );
                        })}
                      </section>
                    ))}
                  </section>
                )
              );
            })}
          </article>
        </TaughtLanguage>
      </div>
    </div>
  );
}
