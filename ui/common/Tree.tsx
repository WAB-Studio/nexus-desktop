import { useId, type CSSProperties } from "react";
import "./Tree.css";

export type TreeItem = {
  value: string;
  name: string;
  /** 0 at the top; each level indents one check's width and draws a guide. */
  depth: number;
  /** `mixed`: only something under it is held. */
  state: boolean | "mixed";
  count?: string;
};

/**
 * A tree of choices, as the meetings' Labels dialog draws it: the check (a radio when only one can be held), the
 * name and its count on one line; a child's check sits under its parent's name, with a thin guide down each level.
 */
export function Tree(props: {
  items: TreeItem[];
  label: string;
  single?: boolean;
  disabled?: boolean;
  onToggle: (value: string) => void;
}) {
  const group = useId();
  return (
    <ul className="tree" aria-label={props.label} data-action="tree">
      {props.items.map((item) => (
        <li key={item.value} className="tree-row" style={{ "--tree-depth": item.depth } as CSSProperties}>
          <label>
            <input
              type={props.single ? "radio" : "checkbox"}
              className="check"
              name={props.single ? group : undefined}
              checked={item.state === true}
              data-mixed={item.state === "mixed" || undefined}
              ref={(box) => {
                if (box) box.indeterminate = item.state === "mixed";
              }}
              disabled={props.disabled}
              onChange={() => props.onToggle(item.value)}
            />
            <span className="tree-name">{item.name}</span>
          </label>
          {item.count && <span className="tree-count">{item.count}</span>}
        </li>
      ))}
    </ul>
  );
}
