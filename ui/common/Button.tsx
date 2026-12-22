import { useImperativeHandle, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAction } from "./useAction";
import "./common.css";

/** A small busy ring, for a button or a status line. */
export const Spinner = () => <span className="spinner" aria-hidden />;

/** A spinner and what is happening, "Saving…" by default: for changes saved as they are made, with no button. */
export function Saving({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <span role="status" className="saving">
      <Spinner />
      {children ?? t("common.saving")}
    </span>
  );
}

/** A button that can show it is working: `pending` adds a spinner, sets aria-busy and turns it off. Off, it loses the
 * focus: it has it back once it ends, unless the person went elsewhere. */
export function Button({
  pending = false,
  disabled,
  children,
  type = "button",
  ref,
  ...rest
}: ComponentProps<"button"> & { pending?: boolean }) {
  const own = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => own.current!);
  const focused = useRef(false);
  // Read before the commit that turns it off, which already takes the focus away.
  if (pending && own.current && !own.current.disabled) focused.current = document.activeElement === own.current;
  useLayoutEffect(() => {
    if (pending || !focused.current) return;
    focused.current = false;
    if (document.activeElement === document.body) own.current?.focus();
  }, [pending]);
  return (
    <button {...rest} ref={own} type={type} disabled={disabled || pending} aria-busy={pending || undefined}>
      {pending && <Spinner />}
      {children}
    </button>
  );
}

/** A Button whose click runs `action`, busy until it ends; a second click meanwhile does nothing. `action` handles
 * its own errors. */
export function ActionButton({
  action,
  ...rest
}: Omit<ComponentProps<typeof Button>, "onClick" | "pending"> & { action: () => Promise<unknown> }) {
  const { run, pending } = useAction(action);
  return <Button {...rest} pending={pending} onClick={() => void run()} />;
}
