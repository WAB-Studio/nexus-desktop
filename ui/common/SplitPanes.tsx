import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import "./SplitPanes.css";

export interface Pane {
  id: string;
  /** Percent of the whole: at first, and the least it can be. */
  size?: number;
  /** In rem, the most it takes at first in a large window. */
  most?: number;
  least: number;
  children: ReactNode;
}

const firstSize = ({ size, most }: Pane) => {
  if (!size) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return most && (size / 100) * innerWidth > most * rem ? `${most}rem` : `${size}%`;
};

/**
 * Panes side by side, or one over another, that the person sizes by dragging the line between two or with the arrows on
 * it; a double click gives them their first size back. The sizes are kept, each set of panes with its own, once the
 * person changes them. A pane that comes or goes (`false`) leaves the others mounted.
 */
export function SplitPanes(props: {
  /** Its key in localStorage; one in the page. */
  id: string;
  direction?: "row" | "column";
  panes: (Pane | false)[];
}) {
  const { id } = props;
  const { t } = useTranslation();
  const panes = props.panes.filter((pane) => pane !== false);
  const layout = useDefaultLayout({
    id: `split.${id}`,
    panelIds: panes.map((pane) => `${id}-${pane.id}`),
    storage: localStorage,
    onlySaveAfterUserInteractions: true,
  });
  return (
    <Group
      id={id}
      className="split"
      orientation={props.direction === "column" ? "vertical" : "horizontal"}
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      {panes.map((pane, index) => (
        <Fragment key={pane.id}>
          {index > 0 && <Separator className="split-line" aria-label={t("common.resizePanes")} />}
          <Panel id={`${id}-${pane.id}`} defaultSize={firstSize(pane)} minSize={`${pane.least}%`}>
            {pane.children}
          </Panel>
        </Fragment>
      ))}
    </Group>
  );
}
