import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams } from "react-router";
import { LoadError } from "../../common/LoadError";
import { Waiting } from "../../common/Opening";
import { api, keys } from "../data/client";
import { ApiError } from "../data/server";
import { useOpensHere } from "../home/ExerciseBubble";
import { PLACES } from "./registry";
import { Screen } from "./Screen";

/** While a submission is graded the exercise is also asked for: the news of its end may be lost. */
const GRADING_MS = 3_000;

export default function ExercisePage() {
  const { t } = useTranslation(["exercise", "home"]);
  const opens = useOpensHere();
  const { id = "" } = useParams();
  // Once open it stays, whatever happens to the next answers, or to the mouse.
  const [open, setOpen] = useState<string>();
  const { data, error, refetch } = useQuery({
    queryKey: keys.exercise(id),
    queryFn: () => api.exercise(id),
    refetchInterval: ({ state }) => (state.data?.submission?.state === "grading" ? GRADING_MS : false),
  });
  // A link to one that is no longer there.
  if (error instanceof ApiError && error.status === 404) return <Navigate to="/" replace />;
  if (data && open !== id && opens(data)) setOpen(id);
  if (data && open !== id)
    return (
      <div className="web-state">
        <h1 className="web-title">{t("exerciseList.desk", { ns: "home" })}</h1>
        <Link className="button" to="/">
          {t("page.back")}
        </Link>
      </div>
    );
  if (data)
    return (
      <PLACES.Rest key={id} exercise={data.exercise}>
        <Screen detail={data} />
      </PLACES.Rest>
    );
  if (!error) return <Waiting />;
  return (
    <LoadError message={error.message} onRetry={refetch}>
      <Link className="button button-small" to="/">
        {t("page.back")}
      </Link>
    </LoadError>
  );
}
