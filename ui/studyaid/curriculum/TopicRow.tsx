import placedIcon from "@fluentui/svg-icons/icons/circle_hint_16_regular.svg?raw";
import doneIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import lockIcon from "@fluentui/svg-icons/icons/lock_closed_16_regular.svg?raw";
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { sizeOf, type Topic, type TopicExercise, type TopicResult } from "studyaid-client/api";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { nextStep } from "../lib/syllabus";
import { useKnown } from "../people/useCommunity";
import { exerciseDate, type Progress } from "./topicText";

interface TopicRowProps {
  number: number | null;
  topic: Topic;
  progress: Progress | undefined;
  /** The course's topics, by id. */
  names: Map<string, string>;
}

/** A topic on a line: what it lacks before it, its phase in words, its size and depth, and whether it is done by practice or
 * only placed by the diagnostic. Opened: the rest of it, the exercises on it and what is left to master it. */
export function TopicRow({ number, topic, progress, names }: TopicRowProps) {
  const { t } = useTranslation("settings");
  const stats = progress?.[topic.id];
  const phase = stats?.phase ?? "not_started";
  const missing = topic.requires.filter((id) => !progress?.[id]?.done).map((id) => names.get(id) ?? id);
  const phaseName = t(`curriculum.topic.phase.${phase}`);
  // In practice its progress stays at 0 % below its own depth: the exercises and the depth reached say there is some.
  const phaseLine =
    stats && phase === "in_practice"
      ? t("curriculum.topic.inPracticeLine", { count: stats.worked.length, reached: stats.reached, depth: topic.depth })
      : phaseName;
  const size = `${sizeOf(topic)} · ${topic.depth}`;
  const [toNext, next] = nextStep(t, topic, stats) ?? ["", null];
  const needs = t("curriculum.topic.needs", { topics: missing.join(", ") });
  return (
    <li className="topic" data-retired={topic.retired || undefined}>
      <Disclosure
        summaryClassName="topic-line"
        summary={
          <>
            <span className="topic-number">{number ?? "–"}</span>
            <span className="topic-name" title={topic.description}>
              {topic.name}
            </span>
            {topic.retired ? (
              <span className="chip chip-wait">{t("curriculum.topic.retired")}</span>
            ) : (
              <>
                {missing.length > 0 && <Mark icon={lockIcon} label={needs} />}
                <span className="topic-phase" data-phase={phase}>
                  <span className="topic-phase-short" aria-hidden>
                    {phaseName}
                  </span>
                  <span className="topic-phase-line">{phaseLine}</span>
                </span>
              </>
            )}
            <span className="chip chip-neutral topic-size" title={t("proposal.sizeDepth", { size: sizeOf(topic), depth: topic.depth })}>
              {size}
            </span>
            <span className="topic-done">
              {stats?.placed ? (
                <Mark icon={placedIcon} label={t("curriculum.topic.placedLabel", { name: topic.name })} title={t("curriculum.topic.placed")} />
              ) : (
                stats?.done && <Mark icon={doneIcon} label={t("curriculum.topic.doneLabel", { name: topic.name })} done />
              )}
            </span>
          </>
        }
      >
        <div className="topic-more">
          {topic.description && <p>{topic.description}</p>}
          <Facts
            facts={[
              [
                t("curriculum.topic.keyPoints"),
                <ol>
                  {topic.key_points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ol>,
              ],
              [
                t("curriculum.topic.requires"),
                topic.requires.length > 0 && <Prerequisites ids={topic.requires} progress={progress} names={names} />,
              ],
              [t("curriculum.topic.related"), topic.related.join(", ")],
              [t("curriculum.source"), topic.source_ref],
              [t("curriculum.topic.status"), phase === "placed" ? t("curriculum.topic.placed") : phaseLine],
              [t("curriculum.topic.worked"), !!stats?.worked.length && <TopicExercises worked={stats.worked} />],
              [toNext, next],
              [t("curriculum.topic.id"), <code>{topic.id}</code>],
            ]}
          />
        </div>
      </Disclosure>
      {!topic.retired && <KnownBy topic={topic.id} />}
    </li>
  );
}

/** Who in the community masters a topic the student does not yet. */
function KnownBy({ topic }: { topic: string }) {
  const { t, i18n } = useTranslation();
  const people = useKnown(topic);
  if (!people) return null;
  return (
    <p className="topic-known">
      {new Intl.ListFormat(i18n.language).formatToParts(people.map(({ name }) => name)).map(({ type, value }, i) =>
        // A name and what joins it to the next, in turn.
        type === "element" ? (
          <Link key={i} to={`/people/${people[i / 2].handle}`}>
            {value}
          </Link>
        ) : (
          value
        ),
      )}{" "}
      {t("studyaid.view.knows", { count: people.length })}
    </p>
  );
}

/** Names and values; one without a value is left out. */
export const Facts = ({ facts }: { facts: [string, ReactNode][] }) => (
  <dl className="facts">
    {facts.map(
      ([name, value]) =>
        value && (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </Fragment>
        ),
    )}
  </dl>
);

const Mark = ({ icon, label, title = label, done }: { icon: string; label: string; title?: string; done?: boolean }) => (
  <span role="img" className="topic-mark" data-done={done} aria-label={label} title={title}>
    <Icon svg={icon} small />
  </span>
);

/** A topic's prerequisites, each with the mark of its own row. */
function Prerequisites({ ids, progress, names }: { ids: string[]; progress: Progress | undefined; names: Map<string, string> }) {
  const { t } = useTranslation("settings");
  return ids.map((id, index) => {
    const name = names.get(id) ?? id;
    return (
      <Fragment key={id}>
        {index > 0 && ", "}
        {name}
        {progress?.[id]?.placed ? (
          <Mark icon={placedIcon} label={t("curriculum.topic.placedLabel", { name })} title={t("curriculum.topic.placed")} />
        ) : (
          progress?.[id]?.done && <Mark icon={doneIcon} label={t("curriculum.topic.doneLabel", { name })} done />
        )}
      </Fragment>
    );
  });
}

/** The exercises that worked on a topic, newest first, each with its date, the depth of its parts on it and their result. */
function TopicExercises({ worked }: { worked: TopicExercise[] }) {
  const { t } = useTranslation("settings");
  const said: Record<TopicResult, string> = {
    met: t("partStatuses.met", { ns: "catalog" }),
    partly: t("partStatuses.partly", { ns: "catalog" }),
    not_met: t("partStatuses.not_met", { ns: "catalog" }),
    open: t("curriculum.topic.result.open"),
    unsubmitted: t("curriculum.topic.result.unsubmitted"),
    closed: t("curriculum.topic.result.closed"),
  };
  return (
    <ul>
      {worked.map((exercise) => (
        <li key={exercise.id} className="topic-exercise">
          <span>{exercise.title}</span>{" "}
          {[
            exerciseDate(exercise),
            exercise.depth !== null && t("curriculum.topic.atDepth", { depth: exercise.depth }),
            exercise.role === "support" && t("curriculum.topic.support"),
          ]
            .filter(Boolean)
            .join(" · ")}
          {" · "}
          <span data-result={exercise.result}>{said[exercise.result]}</span>
        </li>
      ))}
    </ul>
  );
}
