import nitpickIcon from "@fluentui/svg-icons/icons/edit_16_regular.svg?raw";
import blockingIcon from "@fluentui/svg-icons/icons/error_circle_16_regular.svg?raw";
import suggestionIcon from "@fluentui/svg-icons/icons/lightbulb_16_regular.svg?raw";
import questionIcon from "@fluentui/svg-icons/icons/question_circle_16_regular.svg?raw";
import praiseIcon from "@fluentui/svg-icons/icons/thumb_like_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { Severity } from "studyaid-client/api";
import { SEVERITIES } from "studyaid-client/exercise";
import { Icon } from "../../../common/Icon";
import { RadioGroup } from "../../../common/RadioGroup";
import "./review.css";

const LOOK: Record<Severity, [chip: string, icon: string]> = {
  blocking: ["chip-fail", blockingIcon],
  suggestion: ["chip-accent", suggestionIcon],
  question: ["chip-wait", questionIcon],
  nitpick: ["chip-neutral", nitpickIcon],
  praise: ["chip-ok", praiseIcon],
};

export function SeverityChip({ severity }: { severity: Severity }) {
  const { t } = useTranslation("catalog");
  const [chip, icon] = LOOK[severity];
  return (
    <span className={`chip severity ${chip}`}>
      <Icon svg={icon} small />
      {t(`severities.${severity}`)}
    </span>
  );
}

export function SeverityPicker({ value, onChange }: { value: Severity; onChange: (severity: Severity) => void }) {
  const { t } = useTranslation("exercise");
  return (
    <RadioGroup
      inline
      label={t("review.severity")}
      value={value}
      choices={SEVERITIES.map((severity) => ({ value: severity, label: <SeverityChip severity={severity} /> }))}
      onChange={onChange}
    />
  );
}

/** What each one means: only a blocking one stops the change. */
export function SeverityLegend() {
  const { t } = useTranslation("exercise");
  return (
    <dl aria-label={t("review.severity")} className="severity-legend">
      {SEVERITIES.map((severity) => (
        <div key={severity}>
          <dt>
            <SeverityChip severity={severity} />
          </dt>
          <dd>{t(`review.severityMeaning.${severity}`)}</dd>
        </div>
      ))}
    </dl>
  );
}
