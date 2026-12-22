import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { MAX_ACTIVE_HABITS } from "studyaid-client/habits";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { api } from "../data/client";
import { draftOf, type HabitDraft } from "./habitDraft";
import { HabitCard } from "./HabitCard";
import { HabitForm } from "./HabitForm";
import "./habits.css";
import { useHabits, useHabitWrite } from "./useHabits";

export default function HabitsPage() {
  const { t } = useTranslation(["home", "catalog"]);
  const { data, error, refetch } = useHabits();
  const write = useHabitWrite();
  const [draft, setDraft] = useKept<HabitDraft | null>("studyaid.habit.new");
  const title = useRef<HTMLHeadingElement>(null);
  const habits = data?.habits ?? [];
  const full = habits.length >= MAX_ACTIVE_HABITS;
  // What was pressed goes: the focus starts over from the title.
  const toTitle = () => title.current?.focus();
  const close = () => {
    setDraft(null);
    toTitle();
  };
  return (
    <div className="view habits">
      <div className="view-header">
        <h1 ref={title} tabIndex={-1}>
          {t("habits.title")}
        </h1>
        <div className="view-actions">
          {habits.length > 0 && (
            <Link className="button" to="/roadmap?review=habits">
              {t("catalog:uiLabels.reviewWithDesigner")}
            </Link>
          )}
          {data && !draft && !full && (
            <Button className="button button-primary" onClick={() => setDraft(draftOf())}>
              {t("habits.new")}
            </Button>
          )}
        </div>
      </div>
      <p className="view-message">{t("habits.intro")}</p>
      {error && <LoadError message={error.message} onRetry={refetch} />}
      {!data && !error && <Skeleton shape="cards" count={1} />}
      {full && <p className="view-message rise">{t("habits.limit", { max: MAX_ACTIVE_HABITS })}</p>}
      {data && draft && (
        <HabitForm
          draft={draft}
          onDraft={setDraft}
          submit={t("habits.create")}
          busy={write.isPending}
          onCancel={close}
          onSubmit={(habit) => write.mutateAsync(() => api.createHabit(habit)).then(close, () => {})}
        />
      )}
      {data && habits.length === 0 && !draft && <p>{t("habits.empty")}</p>}
      <div className="habit-list rise-list">
        {habits.map((habit) => (
          <HabitCard key={habit.id} habit={habit} earliest={data!.earliest} onRetired={toTitle} />
        ))}
      </div>
    </div>
  );
}
