import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { closeWhatsNew, whatsNew } from "../../api/studyaid";

const after = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }) > 0;

/** After an update, the newest of what is new in studyAid since it was last closed, also if a version after it says
 * nothing, until it is closed. */
export function useWhatsNew() {
  const { t } = useTranslation();
  const [since, setSince] = useState<Awaited<ReturnType<typeof whatsNew>>>();
  useEffect(() => void whatsNew().then(setSince, () => {}), []);
  const versions = t("studyaid.view.whatsNew.versions", { returnObjects: true }) as Record<string, string[]>;
  // Newest first.
  const version = since && Object.keys(versions).find((each) => !after(each, since.now) && (!since.closed || after(each, since.closed)));
  const close = () => {
    setSince(undefined);
    closeWhatsNew().catch(() => {});
  };
  return { version, lines: version ? versions[version] : undefined, close };
}
