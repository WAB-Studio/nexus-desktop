import { ApiError } from "../../api/studyaid";
import { ActionError } from "../common/ActionError";

/** Why no exercise was asked for, beside what was pressed; quiet when there is one already. */
export const GenerateError = ({ error }: { error: Error | null }) =>
  error &&
  (error instanceof ApiError && error.status === 409 ? (
    <p role="status" className="view-message rise">
      {error.message}
    </p>
  ) : (
    <ActionError>{error.message}</ActionError>
  ));
