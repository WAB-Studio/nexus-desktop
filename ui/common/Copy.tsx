import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";

const COPIED_MS = 2000;

/** Every copy in the app: `copy` writes `text` to the clipboard and `copied` stays true for a moment after. */
export function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
  return { copy, copied };
}

/** The app's one Copy button: "Copy", then "Copied" for a moment. `label` names what it copies when a view has more
 * than one. */
export function Copy({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation();
  const { copy, copied } = useCopy(text);
  return (
    <Button className="button button-small" aria-label={copied ? t("common.copied") : label} onClick={() => void copy()}>
      {t(copied ? "common.copied" : "common.copy")}
    </Button>
  );
}
