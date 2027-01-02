import { loadKept } from "../common/kept";
import { start } from "../studyaid/platform";
import { studyRouter } from "../studyaid/routes";
import { SCREENS } from "../studyaid/screens";
import { StudyAid } from "../studyaid/StudyAid";
import { unlockSound } from "../studyaid/voice/sound";
import { followBrowser } from "./back";
import { keptOf } from "./kept";
import { session, signOut } from "./session";
import { webPlatform } from "./studyaid";

await loadKept(keptOf(session.person()));
start(webPlatform({ ...session, signOut }));
const router = studyRouter(SCREENS, "studyaid.place");
followBrowser(router);
addEventListener("click", unlockSound, { capture: true });

/** studyAid on the web: loaded once there is a session, and gone with it (the page loads again). */
export default () => <StudyAid router={router} />;
