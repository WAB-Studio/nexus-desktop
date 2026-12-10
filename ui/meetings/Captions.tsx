import { useTranslation } from "react-i18next";
import { CaptionText } from "./CaptionText";
import { useCaptions, useMeetingName, useNow } from "./live";

/** RF-30: what Deepgram hears while recording, only to look at. */
export function Captions() {
  const { t } = useTranslation();
  const captions = useCaptions();
  const now = useNow();
  const name = useMeetingName();

  return captions.map((caption) => (
    <section key={caption.id} className="meeting-prompt" aria-live="polite">
      <p className="meeting-prompt-detail">
        {[t("meetings.captions.title"), name(now.find((m) => m.id === caption.id) ?? caption)]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="meeting-captions">
        <div>
          <CaptionText caption={caption} className="meeting-caption" />
        </div>
      </div>
    </section>
  ));
}
