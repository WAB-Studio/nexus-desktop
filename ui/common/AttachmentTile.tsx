import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Attachment } from "../api/interpret";
import "./Attachment.css";
import { Icon } from "./Icon";

/** RF-49: an image or PDF going with the next phrase, as a tile; the image grows on a click. Callers put tiles in an
 * `.attachments` row. */
export function AttachmentTile({ attachment, onRemove }: { attachment: Attachment; onRemove: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? "attachment attachment-open" : "attachment"}>
      {attachment.mediaType === "application/pdf" ? (
        <span className="attachment-tile attachment-pdf">{t("common.attachment.pdf")}</span>
      ) : (
        <button type="button" className="attachment-tile" aria-expanded={open} onClick={() => setOpen(!open)}>
          <img
            className="attachment-image"
            src={`data:${attachment.mediaType};base64,${attachment.data}`}
            alt={t("common.attachment.alt")}
          />
        </button>
      )}
      <button type="button" className="attachment-remove" aria-label={t("common.attachment.remove")} onClick={onRemove}>
        <Icon svg={dismissIcon} small />
      </button>
    </div>
  );
}
