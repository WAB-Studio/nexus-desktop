import { useTranslation } from "react-i18next";
import { ActionButton } from "../common/Button";
import { platform } from "./platform";

/** Where the session is ended from these screens; in Nexus it is ended in its Settings. */
export function SignOut() {
  const { t } = useTranslation("common");
  const { signOut } = platform;
  if (!signOut) return null;
  return (
    <ActionButton className="button button-small" action={() => signOut().catch(() => {})}>
      {t("signOut")}
    </ActionButton>
  );
}
