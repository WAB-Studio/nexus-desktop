import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PersonCard, TrackMastery } from "studyaid-client/community";

/** Whose profile it is, under their avatar. `menu`: beside their name; `children`: what else is said of them, or can be done. */
export const Who = ({ person, menu, children }: { person: PersonCard; menu?: ReactNode; children?: ReactNode }) => (
  <header className="profile-who">
    <div className="profile-name">
      <h1>{person.name}</h1>
      {menu}
    </div>
    <p className="person-handle">@{person.handle}</p>
    {person.line && <p>{person.line}</p>}
    {children}
  </header>
);

/** How many topics they master of each track, in the color `color` gives it. */
export function Mastered({ mastery, color }: { mastery: TrackMastery[]; color: (track: string) => string }) {
  const { t } = useTranslation();
  if (mastery.length === 0) return null;
  return (
    <section className="mastery">
      <h2>{t("studyaid.view.masters")}</h2>
      <ul>
        {mastery.map(({ name, topics }) => (
          <li key={name}>
            <span className="week-dot" style={{ background: color(name) }} aria-hidden />
            <span>{name}</span>
            <span className="mono">{topics}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
