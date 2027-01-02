// What the student says, in this browser until the server has it: under `<person>/<id>`, and each block after it
// (`<person>/<id>/<block>`).
import { createStore, del, delMany, get, getMany, keys, setMany } from "idb-keyval";
import type { Recording, Recordings, Url } from "../studyaid/platform";

/** `put`: sends a file to the server. */
export function webRecordings(put: (to: Url, file: Uint8Array<ArrayBuffer>) => Promise<unknown>, person: string): Recordings {
  const store = createStore("studyaid.recordings", "said");
  const key = (id: string, block?: number) => [person, id, block].filter((part) => part !== undefined).join("/");
  /** In the order of their names, which begin by when they were said. */
  const mine = async () => (await keys<string>(store)).filter((key) => key.startsWith(`${person}/`));
  return {
    all: async () => (await getMany((await mine()).filter((key) => key.split("/").length === 2), store)) as Recording[],
    keep: (recording, last) =>
      setMany([[key(recording.id), recording], ...(last ? [[key(recording.id, recording.blocks - 1), last] as [string, unknown]] : [])], store),
    async send(id, block, to) {
      const file = await get<Uint8Array<ArrayBuffer>>(key(id, block), store);
      if (!file) return;
      await put(to, file);
      await del(key(id, block), store);
    },
    forget: async (id) => delMany((await mine()).filter((one) => one === key(id) || one.startsWith(`${key(id)}/`)), store),
  };
}
