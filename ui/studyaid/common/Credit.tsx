import { useTranslation } from "react-i18next";
import type { RecordingCredit } from "studyaid-client/bank";
import { openLink } from "../../api/links";
import { Button } from "../../common/Button";
import "./Credit.css";

/** Whom to thank for a recording, in small print by what it says. Nothing without one. */
export function Credit({ credit }: { credit: RecordingCredit | null | undefined }) {
  const { t } = useTranslation("exercise");
  if (!credit) return null;
  const { speaker, licence, url } = credit;
  return (
    <small className="credit">
      {t("credit.by", { speaker })} · {licence ?? t("credit.noLicence")} ·{" "}
      <Button className="link" title={url} onClick={() => void openLink(url).catch(() => {})}>
        {t("credit.source")}
      </Button>
    </small>
  );
}
