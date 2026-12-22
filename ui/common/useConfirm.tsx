import { useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

interface Question {
  title: string;
  description: string;
  /** The confirming button: what it does ("Retire the book"), not "Yes". */
  confirm: string;
  onConfirm: () => void;
}

/** A question before something is done: `ask` opens it, and `dialog` goes once anywhere in what the component draws.
 * Cancel has the focus, so Enter alone does nothing. For a plain yes or no next to its button, `Discard`. */
export function useConfirm() {
  const { t } = useTranslation();
  const [asked, ask] = useState<Question | null>(null);
  const close = () => ask(null);
  const dialog = asked && (
    <Dialog
      title={asked.title}
      description={asked.description}
      onClose={close}
      actions={
        <>
          <Button className="button" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            className="button button-primary"
            onClick={() => {
              // The focus is back where it was before the action may turn that off.
              flushSync(close);
              asked.onConfirm();
            }}
          >
            {asked.confirm}
          </Button>
        </>
      }
    />
  );
  return { ask, dialog };
}
