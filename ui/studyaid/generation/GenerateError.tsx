import { generateFailed } from "../lib/generation";
import "./generation.css";

/** Why no exercise was asked for, beside what was pressed; quiet when there is one already. */
export const GenerateError = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="generate-error rise" data-failed={generateFailed(error) || undefined}>
      {error.message}
    </p>
  );
