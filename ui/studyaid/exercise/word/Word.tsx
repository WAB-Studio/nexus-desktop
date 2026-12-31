import { hashKey, queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FlowArgs, FlowValue } from "studyaid-client/flows";
import { flowValue, runningFlows, watchedValue } from "../../../api/studyaid";
import { VoiceNote } from "../../voice/VoiceNote";
import { useExercise, type Word as Selected } from "../contracts";
import { SaveWord, WordEntry } from "./WordEntry";

/** One asked for before the window was closed goes on in the core. */
async function answerOf(args: FlowArgs<"lookup">): Promise<FlowValue<"lookup">> {
  const running = (await runningFlows()).find((other) => other.flow === "lookup" && hashKey([other.args]) === hashKey([args]));
  return running ? watchedValue<"lookup">(running.id) : flowValue("lookup", args);
}

/** The sentence is part of what is asked: the same word may have another sense in it. Asked once: a card shown again, or a
 * reconnection, is no new question. */
const wordQuery = (track: string, { text, context }: Selected) =>
  queryOptions({
    queryKey: ["lookup", track, text.toLowerCase(), context],
    queryFn: () => answerOf({ text, track, ...(context && { context }) }),
    staleTime: "static",
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
  });

/** What was selected on the exercise's screen, in the course's language, as its dictionary entry. */
export default function Word({ word }: { word: Selected }) {
  const { track, topics } = useExercise().detail.exercise;
  const queries = useQueryClient();
  const query = wordQuery(track, word);
  const { data, error, refetch } = useQuery(query);
  const entry = data && "word" in data ? data : undefined;
  return (
    <WordEntry
      text={word.text}
      result={data}
      error={error}
      onRetry={refetch}
      save={
        entry && (
          <SaveWord
            key={query.queryKey.join("\n")}
            card={{ ...word, track, topic: topics.find(({ role }) => role === "main")?.id }}
            saved={entry.saved}
            onSaved={() => queries.setQueryData(query.queryKey, { ...entry, saved: true })}
          />
        )
      }
    >
      {entry && <VoiceNote language={entry.word.language} />}
    </WordEntry>
  );
}
