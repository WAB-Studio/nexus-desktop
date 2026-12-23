import { useTranslation } from "react-i18next";
import { syllabusPart } from "studyaid-client/programs";
import { Picker } from "../../common/Picker";
import { useCurriculum } from "./useCurriculum";

/** The active tracks that are not archived; with `allowAny`, "any" (every track in focus) first. */
export function TrackSelect({ value, onChange, allowAny }: { value: string; onChange: (track: string) => void; allowAny?: boolean }) {
  const { t } = useTranslation("home");
  const { data } = useCurriculum();
  const tracks = (data ? syllabusPart(data).tracks : []).filter((track) => track.active);
  return (
    <Picker
      label={t("trackSelect.label")}
      placeholder={t("trackSelect.placeholder")}
      value={value}
      choices={[
        ...(allowAny ? [{ value: "any", label: t("trackSelect.any") }] : []),
        ...tracks.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      onChange={onChange}
    />
  );
}
