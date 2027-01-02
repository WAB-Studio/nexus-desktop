import type { ReactNode } from "react";
import { useConnected } from "../data/connection";
import "./common.css";

/** What records, answers or asks something: with no computer to work it is seen, and every control in it is off. */
export const Asks = ({ children }: { children: ReactNode }) => (
  <fieldset className="asks" disabled={!useConnected()}>
    {children}
  </fieldset>
);
