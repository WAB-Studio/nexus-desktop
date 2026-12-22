import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { ImageInput } from "studyaid-client/api";
import { Button } from "../../../common/Button";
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
      {problem && (
        <div role="alert" className="practice-failed rise">
          <p className="lesson-error">{problem}</p>
          {read.data && (
            <Button className="button button-small" onClick={() => onCapture(read.data)}>
              {t("tryAgain", { ns: "common" })}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
