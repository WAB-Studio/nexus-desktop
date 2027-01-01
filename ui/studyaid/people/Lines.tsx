import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Line, News } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { nearDay } from "../lib/time";
import { Avatar } from "./Art";

/** What shows before «See all». */
const FIRST = 8;

/** A text with its `<name>…</name>` drawn, each by its own. */
const drawn = (text: string, how: Record<string, (inside: string) => ReactNode>) =>
  text.split(/(<\w+>.*?<\/\w+>)/).map((piece, i) => {
    const [, tag, inside] = /^<(\w+)>(.*)<\//.exec(piece) ?? [];
    return <span key={i}>{tag ? how[tag](inside) : piece}</span>;
  });

/** What was mastered and finished, a line each, the newest first. `people`: whose they are, when they are of several. */
export function Lines({ lines, people }: { lines: (Line & { handle?: string })[]; people?: News["people"] }) {
  const { t, i18n } = useTranslation("translation", { keyPrefix: "studyaid.view.community" });
  const [all, setAll] = useState(false);
  return (
    <div className="lines">
      <ul className="panel rise-list">
        {lines.slice(0, all ? undefined : FIRST).map(({ ids, kind, names, track, path, day, handle }) => {
          const person = people?.find((each) => each.handle === handle);
          const what = new Intl.ListFormat(i18n.language).format(names);
          const several = kind === "topics" && names.length > 1;
          return (
            <li key={`${handle} ${ids[0]}`}>
              {person && <Avatar name={person.name} avatar={person.avatar} />}
              <div className="line-text">
                <p>
                  {drawn(t(`${person ? "who" : "done"}.${kind}`, { name: person?.name, what, count: names.length }), {
                    who: (name) => <Link to={`/people/${handle}`}>{name}</Link>,
                    what: (text) => <strong>{text}</strong>,
                  })}
                </p>
                {several && <p className="line-names">{what}</p>}
              </div>
              {path ? (
                <Link to={`/paths/${path}`} className="chip chip-neutral">
                  {track}
                </Link>
              ) : (
                <span className="chip chip-neutral">{track}</span>
              )}
              <time dateTime={day}>{nearDay(day)}</time>
            </li>
          );
        })}
      </ul>
      {!all && lines.length > FIRST && (
        <Button className="button button-small button-ghost" onClick={() => setAll(true)}>
          {t("all")}
        </Button>
      )}
    </div>
  );
}
