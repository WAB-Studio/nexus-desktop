import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams } from "react-router";
import { ApiError } from "../../api/studyaid";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { api, keys } from "../data/client";
import { PLACES } from "./registry";
import { Screen } from "./Screen";

/** While a submission is graded the exercise is also asked for: the news of its end may be lost. */
const GRADING_MS = 3_000;

export default function ExercisePage() {
  const { t } = useTranslation("exercise");
  const { id = "" } = useParams();
  const { data, error, refetch } = useQuery({
    queryKey: keys.exercise(id),
    queryFn: () => api.exercise(id),
    refetchInterval: ({ state }) => (state.data?.submission?.state === "grading" ? GRADING_MS : false),
  });
  // A link to one that is no longer there.
  if (error instanceof ApiError && error.status === 404) return <Navigate to="/" replace />;
  // Once open it stays, whatever happens to the next answers.
  if (data)
    return (
      <PLACES.Rest key={id} exercise={data.exercise}>
        <Screen detail={data} />
      </PLACES.Rest>
    );
  if (!error) return <Skeleton shape="lines" />;
  return (
    <LoadError message={error.message} onRetry={refetch}>
      <Link className="button button-small" to="/">
        {t("page.back")}
      </Link>
    </LoadError>
  );
}
