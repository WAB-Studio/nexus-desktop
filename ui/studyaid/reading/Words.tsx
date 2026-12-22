import type { Token } from "../lib/segment";

/** A text with its words as buttons, and what stands between them as it was written. */
export function Words({ tokens, isOn, onTap }: { tokens: readonly Token[]; isOn: (index: number) => boolean; onTap: (index: number) => void }) {
  return tokens.map((token, index) =>
    token.word ? (
      <button key={index} type="button" className="reading-tap" aria-pressed={isOn(index)} onClick={() => onTap(index)}>
        {token.text}
      </button>
    ) : (
      <span key={index}>{token.text}</span>
    ),
  );
}
