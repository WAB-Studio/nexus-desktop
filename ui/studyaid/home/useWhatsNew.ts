import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { closeWhatsNew, whatsNew } from "../../api/studyaid";
import { keep, kept } from "../../common/kept";

const OPENED = "studyaid.whatsNew.opened";

/** After an update, what is new in studyAid in this version, if its texts say anything, until it is closed. `fresh`: it had
 * not shown before. */
export function useWhatsNew() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  useEffect(
    () =>
      void whatsNew().then(
        (version) => {
          setVersion(version);
          if (!version || kept(OPENED) === version) return;
          setFresh(true);
          keep(OPENED, version);
        },
        () => {},
      ),
    [],
  );
  const versions = t("studyaid.view.whatsNew.versions", { returnObjects: true }) as Record<string, string[]>;
  const close = () => {
    setVersion(null);
    closeWhatsNew().catch(() => {});
  };
  return { lines: version ? versions[version] : undefined, fresh, close };
}
