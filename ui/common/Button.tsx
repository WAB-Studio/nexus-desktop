import type { ComponentProps } from "react";
import { useAction } from "./useAction";
import "./common.css";

/** A small busy ring, for a button or a status line. */
export const Spinner = () => <span className="spinner" aria-hidden />;

/** A button that can show it is working: `pending` adds a spinner, sets aria-busy and turns it off. */
export function Button({
  pending = false,
  disabled,
  children,
  type = "button",
  ...rest
}: ComponentProps<"button"> & { pending?: boolean }) {
  return (
    <button {...rest} type={type} disabled={disabled || pending} aria-busy={pending || undefined}>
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
