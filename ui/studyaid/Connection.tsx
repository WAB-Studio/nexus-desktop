// The student's computer, for who looks from another device: its sign in the header, and while it cannot work, why and what
// to do about it. In Nexus, which is a computer itself, none of it shows.
import computerIcon from "@fluentui/svg-icons/icons/desktop_16_regular.svg?raw";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import logo from "../assets/logos/studyaid.svg";
import { Icon } from "../common/Icon";
import { useConnection, type Off } from "./data/connection";
import { useLimitText } from "./home/UsageLimit";
import { momentOf } from "./lib/time";
import { SignOut } from "./SignOut";

export function ComputerSign() {
  const { t } = useTranslation("common");
  const { computer, connected } = useConnection();
  if (!computer) return null;
  const label = t(connected ? "connection.on" : "connection.off", { name: computer });
  return (
    <span role="img" className="study-computer" data-on={connected || undefined} aria-label={label} title={label}>
      <Icon svg={computerIcon} small />
      <span>{computer}</span>
    </span>
  );
}

/** The screens, under why they are only to read. With no computer ever there is nothing in them yet: it takes the whole place. */
export function ConnectionGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation("common");
  const say = useReason();
  const { off } = useConnection();
  if (off?.why === "none")
    return (
      <div className="web-state" role="alert">
        <img className="web-logo" src={logo} alt="" />
        <h1 className="web-title">{t("connection.none.title")}</h1>
        <p className="web-hint">{t("connection.none.hint")}</p>
        <SignOut />
      </div>
    );
  return (
    <>
      {off && (
        <p className="study-banner" role="status">
          {say(off)}
        </p>
      )}
      {children}
    </>
  );
}

function useReason() {
  const { t } = useTranslation("common");
  const limit = useLimitText();
  return (off: Exclude<Off, { why: "none" }>) => {
    if (off.why === "limit") return limit(off.until);
    if (off.why === "claude") return t(`connection.claude.${off.claude}`, { name: off.name });
    return t("connection.away", { name: off.name, when: momentOf(off.since) });
  };
}
