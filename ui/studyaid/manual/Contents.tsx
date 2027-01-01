import { useTranslation } from "react-i18next";
import type { ManualView } from "studyaid-client/api";
import { Icon } from "../../common/Icon";
import asleep from "../capybara/asleep.svg?raw";

/** The course as an index: a chapter with something written lists its sections, those not written yet faint; one with
 * nothing is a line. `left`: the section the student was at the last time, where the capybara sleeps. */
export function Contents({ chapters, left }: { chapters: ManualView["chapters"]; left: string | null }) {
  const { t } = useTranslation(["home", "translation"]);
  const here = t("studyaid.view.manualLeft", { ns: "translation" });
  return (
    <nav aria-label={t("manual.contents")}>
      <ol className="manual-contents">
        {chapters.map(({ id, name, sections }, index) => {
          const open = sections.some(({ blocks }) => blocks);
          return (
            <li key={id}>
              <p className="manual-number">{t("manual.chapter", { n: index + 1 })}</p>
              {open ? (
                <>
                  <a href={`#${id}`} className="manual-chapter">
                    {name}
                  </a>
                  <ol>
                    {sections.map(({ id, name, blocks }) =>
                      blocks ? (
                        <li key={id}>
                          <a href={`#${id}`}>{name}</a>
                          {id === left && (
                            <span role="img" className="manual-left" aria-label={here} title={here}>
                              <Icon svg={asleep} />
                            </span>
                          )}
                        </li>
                      ) : (
                        <li key={id} className="manual-pending" title={t("manual.pending")}>
                          {name}
                        </li>
                      ),
                    )}
                  </ol>
                </>
              ) : (
                <p className="manual-pending">
                  {name} · {t("manual.closed", { count: sections.length })}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
