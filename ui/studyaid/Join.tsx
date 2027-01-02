import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import logo from "../assets/logos/studyaid.svg";
import { Button } from "../common/Button";
import { TextField } from "../common/TextBox";
import { ActionError } from "./common/ActionError";
import { here, ZonePicker } from "./common/ZonePicker";
import { api } from "./data/client";
import { ApiError } from "./data/server";
import { platform } from "./platform";
import { SignOut } from "./SignOut";

/** No room for one more: the server still has no language to say it in. */
const isFull = (error: Error) => error instanceof ApiError && error.status === 403;

/** What an account that is no student's sees where anyone may become one. */
export function Join() {
  const { t } = useTranslation(["account", "settings"]);
  const queries = useQueryClient();
  const id = useId();
  const [name, setName] = useState("");
  const [zone, setZone] = useState(here);
  const join = useMutation({
    mutationFn: api.join,
    onSuccess: async () => {
      await platform.server.reconnect();
      // What was asked before was refused.
      await queries.invalidateQueries();
    },
    // It may have closed meanwhile: the link says so.
    onError: () => void platform.server.reconnect().catch(() => {}),
    meta: { inlineError: true },
  });
  return (
    <div className="web-state">
      <img className="web-logo" src={logo} alt="" />
      <h1 className="web-title">{t("join.title")}</h1>
      <form
        className="study-join"
        onSubmit={(event) => {
          event.preventDefault();
          join.mutate({ name, zone });
        }}
      >
        <label htmlFor={`${id}-name`}>{t("join.name")}</label>
        <TextField id={`${id}-name`} autoComplete="name" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        <label htmlFor={`${id}-zone`}>{t("zone.label", { ns: "settings" })}</label>
        <ZonePicker id={`${id}-zone`} value={zone} onChange={setZone} />
        {join.error && <ActionError>{isFull(join.error) ? t("join.full") : join.error.message}</ActionError>}
        <Button type="submit" className="button button-primary" disabled={!name.trim()} pending={join.isPending}>
          {t("join.submit")}
        </Button>
      </form>
      <SignOut />
    </div>
  );
}
