import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { dismissInboxNote, listInboxNotes, onInboxChanged, type InboxNote } from "../api/inbox";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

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
          <Dismiss onDismiss={() => dismissInboxNote(note.kind).then(reload)} />
        </li>
      ))}
    </ul>
  );
}

function Dismiss({ onDismiss }: { onDismiss: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const dismissing = useAction(onDismiss);
  return (
    <Button className="button button-small" pending={dismissing.pending} onClick={() => void dismissing.run()}>
      {t("inbox.subscriptions.dismiss")}
    </Button>
  );
}

