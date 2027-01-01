import { useTranslation } from "react-i18next";
import { useUnsavedFiles } from "../exercise/files";
import { isLost } from "./LostWork";

/** The work the server does not have yet. */
export function Unsent() {
  const { t } = useTranslation();
  const count = useUnsavedFiles().filter((file) => file.state !== "waiting" && !isLost(file)).length;
  return count > 0 && <p className="panel home-unsent rise">{t("studyaid.view.unsent", { count })}</p>;
}
