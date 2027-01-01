import { Activity, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { reconnect } from "../api/studyaid";
import logo from "../assets/logos/studyaid.svg";
import { ActionButton, Button } from "../common/Button";
import { navigate } from "../window/navigate";
import { Capybara } from "./capybara/Capybara";
import { useLink } from "./data/live";
import { Join } from "./Join";

/** With these nothing works until the person does something in Nexus. */
const IN_SETTINGS = ["sign_in_required", "update_required"];
const BLOCKING = [...IN_SETTINGS, "not_allowed", "not_joined", "test_run"];
const KNOWN = [...BLOCKING, "unreachable", "restarting"];

/** The screens, while the server is there. Without it they go on under a line that says so, hidden only when there is
 * nothing to show yet or nothing can be done in them: what is open in them stays. */
export function LinkGate({ children }: { children: ReactNode }) {
  const { state, code, reached } = useLink();
  const problem = state === "down" && code ? (KNOWN.includes(code) ? code : "failed") : null;
  const blocked = problem !== null && (!reached || BLOCKING.includes(problem));
  return (
    <>
      {problem === "not_joined" ? <Join /> : problem && <Problem code={problem} whole={blocked} />}
      <Activity mode={blocked ? "hidden" : "visible"}>{children}</Activity>
    </>
  );
}

function Problem({ code, whole }: { code: string; whole: boolean }) {
  const { t } = useTranslation(["translation", "common"]);
  const title = t(`studyaid.view.link.${code}.title`);
  const button = whole ? "button" : "button button-small";
  const actions = (
    <div className="row-actions">
      {IN_SETTINGS.includes(code) && (
        <Button className={button} onClick={() => navigate("settings")}>
          {t("studyaid.view.settings")}
        </Button>
      )}
      {/* The core tells everyone how it went (`onLink`). A test run without its server never gets one. */}
      {code !== "test_run" && (
        <ActionButton className={button} action={() => reconnect().catch(() => {})}>
          {t("retry", { ns: "common" })}
        </ActionButton>
      )}
    </div>
  );
  return whole ? (
    <div className="web-state" role="alert">
      {/* The title says it all. */}
      {code === "unreachable" ? (
        <Capybara scene="dive" phase="under" label="" />
      ) : code === "restarting" ? (
        <Capybara scene="drain" phase="wait" label="" />
      ) : (
        <img className="web-logo web-logo-failed" src={logo} alt="" />
      )}
      <h1 className="web-title">{title}</h1>
      <p className="web-hint">{t(`studyaid.view.link.${code}.hint`)}</p>
      {actions}
    </div>
  ) : (
    <div className="study-banner" role="alert">
      {title}
      {actions}
    </div>
  );
}
