import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { Attachment } from "../api/interpret";

/** RF-45: the receipt going with the next phrase: a thumbnail, or a chip for a PDF, and its remove button. */
export function AttachmentThumb({ attachment, onRemove }: { attachment: Attachment; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="bar-attachment">
      {attachment.mediaType === "application/pdf" ? (
        <span className="bar-attachment-pdf">{t("bar.image.pdf")}</span>
      ) : (
        <img
          className="bar-attachment-image"
          src={`data:${attachment.mediaType};base64,${attachment.data}`}
          alt={t("bar.image.alt")}
        />
      )}
      <button type="button" className="bar-attachment-remove" aria-label={t("bar.image.remove")} onClick={onRemove}>
        <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
      </button>
    </div>
  );
}
