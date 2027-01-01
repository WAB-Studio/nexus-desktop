import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HANDLE, MAX_LINE, MAX_NAME, type TrackMastery } from "studyaid-client/community";
import type { ApiError } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { Switch } from "../../common/Switch";
import { TextField } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import { MasteryList } from "./Pond";
import { useMyChange } from "./useCommunity";

export type ProfileText = Parameters<typeof api.savePublicProfile>[0];

/** What others read of them, and whether they do; `mastered`, what they would say they master. What is written waits until it is saved or cancelled. */
export function ProfileForm({ saved, mastered, isNew, onClose }: { saved: ProfileText; mastered: TrackMastery[]; isNew?: boolean; onClose?: () => void }) {
  const { t } = useTranslation(["community", "common", "translation"]);
  const [draft, setDraft] = useKept<ProfileText | null>("studyaid.publicProfile");
  const [tried, setTried] = useState(false);
  const save = useMyChange(api.savePublicProfile, {
    inline: true,
    onDone: () => {
      setDraft(null);
      onClose?.();
    },
  });
  const form = draft ?? saved;
  const write = (change: Partial<ProfileText>) => {
    save.reset();
    setDraft({ ...form, ...change });
  };
  const named = form.name.trim() !== "";
  const addressed = HANDLE.test(form.handle);
  // The server refuses only these two: another's address, and a name of nothing but web addresses.
  const { status, message } = (save.error as ApiError | null) ?? {};
  const wrong = {
    name: status === 400 ? message : tried && !named && t("form.nameMissing"),
    handle: status === 409 ? message : tried && !addressed && t("form.handleShape"),
  };
  return (
    <form
      className="people-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (named && addressed) save.mutate(form);
      }}
    >
      <Field label={t("form.name")} error={wrong.name}>
        {(props) => <TextField {...props} maxLength={MAX_NAME} value={form.name} onChange={(event) => write({ name: event.target.value })} />}
      </Field>
      <Field label={t("form.handle")} error={wrong.handle} before="@">
        {(props) => (
          <TextField
            {...props}
            maxLength={30}
            autoCapitalize="none"
            value={form.handle}
            onChange={(event) => write({ handle: event.target.value.toLowerCase().replace(/[@\s]/g, "") })}
          />
        )}
      </Field>
      <Field label={t("form.line")}>
        {(props) => <TextField {...props} maxLength={MAX_LINE} value={form.line} onChange={(event) => write({ line: event.target.value })} />}
      </Field>
      <Switch label={t("form.on")} checked={form.on} onChange={(on) => write({ on })} />
      {form.on && (
        <>
          <Choice name="mastery" checked={!!form.mastery} onChange={(mastery) => write({ mastery })}>
            {mastered.length > 0 && <MasteryList mastery={mastered} />}
          </Choice>
          <Choice name="company" checked={!!form.company} onChange={(company) => write({ company })} />
        </>
      )}
      {save.error && !wrong.name && !wrong.handle && <ActionError>{message}</ActionError>}
      <div className="people-form-actions">
        {onClose && (
          <Button
            className="button"
            disabled={save.isPending}
            onClick={() => {
              setDraft(null);
              onClose();
            }}
          >
            {t("cancel", { ns: "common" })}
          </Button>
        )}
        <Button type="submit" className="button button-primary" pending={save.isPending}>
          {isNew ? t("create") : t("save", { ns: "common" })}
        </Button>
      </div>
    </form>
  );
}

/** What else others see, off until they turn it on: with a line that says what. `children`: how it would be. */
function Choice(props: { name: "mastery" | "company"; checked: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  const { t } = useTranslation("translation", { keyPrefix: `studyaid.view.shows.${props.name}` });
  return (
    <div className="people-choice">
      <Switch label={t("label")} checked={props.checked} onChange={props.onChange} />
      <p>{t("line")}</p>
      {props.children}
    </div>
  );
}

interface Box {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

/** A box with its name over it and what is wrong with it under it. */
function Field(props: { label: string; error?: string | false; before?: string; children: (box: Box) => ReactNode }) {
  const { label, error, before, children } = props;
  const id = useId();
  return (
    <div className="people-field">
      <label htmlFor={id}>{label}</label>
      <div className="people-box">
        {before && <span aria-hidden>{before}</span>}
        {children({ id, ...(error && { "aria-invalid": true, "aria-describedby": `${id}-error` }) })}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="people-wrong">
          {error}
        </p>
      )}
    </div>
  );
}
