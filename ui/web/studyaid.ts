// studyAid in a browser: its platform (`ui/studyaid/platform.ts`), over the session the shell hands it.
import { url } from "../studyaid/data/server";
import type { Platform } from "../studyaid/platform";
import { microphone } from "./microphone";
import { webRecordings } from "./recordings";
import { webFiles } from "./saving";
import { webServer } from "./server";
import type { Session } from "./session";
import { webTime } from "./time";

/** The browser has read it all long before. */
const SAVED_MS = 60_000;

export function webPlatform(session: Session & { signOut(): Promise<void> }) {
  const { server, hold, put, copy } = webServer(session);
  const { forget, ...files } = webFiles(server.request, session.person());
  const recordings = webRecordings(put, session.person());
  const { send, ...time } = webTime(server.request);
  return {
    server,
    saving: {
      ...files,
      ...time,
      flush: async (exerciseId) => {
        await files.flush(exerciseId);
        await send();
      },
    },
    microphone,
    recordings,
    data: {
      async copy() {
        const href = await copy();
        Object.assign(document.createElement("a"), { href, download: "studyaid.tar.gz" }).click();
        setTimeout(() => URL.revokeObjectURL(href), SAVED_MS);
        return true;
      },
      async remove(confirm) {
        await server.request("POST", url`/api/account/delete`, { confirm }, { always: true });
        forget();
        for (const { id } of await recordings.all()) await recordings.forget(id);
      },
    },
    hold,
    signOut: session.signOut,
  } satisfies Platform;
}
