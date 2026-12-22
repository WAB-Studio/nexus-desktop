import { useTranslation } from "react-i18next";
import { RadioGroup } from "../common/RadioGroup";
import { TEXT_SIZES, useTextSize } from "./textSize";

/** For the settings screen; its title is the caller's, as every group's. */
export function TextSizeSetting() {
  const { t, i18n } = useTranslation();
  const [size, setSize] = useTextSize();
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent" });
  return (
    <RadioGroup
      inline
      label={t("studyaid.view.textSize")}
      value={size}
      choices={TEXT_SIZES.map((value) => ({ value, label: percent.format(Number(value) / 100) }))}
      onChange={setSize}
    />
  );
}
