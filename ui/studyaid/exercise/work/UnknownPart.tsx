import { useTranslation } from "react-i18next";
import { PartCard, type PartProps } from "./PartCard";

/** Answered in a way a newer Nexus has. Its answer in the file stays as it is. */
export function UnknownPart({ part }: PartProps) {
  const { t } = useTranslation();
  return (
    <PartCard part={part}>
      <p role="note" className="part-unsure">
        {t("studyaid.view.link.update_required.title")}
      </p>
    </PartCard>
  );
}
