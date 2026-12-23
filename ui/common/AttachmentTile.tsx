import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import textIcon from "@fluentui/svg-icons/icons/document_text_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Attachment } from "../api/interpret";
import "./Attachment.css";
import { Icon } from "./Icon";

/** RF-49: an image, a PDF or a long pasted text going with the next phrase, as a tile; the image grows on a click.
 * Callers put tiles in an `.attachments` row. */
export function AttachmentTile({
  attachment,
  onRemove,
}: {
  /** `name`: the file's, shown on a PDF. */
  attachment: (Attachment & { name?: string }) | { text: string };
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? "attachment attachment-open" : "attachment"}>
      {"text" in attachment ? (
        <span className="attachment-tile attachment-text">
          <Icon svg={textIcon} />
          <span>{t("common.attachment.text")}</span>
          <span className="attachment-size">
            {t("common.attachment.words", { count: attachment.text.trim().split(/\s+/).length })}
          </span>
        </span>
      ) : attachment.mediaType === "application/pdf" ? (
        <span className="attachment-tile attachment-pdf">
          <span className="attachment-name" title={attachment.name}>
            {attachment.name ?? t("common.attachment.pdf")}
          </span>
        </span>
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
