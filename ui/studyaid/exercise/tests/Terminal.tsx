import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "../../../common/Button";
import { api } from "../../data/client";
import { useConnected } from "../../data/connection";
import { useExercise } from "../contracts";
import { Log } from "./Log";
import { runCommand, useRunner } from "./runs";
import { StopRun } from "./StopRun";

/** One command at a time, in the exercise's folder. Its box is the log's last line. */
export function Terminal({ shown, input }: { shown: boolean; input: RefObject<HTMLInputElement | null> }) {
  const { t } = useTranslation("exercise");
  const { detail, flush } = useExercise();
  const { id } = detail.exercise;
  const [run, runner] = useRunner(id, "terminal");
  const [command, setCommand] = useState("");
  const connected = useConnected();
  return (
    <Log
      label={t("tests.tabs.terminal")}
      shown={shown}
      text={run.log}
      // Anywhere in it is a click on its box, but to pick text.
      onClick={() => window.getSelection()?.toString() || input.current?.focus()}
    >
      <form
        className="terminal-line"
        onSubmit={(event) => {
          event.preventDefault();
          if (!command.trim() || run.running || !connected) return;
          setCommand("");
          void runCommand(runner, id, flush, command.trim());
        }}
      >
        {run.running ? <Spinner /> : <span aria-hidden>$</span>}
        <input
          ref={input}
          aria-label={t("tests.command")}
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          // Not off, which would take the focus from whoever is to write the next one.
          readOnly={run.running || !connected}
          placeholder={run.log ? "" : t("tests.commandPlaceholder")}
          autoComplete="off"
        />
        <span role="status">{run.position > 0 && t("tests.queued", { position: run.position })}</span>
        {(run.running || run.taken) && <StopRun runner={runner} ask={() => api.stopCommand(id)} />}
      </form>
    </Log>
  );
}
