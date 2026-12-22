import { useTranslation } from "react-i18next";
import { RadioGroup } from "../../common/RadioGroup";
import { setSoundLevel, SOUND_LEVELS, useSoundLevel } from "../lib/sounds";

/** How loud the news are, for the settings screen; its title is the caller's. Choosing one plays it. */
export function SoundSetting() {
  const { t } = useTranslation("settings");
  return (
    <RadioGroup
      inline
      label={t("sounds.label")}
      value={useSoundLevel()}
      choices={SOUND_LEVELS.map((value) => ({ value, label: t(`sounds.${value}`) }))}
      onChange={setSoundLevel}
    />
  );
}
