import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { ImageInput } from "studyaid-client/api";
import { ActionError } from "../../common/ActionError";
import { CapturePicker, captureOf } from "../../common/CapturePicker";

/** A case done in its program and answered with a capture, which a judge reads. */
export function CaptureAnswer(props: {
  replace: boolean;
  judging: boolean;
  busy: boolean;
  failed?: string;
  onCapture: (image: ImageInput) => void;
}) {
  const { judging, onCapture } = props;
  const { t } = useTranslation(["exercise", "common"]);
  const read = useMutation({ mutationFn: captureOf, onSuccess: onCapture, meta: { inlineError: true } });
  const problem = judging ? undefined : (read.error?.message ?? props.failed);
  return (
    <>
      <CapturePicker busy={props.busy || read.isPending} replace={props.replace} onFile={read.mutate}>
        {judging && t("learn.captureJudging")}
      </CapturePicker>
      {problem && <ActionError onRetry={read.data && (() => onCapture(read.data))}>{problem}</ActionError>}
    </>
  );
}
