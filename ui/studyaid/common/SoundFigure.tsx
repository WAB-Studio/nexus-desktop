// How the mouth makes a sound, or how the voice moves in it: its symbol, a word with it to hear and its drawing. One
// sound, or two to compare, with what their marks mean. The manual and the lessons have it as a fenced `mouth`; a card of a
// sound shows it as its answer.
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_16_regular.svg?raw";
import { useQueries, useQuery } from "@tanstack/react-query";
import { createContext, use } from "react";
import { useTranslation } from "react-i18next";
import { readSounds, SOUND_MARKS, symbolIn, type SoundExample, type SoundMark, type SoundView } from "studyaid-client/sounds";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { Wide } from "../../markdown/Wide";
import { dataUri } from "../curriculum/CourseLogo";
import { api, keys } from "../data/client";
import { sayExample, sayWord } from "../voice/sound";
import { Credit } from "./Credit";
import "./SoundFigure.css";

/** What the texts on screen teach (BCP-47), for what is heard in them; `null` where no language is taught. */
export const TaughtLanguage = createContext<string | null>(null);

const MARKS = import.meta.glob<string>("./marks/*.svg", { query: "?url", import: "default", eager: true });

/** A drawing changes only with the server's version. */
const soundQuery = (id: string) => ({ queryKey: keys.sound(id), queryFn: () => api.sound(id), staleTime: Infinity });

export function SoundFigure({ sounds, language }: {
  sounds: readonly SoundExample[];
  /** BCP-47: of those that say none. */
  language: string | null;
}) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const views = useQueries({ queries: sounds.map(({ sound }) => soundQuery(sound)) });
  const failed = views.find(({ error }) => error);
  if (failed) return <LoadError message={failed.error!.message} onRetry={() => Promise.all(views.map(({ refetch }) => refetch()))} />;
  const used = new Set<SoundMark>(views.flatMap(({ data }) => data?.marks ?? []));
  const marks = SOUND_MARKS.filter((mark) => used.has(mark));
  return (
    <figure className="sound-figure">
      <div className="sound-pair">
        {sounds.map((example, index) => (
          <Sound key={index} example={example} view={views[index].data} language={example.language ?? language} />
        ))}
      </div>
      {marks.length > 0 && (
        <figcaption>
          <ul aria-label={t("figure.key")} className="sound-key">
            {marks.map((mark) => (
              <li key={mark}>
                <img src={MARKS[`./marks/${mark}.svg`]} alt="" />
                {t(`soundMarks.${mark}`, { ns: "catalog" })}
              </li>
            ))}
          </ul>
        </figcaption>
      )}
    </figure>
  );
}

function Sound({ example, view, language }: { example: SoundExample; view?: SoundView; language: string | null }) {
  const { t } = useTranslation("exercise");
  const { word, recording } = example;
  const { data: recorded } = useQuery({
    queryKey: keys.recording(recording!),
    queryFn: () => api.recording(recording!),
    enabled: !!recording,
    staleTime: Infinity,
    // Without it, the word is said all the same.
    meta: { inlineError: true },
  });
  if (!view) return <Skeleton shape="cards" count={1} />;
  const symbol = (language && symbolIn(view.symbols, language)) || Object.values(view.symbols)[0];
  const listen = t("figure.play", { word });
  return (
    <div className="sound">
      <div className="sound-head">
        {/* A melody's is a notation nobody reads: its drawing is the melody. */}
        {view.kind === "mouth" && <span className="sound-symbol">{symbol}</span>}
        <div className="sound-word">
          <span lang={language ?? undefined}>{word}</span>
          <Credit credit={recorded?.credit} />
        </div>
        {language && (
          <Button className="button button-small button-icon" aria-label={listen} title={listen} onClick={() => void sayExample(example, language)}>
            <Icon svg={speakerIcon} />
          </Button>
        )}
      </div>
      {/* As an image: nothing of an SVG of the server's is in the page, and two never share an id. */}
      <img src={dataUri(view.svg)} alt={t(`figure.${view.kind}`, { symbol, word })} draggable={false} />
    </div>
  );
}

/** A fenced `mouth`. One not written as such shows as it is. */
export function MouthBlock({ code }: { code: string }) {
  const language = use(TaughtLanguage);
  const sounds = readSounds(code);
  return sounds ? <SoundFigure sounds={sounds} language={language} /> : <Wide as="pre">{code}</Wide>;
}

/** A fenced `say`: right forms, each to be heard. */
export function SayBlock({ code }: { code: string }) {
  const { t } = useTranslation("exercise");
  const language = use(TaughtLanguage);
  const forms = code.split("\n").map((line) => line.trim()).filter(Boolean);
  return (
    <ul className="say-forms">
      {forms.map((form) => {
        const listen = t("figure.play", { word: form });
        return (
          <li key={form}>
            {language && (
              <Button className="button button-small button-icon" aria-label={listen} title={listen} onClick={() => void sayWord(form, language)}>
                <Icon svg={speakerIcon} />
              </Button>
            )}
            <span lang={language ?? undefined}>{form}</span>
          </li>
        );
      })}
    </ul>
  );
}
