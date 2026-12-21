import dismissIcon from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import "./Dialog.css";
import { Icon } from "./Icon";

/**
 * A modal dialog, open while it is mounted. It is the browser's own: over everything, with the focus inside and given
 * back to what had it, and Esc closes only the top one. ✕ and a click outside close it too. The first control in
 * `children` or `actions` takes the focus.
 */
export function Dialog(props: {
  title: string;
  /** The content has its own heading: the title is only the dialog's name. */
  titleHidden?: boolean;
  description?: ReactNode;
  /** `wide` for a list or a document, `full` for what needs the whole window (a diagram). */
  size?: "default" | "wide" | "full";
  /** The buttons at its foot: they stay while the content scrolls. */
  actions?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  // In a layout effect, whose cleanup comes before the element goes: removed while open, a dialog doesn't give the focus
  // back, and one left open in a hidden view (`<Activity>`) would keep the whole window from being used.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`dialog dialog-${props.size ?? "default"}`}
      aria-label={props.titleHidden ? props.title : undefined}
      aria-labelledby={props.titleHidden ? undefined : `${id}-title`}
      aria-describedby={props.description ? `${id}-description` : undefined}
      closedby="any"
      data-action="dialog"
      // Esc and the click outside. A file input's own `cancel` bubbles up to here.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        props.onClose();
      }}
      // Esc is this dialog's, not the view's under it.
      onKeyDown={(event) => event.key === "Escape" && event.stopPropagation()}
    >
      {!props.titleHidden && (
        <h2 id={`${id}-title`} className="dialog-title">
          {props.title}
        </h2>
      )}
      {props.description && (
        <div id={`${id}-description`} className="dialog-description">
          {props.description}
        </div>
      )}
      {props.children && <div className="dialog-body">{props.children}</div>}
      {props.actions && <div className="dialog-actions">{props.actions}</div>}
      {/* Last, so the focus starts in the content. */}
      <Button className="dialog-close" aria-label={t("common.close")} title={t("common.close")} onClick={props.onClose}>
        <Icon svg={dismissIcon} />
      </Button>
    </dialog>
  );
}
