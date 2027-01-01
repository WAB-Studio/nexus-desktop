import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";

const COPIED_MS = 2000;

/** Every copy in the app: `copy` writes `text` to the clipboard and `copied` stays true for a moment after. `text` can
 * be read on the click, as the log's journey is, and then it may be an image. */
export function useCopy(text: string | (() => Promise<string | Blob>)) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () =>
    (typeof text === "string" ? Promise.resolve(text) : text())
      .then((shown) =>
        typeof shown === "string" ? navigator.clipboard.writeText(shown) : navigator.clipboard.write([new ClipboardItem({ [shown.type]: shown })]),
      )
      .then(() => setCopied(true), () => {});
  return { copy, copied };
}

/** The app's one Copy button: "Copy", then "Copied" for a moment. `label` names what it copies when a view has more
 * than one. */
export function Copy({ text, label, children }: { text: string | (() => Promise<string | Blob>); label?: string; children?: string }) {
  const { t } = useTranslation();
  const { copy, copied } = useCopy(text);
  return (
    <Button className="button button-small" data-action="copy" aria-label={copied ? t("common.copied") : label} onClick={() => void copy()}>
      {copied ? t("common.copied") : (children ?? t("common.copy"))}
    </Button>
  );
}
