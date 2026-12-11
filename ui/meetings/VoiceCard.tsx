import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Person } from "../api/meetingDirectory";
import { Button } from "../common/Button";
import { Picker } from "../common/Picker";
import type { Line } from "./entries";
import { clock } from "./live";
import { SAMPLE_MS, type Clip } from "./stretches";
import { ME } from "./Transcript";

/** The dropdown's "New…": no name can be this. */
const NEW = "\u0000new";

export type Speaker = { voice: string; turns: number; sample: Line; clip: Clip | null; more: Clip[] };

interface Props {
  speaker: Speaker;
  label: string;
  name: string;
  people: Person[];
  /** The sample playing now, by where it starts. */
  playing: number | null;
  playable: boolean;
  focus: boolean;
  /** `typed`: named anew, not chosen from the list. */
  onName: (voice: string, name: string, typed: boolean) => void;
  onPlay: (clip: Clip) => void;
}

/**
 * One voice of Participants: its sample, the stretches to hear it and who it is. Memoised: a name typed, a sample
 * started or the player's clock moving renders only the card it touches, never every voice of a long meeting.
 */
export const VoiceCard = memo(function VoiceCard({ speaker, label, name, people, playing, playable, focus, onName, onPlay }: Props) {
  const { t } = useTranslation();
  const [naming, setNaming] = useState(false);
  const { voice, turns, sample, clip, more } = speaker;
  const play = (stretch: Clip) => (
    <p key={stretch.from} className="meetings-voice-play">
      <button className="meetings-button" aria-pressed={playing === stretch.from} onClick={() => onPlay(stretch)}>
        {t(playing === stretch.from ? "meetings.who.pause" : "meetings.who.play")}
      </button>
      <span className="meetings-data">{`${clock(stretch.from)} – ${clock(stretch.to)}`}</span>
    </p>
  );
  return (
    <div
      className="meetings-voice"
      ref={(card) => {
        if (card && focus && !card.contains(document.activeElement)) {
          card.scrollIntoView({ block: "center" });
          card.querySelector<HTMLElement>(".picker-button, input")?.focus();
        }
      }}
    >
      <div className="meetings-voice-text">
        <h2>
          {label}
          {voice === ME && <span className="meetings-badge">{t("meetings.who.oneVoice")}</span>}
        </h2>
        <p className="meetings-data">{t("meetings.who.turns", { count: turns })}</p>
        <p className="meetings-said meetings-sample">{sample.text}</p>
        {!clip && <p className="meetings-data">{t("meetings.who.neverAlone")}</p>}
        {playable && (
          <div className="meetings-voice-clips">
            {play(clip ?? { from: sample.ms, to: Math.min(sample.endMs, sample.ms + SAMPLE_MS) })}
            {more.length > 0 && <p className="meetings-voice-more">{t("meetings.who.otherStretches")}</p>}
            {more.map(play)}
          </div>
        )}
      </div>
      {naming ? (
        <NewName
          label={t("meetings.who.name", { voice: label })}
          onSave={(typed) => {
            setNaming(false);
            onName(voice, typed, true);
          }}
          onCancel={() => setNaming(false)}
        />
      ) : (
        <span className="meetings-voice-name">
          <Picker
            label={t("meetings.who.name", { voice: label })}
            value={name}
            onChange={(value) => (value === NEW ? setNaming(true) : onName(voice, value, false))}
            choices={[
              // Unnamed, the microphone is "Me", as the transcript calls it (R3-06).
              { value: "", label: t(voice === ME ? "meetings.detail.me" : "meetingsDirectory.who.nobody") },
              ...people.map((person) => ({
                value: person.name,
                label: !person.me
                  ? person.name
                  : t(voice === ME ? "meetingsDirectory.who.isMe" : "meetingsDirectory.who.thisIsMe", { name: person.name }),
              })),
              ...(name && !people.some((person) => person.name === name) ? [{ value: name, label: name }] : []),
              { value: NEW, label: t("meetingsDirectory.who.new") },
            ]}
          />
        </span>
      )}
    </div>
  );
});

/** Somebody new's name: typed here only, so a key renders this field and nothing else; Enter or Save keeps it, Esc
 * goes back to the list. */
function NewName({ label, onSave, onCancel }: { label: string; onSave: (name: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const save = () => typed.trim() && onSave(typed.trim());
  return (
    <span className="meetings-voice-name meetings-new-name">
      <input
        className="meetings-select"
        autoFocus
        placeholder={t("meetingsDirectory.who.newName")}
        aria-label={label}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            // Esc only leaves the field; the page stays.
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <Button className="meetings-button" disabled={!typed.trim()} onClick={save}>
        {t("meetings.who.save")}
      </Button>
    </span>
  );
}
