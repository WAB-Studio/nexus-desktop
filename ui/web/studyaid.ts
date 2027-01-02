// studyAid in a browser: its platform (`ui/studyaid/platform.ts`), over the session the shell hands it.
import type { Platform } from "../studyaid/platform";
import { microphone } from "./microphone";
import { webRecordings } from "./recordings";
import { webFiles } from "./saving";
import { webServer } from "./server";
import type { Session } from "./session";
import { webTime } from "./time";

export function webPlatform(session: Session & { signOut(): Promise<void> }) {
  const { server, hold, put } = webServer(session);
  const files = webFiles(server.request, session.person());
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
    recordings: webRecordings(put, session.person()),
    hold,
    signOut: session.signOut,
  } satisfies Platform;
}
