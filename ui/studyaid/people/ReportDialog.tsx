import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { MAX_REPORT, REPORT_REASONS } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { RadioGroup } from "../../common/RadioGroup";
import { TextBox } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";

/** Tells whoever runs studyAid about a profile or a path; `name`, what it is called. */
export function ReportDialog({ name, about, onClose }: { name: string; about: { handle: string } | { path: string }; onClose: () => void }) {
  const { t } = useTranslation(["community", "common"]);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number] | "">("");
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: api.report,
    onSuccess: () => {
      toast.success(t("report.sent"));
      onClose();
    },
    meta: { inlineError: true },
  });
  return (
    <Dialog
      title={t("report.title", { name })}
      onClose={onClose}
      actions={
        <>
          <Button className="button" onClick={onClose}>
            {t("cancel", { ns: "common" })}
          </Button>
          <Button
            className="button button-primary"
            disabled={!reason}
            pending={send.isPending}
            onClick={() => reason && send.mutate({ ...about, reason, text })}
          >
            {t("report.send")}
          </Button>
        </>
      }
    >
      <div className="people-form">
        <RadioGroup
          label={t("report.reason")}
          value={reason}
          choices={REPORT_REASONS.map((value) => ({ value, label: t(`report.reasons.${value}`) }))}
          onChange={setReason}
        />
        <TextBox
          grow
          maxLength={MAX_REPORT}
          aria-label={t("report.text")}
          placeholder={t("report.text")}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {send.error && <ActionError>{send.error.message}</ActionError>}
      </div>
    </Dialog>
  );
}
