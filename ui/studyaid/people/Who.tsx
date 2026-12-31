import type { ReactNode } from "react";
import type { PersonCard } from "studyaid-client/community";

/** Whose profile it is, beside their avatar. `note`: beside their handle; `children`: what can be done, at the end. */
export const Who = ({ person, note, children }: { person: PersonCard; note?: ReactNode; children?: ReactNode }) => (
  <header className="profile-who">
    <div className="profile-name">
      <h1>{person.name}</h1>
      <p>
        <span className="person-handle">@{person.handle}</span>
        {note}
      </p>
    </div>
    {children && <div className="view-actions">{children}</div>}
    {person.line && <p className="profile-line">{person.line}</p>}
  </header>
);
