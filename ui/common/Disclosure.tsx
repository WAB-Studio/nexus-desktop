import chevronIcon from "@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import "./Disclosure.css";

/**
 * The app's show-more, used for every `<details>`: the browser's own triangle is hidden and the shared chevron turns
 * down when it opens. `<details>` keeps the keyboard (Enter, Space) and what a screen reader says.
 */
export function Disclosure(props: {
  summary: ReactNode;
  className?: string;
  summaryClassName?: string;
  /** Opens or closes it when it changes; in between, the person does. */
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      className={["disclosure", props.className].filter(Boolean).join(" ")}
      open={props.open}
      data-action="disclosure"
    >
      <summary className={["disclosure-summary", props.summaryClassName].filter(Boolean).join(" ")}>
        <Icon svg={chevronIcon} small className="disclosure-chevron" />
        {props.summary}
      </summary>
      {props.children}
    </details>
  );
}
