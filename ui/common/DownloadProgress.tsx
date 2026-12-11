import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Button, Saving } from "./Button";
import { Icon } from "./Icon";
import "./common.css";

/** A download running: its spinner and progress `label`, and × to cancel it. */
export function DownloadProgress({ label, onCancel }: { label: string; onCancel: () => void }) {
  const { t } = useTranslation();
  const cancel = t("common.cancelDownload");
  return (
    <span className="download-progress">
      <Saving>{label}</Saving>
      <Button className="download-cancel" aria-label={cancel} title={cancel} onClick={onCancel}>
        <Icon svg={dismissIcon} small />
      </Button>
    </span>
  );
}
