import i18n from "../i18n";

const NAMED = 3;

/** Several names in a sentence: the first three, and how many more. */
export const few = (names: string[]) =>
  new Intl.ListFormat(i18n.language).format(
    names.length > NAMED ? [...names.slice(0, NAMED), i18n.t("studyaid.view.community.more", { n: names.length - NAMED })] : names,
  );
