import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MAX_REPORT, REPORT_REASONS } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { useKept } from "../../common/kept";
import { RadioGroup } from "../../common/RadioGroup";
import { TextBox } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import "./paths.css";

type Reason = (typeof REPORT_REASONS)[number];

/** Tells whoever runs studyAid about a path or a person. */
export function ReportDialog({ target, name, onClose }: { target: { path: string } | { handle: string }; name: string; onClose: () => void }) {
  const { t } = useTranslation(["paths", "common"]);
  const id = useId();
  const [reason, setReason] = useState<Reason | "">("");
  const [text, setText] = useKept<string>(`studyaid.report.${"path" in target ? target.path : target.handle}`);
  const send = useMutation({
    mutationFn: (reason: Reason) => api.report({ ...target, reason, text: text ?? "" }),
    meta: { inlineError: true },
    onSuccess: () => {
      setText("");
      toast.success(t("report.sent"));
      onClose();
    },
  });
  return (
    <Dialog
      title={t("report.title", { name })}
      onClose={onClose}
      actions={
        <>
          <Button className="button" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button className="button button-primary" disabled={!reason} pending={send.isPending} onClick={() => reason && send.mutate(reason)}>
            {t("report.send")}
          </Button>
        </>
      }
    >
      <div className="path-form">
        <RadioGroup
          label={t("report.reason")}
          value={reason}
          choices={REPORT_REASONS.map((value) => ({ value, label: t(`report.reasons.${value}`) }))}
          onChange={setReason}
        />
        <div className="path-field">
          <label htmlFor={id}>{t("report.details")}</label>
          <TextBox id={id} grow value={text ?? ""} maxLength={MAX_REPORT} onChange={(event) => setText(event.target.value)} />
        </div>
        {send.error && <ActionError>{send.error.message}</ActionError>}
      </div>
    </Dialog>
  );
}
