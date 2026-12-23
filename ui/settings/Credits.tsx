import { useTranslation } from "react-i18next";
import { openLink } from "../api/links";
import { Disclosure } from "../common/Disclosure";

export interface Credited {
  name: string;
  credits: readonly { author: string; licence: string; url: string }[];
  /** The licence's whole text, when it has to go with what it covers. */
  text?: string;
}

/** Who made what Nexus carries, under which licence and where it is. */
export function Credits({ of }: { of: readonly Credited[] }) {
  const { t } = useTranslation();
  return (
    <dl className="credits">
      {of.map(({ name, credits, text }) => (
        <div key={name}>
          <dt>{name}</dt>
          {credits.map(({ author, licence, url }) => (
            <dd key={url}>
              {author} · {licence}
              <br />
              <a
                href={url}
                onClick={(event) => {
                  event.preventDefault();
                  openLink(url).catch(() => {});
                }}
              >
                {url}
              </a>
            </dd>
          ))}
          {text && (
            <dd>
              <Disclosure lazy summary={t("settings.licenceText")}>
                <pre className="credits-text">{text}</pre>
              </Disclosure>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
