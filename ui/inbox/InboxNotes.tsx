import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { dismissInboxNote, listInboxNotes, onInboxChanged, type InboxNote } from "../api/inbox";

// RF-46: Nexus' own Inbox items (a subscription renewing or getting dearer), above HomeFund's deliveries.
export function InboxNotes() {
  const { t } = useTranslation();
  const [notes, setNotes] = useState<InboxNote[]>([]);
  // An unread list only hides the notices; the deliveries below say what failed.
  const reload = () => listInboxNotes().then(setNotes, () => {});

  useEffect(() => {
    reload();
    const stop = onInboxChanged(reload);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  if (notes.length === 0) return null;
  return (
    <ul className="panel inbox-notes" aria-label={t("inbox.subscriptions.notes")}>
      {notes.map((note) => (
        <li key={note.kind} className="inbox-note">
          <span className="item-text">
            <span className="item-title">{note.title}</span>
            <span className="item-meta">{note.body}</span>
          </span>
          <button type="button" className="button button-small" onClick={() => dismissInboxNote(note.kind).then(reload)}>
            {t("inbox.subscriptions.dismiss")}
          </button>
        </li>
      ))}
    </ul>
  );
}
