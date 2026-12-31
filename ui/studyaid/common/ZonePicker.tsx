import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Picker } from "../../common/Picker";

/** Where this PC is. */
export const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every zone, each with its hour; `zone`, the student's now, and this PC's go first. */
export function ZonePicker({ zone, ...rest }: { zone?: string } & Omit<ComponentProps<typeof Picker>, "label" | "choices">) {
  const { t, i18n } = useTranslation("settings");
  const offset = (timeZone: string) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone, timeZoneName: "shortOffset" }).formatToParts().find(({ type }) => type === "timeZoneName")!.value;
  // One the server took under another name is among them.
  const zones = [...new Set([...(zone ? [zone] : []), here(), ...Intl.supportedValuesOf("timeZone")])];
  return (
    <Picker
      {...rest}
      label={t("zone.label")}
      choices={zones.map((value) => ({ value, label: `${value.replaceAll("_", " ")} · ${offset(value)}` }))}
    />
  );
}
