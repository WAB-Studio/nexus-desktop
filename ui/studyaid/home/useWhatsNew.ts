import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { closeWhatsNew, whatsNew } from "../../api/studyaid";

/** After an update, what is new in studyAid in this version, if its texts say anything, until it is closed. */
export function useWhatsNew() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => void whatsNew().then(setVersion, () => {}), []);
  const versions = t("studyaid.view.whatsNew.versions", { returnObjects: true }) as Record<string, string[]>;
  const close = () => {
    setVersion(null);
    closeWhatsNew().catch(() => {});
  };
  return { version, lines: version ? versions[version] : undefined, close };
}
