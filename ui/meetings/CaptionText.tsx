import { useTranslation } from "react-i18next";
import type { Caption } from "../api/meetings";

/**
 * One recording's live captions (RF-30): its last lines and the one being heard; while none came, whether it is
 * connecting or listening; and if Deepgram won't caption it, why, for as long as the recording lasts.
 */
export function CaptionText({ caption, className = "" }: { caption: Caption | undefined; className?: string }) {
  const { t } = useTranslation();
  if (!caption) return null;
  if (caption.trouble)
    return (
      <p className={`${className} trouble`} role="alert">
        {t(`meetings.captions.trouble.${caption.trouble}`)}
      </p>
    );
  if (caption.lines.length === 0 && !caption.partial)
    return (
      <p className={`${className} partial`}>{t(caption.live ? "meetings.captions.listening" : "meetings.captions.connecting")}</p>
    );
  return (
    <>
      {caption.lines.map((line, index) => (
        <p key={index} className={className}>
          {line}
        </p>
      ))}
      {caption.partial && <p className={`${className} partial`}>{caption.partial}</p>}
    </>
  );
}
