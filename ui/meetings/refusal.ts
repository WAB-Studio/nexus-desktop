import { useTranslation } from "react-i18next";
import { errorCode, errorDetail } from "../api/errors";

/** Why Meetings settings › People and labels refused a change, in one line (`DirectoryError`). */
export function useRefusal() {
  const { t } = useTranslation();
  return (error: unknown) =>
    t(`meetingsDirectory.refused.${errorCode(error)}`, {
      name: errorDetail(error) ?? "",
      defaultValue: t("meetingsDirectory.refused.failed"),
    });
}
