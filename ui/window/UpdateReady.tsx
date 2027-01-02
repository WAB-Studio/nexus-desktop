import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import updateIcon from "@fluentui/svg-icons/icons/arrow_download_20_regular.svg?raw";
import { errorCode } from "../api/errors";
import { installUpdate, onUpdateReady, updateReady } from "../api/settings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

/** RNF-14: an update is here. Nexus installs it by itself once it is in the tray; a click does it now. */
export function UpdateReady({ rail }: { rail: boolean }) {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  const install = useAction(installUpdate);
  useEffect(() => {
    updateReady().then(setVersion, () => {});
    const stop = onUpdateReady(setVersion);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  if (!version) return null;
  const label = t("app.update", { version });
  return (
    <>
      <Button className="sidebar-item" title={label} aria-label={label} pending={install.pending} onClick={() => void install.run()}>
        {!install.pending && <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: updateIcon }} />}
        {!rail && <span className="sidebar-label">{label}</span>}
      </Button>
      {install.error !== null && (
        <p role="alert" className="sidebar-error">
          {t(`settings.errors.${errorCode(install.error)}`)}
        </p>
      )}
    </>
  );
}
