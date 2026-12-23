import stopIcon from "@fluentui/svg-icons/icons/record_stop_16_regular.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import type { Runner } from "./runs";

/** There while something runs, here or on the server alone. It ends when the server says so. */
export function StopRun({ runner, ask }: { runner: Runner; ask: () => Promise<void> }) {
  const { t } = useTranslation("settings");
  const { mutate, isPending } = useMutation({ mutationFn: () => runner.stop(ask) });
  return (
    <Button className="button button-small" pending={isPending} onClick={() => mutate()}>
      {!isPending && <Icon svg={stopIcon} small />}
      {t("chat.stop")}
    </Button>
  );
}
