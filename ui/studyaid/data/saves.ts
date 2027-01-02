// The student's files and their active time, as the screens use them. The platform keeps and sends both; here, an edit is
// handed over one at a time for each file, always the newest: two sent together could arrive in another order.
import { platform, type Edit, type FileOf, type UnsavedFile } from "../platform";
import { answered, failure } from "./server";

const keyOf = ({ exerciseId, path }: FileOf) => `${exerciseId}/${path}`;

/** The newest edit of each file that was not handed over. */
const unhanded = new Map<string, Edit>();
const handing = new Map<string, Promise<void>>();

function hand(key: string): Promise<void> {
  const already = handing.get(key);
  if (already) return already;
  const run = (async () => {
    for (let edit = unhanded.get(key); edit; edit = unhanded.get(key)) {
      await answered(platform.saving.edit(edit));
      if (unhanded.get(key) === edit) unhanded.delete(key);
    }
  })().finally(() => handing.delete(key));
  handing.set(key, run);
  return run;
}

const handOver = (mine: (edit: Edit) => boolean) =>
  Promise.all([...unhanded].filter(([, edit]) => mine(edit)).map(([key]) => hand(key)));

/** Hands an edit over; it rejects when it could not be kept, and it is handed over again with the next one or a
 * `flushWork`. */
export function editFile(edit: Edit) {
  unhanded.set(keyOf(edit), edit);
  return hand(keyOf(edit));
}

export async function openFile(file: FileOf) {
  // Read before an edit arrives, it would bring back what the edit changed.
  await handOver((edit) => keyOf(edit) === keyOf(file)).catch(() => {});
  return answered(platform.saving.open(file));
}

/** Sends now what is left of an exercise. It resolves once the server has every file and rejects with why one is not
 * there, so nothing goes on over older work. */
export async function flushWork(exerciseId: string) {
  await handOver((edit) => edit.exerciseId === exerciseId);
  await answered(platform.saving.flush(exerciseId));
}

export const fileConflict = (file: FileOf) => answered(platform.saving.conflict(file));
export const resolveFile = (file: FileOf, keep: "mine" | "theirs") => answered(platform.saving.resolve(file, keep));
export const unsavedError = ({ error }: UnsavedFile) => (error ? failure(error) : null);
