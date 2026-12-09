import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { queue } from "../api/outbox";
import { List } from "./List";

/** What was typed or dictated without internet or Claude, waiting as-is (RF-38). */
export function Queue() {
  const { t } = useTranslation();
  const [texts, setTexts] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    queue().then(setTexts, () => setFailed(true));
  }, []);

  return (
    <List
      title={t("window.queue")}
      empty={t("window.queueEmpty")}
      items={texts}
      failed={failed}
      render={(text) => <span className="row-title">{text}</span>}
    />
  );
}
