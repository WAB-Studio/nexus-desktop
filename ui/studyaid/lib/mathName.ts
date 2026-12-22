/** The accessible name of a control whose text has formulas, near how they are written: drawn, they give it none. */
export const mathName = (text: string) => (text.includes("$") ? text.replace(/[$\\]/g, "") : undefined);
