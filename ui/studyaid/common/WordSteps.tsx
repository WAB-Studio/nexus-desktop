import type { DictationStep } from "studyaid-client/api";
import "./common.css";

interface Props {
  steps: DictationStep[];
  /** BCP-47: the sentence's language. */
  language?: string;
  /** The comparison's accessible name. */
  label: string;
  /** Titles of a word of the sentence and of one the student gave. */
  sentenceWord: string;
  givenWord: string;
}

/** A sentence's words against what the student gave for it (a dictation written down, a sentence said after the voice):
 * the words alike in plain text, one given otherwise struck out with the sentence's word after it. */
export function WordSteps({ steps, language, label, sentenceWord, givenWord }: Props) {
  return (
    <p lang={language} role="group" aria-label={label} className="word-steps rise">
      {steps.map((step, i) => {
        const heard = "heard" in step && <ins title={sentenceWord}>{step.heard}</ins>;
        const written = "written" in step && <del title={givenWord}>{step.written}</del>;
        return (
          <span key={i}>
            {step.op === "same" && (step.written ?? step.heard)}
            {step.op === "changed" && (
              <>
                {written} {heard}
              </>
            )}
            {step.op === "missing" && heard}
            {step.op === "extra" && written}{" "}
          </span>
        );
      })}
    </p>
  );
}
