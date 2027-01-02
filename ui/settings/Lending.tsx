import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Lending as Loans, LendingCode } from "studyaid-client/lending";
import { core } from "../api/studyaid";
import { lendingCode } from "../api/studyaidVoice";
import { ActionButton, Button } from "../common/Button";
import { Copy } from "../common/Copy";
import { useAction } from "../common/useAction";
import i18n from "../i18n";
import { answered, url } from "../studyaid/data/server";

const { request } = core.server;
const LOANS = url`/api/lending`;
/** The other person takes or ends one on their own PC. */
const REFRESH_MS = 5_000;

/** RF-35: this PC lent to say and hear for someone else, and others' lent to this person. Nothing of it shows without
 * studyAid. */
export default function Lending() {
  const { t } = useTranslation();
  const [loans, setLoans] = useState<Loans | null>(null);
  /** `lent`: how many there were when it was made. */
  const [code, setCode] = useState<(LendingCode & { lent: number }) | null>(null);
  const [typed, setTyped] = useState("");

  const load = () => request<Loans>("GET", LOANS, undefined, { quiet: true }).then(setLoans, () => {});
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  const change = useAction((work: Promise<unknown>) => answered(work.then(load)));

  if (!loans) return null;
  const { lent, borrowed } = loans;
  const lend = () => change.run(lendingCode().then((code) => setCode({ ...code, lent: lent.length })));
  const borrow = (event: FormEvent) => {
    event.preventDefault();
    void change.run(request("POST", LOANS, { code: typed }).then(() => setTyped("")));
  };
  const waiting = code && lent.length <= code.lent && Date.parse(code.until) > Date.now();
  const time = (at: string) => new Date(at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  return (
    <fieldset className="settings-field">
      <legend>{t("settings.lending.title")}</legend>
      {[...lent.map((loan) => ({ ...loan, how: "lent" })), ...borrowed.map((loan) => ({ ...loan, how: "borrowed" }))].map(({ id, how, computer, person }) => (
        <div key={id} className="settings-row">
          <span>{t(`settings.lending.${how}`, { computer, person })}</span>
          <ActionButton
            className="button button-small"
            aria-label={t("settings.lending.endOne", { computer, person })}
            action={() => change.run(request("DELETE", url`/api/lending/${id}`))}
          >
            {t("settings.lending.end")}
          </ActionButton>
        </div>
      ))}
      {waiting ? (
        <div className="settings-row">
          <span role="status">
            <strong className="mono">{code.code}</strong> · {t("settings.lending.until", { time: time(code.until) })}
          </span>
          <Copy text={code.code} />
        </div>
      ) : (
        <div className="settings-row">
          <ActionButton className="button button-small" action={lend}>
            {t("settings.lending.lend")}
          </ActionButton>
        </div>
      )}
      <form className="settings-row" onSubmit={borrow}>
        <input className="settings-input mono" aria-label={t("settings.lending.code")} placeholder={t("settings.lending.code")} value={typed} onChange={(event) => setTyped(event.target.value)} />
        <Button type="submit" className="button button-small" disabled={!typed.trim()} pending={change.pending}>
          {t("settings.lending.borrow")}
        </Button>
      </form>
      {change.error instanceof Error && (
        <p role="alert" className="settings-error">
          {change.error.message}
        </p>
      )}
    </fieldset>
  );
}
