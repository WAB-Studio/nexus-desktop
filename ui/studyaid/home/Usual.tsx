import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WeeklyProgress } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { Capybara } from "../capybara/Capybara";
import { api, keys } from "../data/client";

/** The capybara where it usually is, in the week. */
export function Usual({ place, wears }: { place: "leaves" | "dressed" | "headband" | "week"; wears?: string }) {
  const { data: week } = useQuery({ queryKey: keys.weekly, queryFn: api.weekly });
  if (place === "leaves") return <Capybara scene="leaves" />;
  if (place === "dressed") return <Capybara scene="dressed" of={wears} />;
  if (place === "headband") return <Capybara scene="headband" seen />;
  return week && <Oranges week={week} />;
}

/** An orange floats for each exercise of the week; with the week met, the student gives it one. */
function Oranges({ week }: { week: WeeklyProgress }) {
  const { t } = useTranslation();
  const [given, setGiven] = useKept<string>("studyaid.week.given");
  const [giving, setGiving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const has = given === week.weekStart;
  const give = () => {
    setGiven(week.weekStart);
    setGiving(true);
    box.current!.focus();
  };
  return (
    <div ref={box} tabIndex={-1} className="week-oranges">
      <Capybara
        scene={giving ? "orange" : "week"}
        of={giving ? undefined : { n: week.tracks.reduce((sum, { done }) => sum + done, 0), met: has }}
        onEnd={() => setGiving(false)}
      />
      {week.met && !has && (
        <Button className="button button-small" onClick={give}>
          {t("studyaid.view.capybara.give")}
        </Button>
      )}
    </div>
  );
}
