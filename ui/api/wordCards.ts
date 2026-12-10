// RF-54: the words from the meetings waiting in the Inbox. Mirrors `modules::meetings::word_cards::WordCard`.
import { invoke } from "@tauri-apps/api/core";

export interface WordCard {
  meetingId: string;
  word: string;
  translations: string[];
  definition: string;
  /** As said in the meeting (RF-26). */
  sentence: string;
  sentenceTranslation: string;
}

export const listWordCards = () => invoke<WordCard[]>("word_cards_list");
/** Saved to WordBook now; an error comes back for Retry (RF-39). */
export const acceptWordCard = (card: WordCard) =>
  invoke<void>("word_card_accept", { meeting: card.meetingId, word: card.word });
export const rejectWordCard = (card: WordCard) =>
  invoke<void>("word_card_reject", { meeting: card.meetingId, word: card.word });
