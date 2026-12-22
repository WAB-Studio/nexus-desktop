import { Activity, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { reconnect } from "../api/studyaid";
import logo from "../assets/logos/studyaid.svg";
import { ActionButton, Button } from "../common/Button";
import { navigate } from "../window/navigate";
import { useLink } from "./data/live";

/** With these nothing works until the person does something in Nexus. */
const IN_SETTINGS = ["sign_in_required", "update_required"];
const FINAL = [...IN_SETTINGS, "not_allowed", "test_run"];
const KNOWN = [...FINAL, "unreachable", "restarting"];

/** The screens, while the server is there. Without it they go on under a line that says so, hidden only when there is
 * nothing to show yet or nothing can be done in them: what is open in them stays. */
export function LinkGate({ children }: { children: ReactNode }) {
  const { state, code, reached } = useLink();
  const problem = state === "down" && code ? (KNOWN.includes(code) ? code : "failed") : null;
  const blocked = problem !== null && (!reached || FINAL.includes(problem));
  return (
    <>
      {problem && <Problem code={problem} whole={blocked} />}
      <Activity mode={blocked ? "hidden" : "visible"}>{children}</Activity>
    </>
  );
}

function Problem({ code, whole }: { code: string; whole: boolean }) {
  const { t } = useTranslation(["translation", "common"]);
  const title = t(`studyaid.view.link.${code}.title`);
  const button = whole ? "button" : "button button-small";
  // The core tells everyone how it went (`onLink`).
  const action = IN_SETTINGS.includes(code) ? (
    <Button className={button} onClick={() => navigate("settings")}>
      {t("studyaid.view.settings")}
    </Button>
  ) : (
    !FINAL.includes(code) && (
      <ActionButton className={button} action={() => reconnect().catch(() => {})}>
        {t("retry", { ns: "common" })}
      </ActionButton>
    )
  );
  return whole ? (
    <div className="web-state" role="alert">
      <img className="web-logo web-logo-failed" src={logo} alt="" />
      <h1 className="web-title">{title}</h1>
      <p className="web-hint">{t(`studyaid.view.link.${code}.hint`)}</p>
      {action}
    </div>
  ) : (
    <div className="study-banner" role="alert">
      {title}
      {action}
    </div>
  );
}
