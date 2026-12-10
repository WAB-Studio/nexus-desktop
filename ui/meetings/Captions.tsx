import { useTranslation } from "react-i18next";
import { CaptionText } from "./CaptionText";
import { useCaptions } from "./live";

/** RF-30: what Deepgram hears while recording, only to look at. */
export function Captions() {
  const { t } = useTranslation();
  const captions = useCaptions();

  return captions.map((caption) => (
    <section key={caption.id} className="meeting-prompt" aria-live="polite">
      <p className="meeting-prompt-detail">
        {t("meetings.captions.title")} · {t(`meetings.apps.${caption.app}`)}
      </p>
      <div className="meeting-captions">
        <div>
          <CaptionText caption={caption} className="meeting-caption" />
        </div>
      </div>
    </section>
  ));
}
