import { Activity, useEffect, useRef, useSyncExternalStore } from "react";
import { onSessionChanged } from "../api/session";
import { core } from "../api/studyaid";
import { tellShown } from "../api/studyaidRest";
import { useView } from "../journey/journey";
import { useTestMcp } from "../testing/useTestMcp";
import { onStudyAidPlace, STUDYAID_PLACE } from "../window/navigate";
import { WebBar } from "../window/WebBar";
import { Shown } from "./Layout";
import { start } from "./platform";
import { startOver, studyRouter, type Screen } from "./routes";
import { SCREENS } from "./screens";
import { StudyAid } from "./StudyAid";
import { useZoom } from "./zoom";

start(core);
export const router = studyRouter(SCREENS, STUDYAID_PLACE);
onStudyAidPlace((address) => void router.navigate(address));

/**
 * studyAid in Nexus's window. It stays mounted while another sidebar entry shows, so nothing open in it is lost; hidden, its
 * screens' effects are undone and run again when it is back: no timer, shortcut or listener of theirs goes on meanwhile.
 */
export default function StudyAidView({ shown }: { shown: boolean }) {
  const testing = useTestMcp()?.on;
  const tested = useRef(testing);
  useEffect(() => {
    if (tested.current !== undefined && testing !== tested.current) startOver(router.navigate);
    tested.current = testing;
  }, [testing]);
  useEffect(() => {
    const listening = onSessionChanged((signedIn) => !signedIn && startOver(router.navigate));
    return () => {
      listening.then((stop) => stop());
    };
  }, []);
  useEffect(() => tellShown(shown), [shown]);
  return (
    // Hidden, it takes no room.
    <div className={shown ? "web-view" : undefined}>
      <Activity mode={shown ? "visible" : "hidden"}>
        <OfTheWindow />
      </Activity>
      <div className="web-area">
        <Shown value={shown}>
          <StudyAid router={router} />
        </Shown>
      </div>
    </div>
  );
}

const screenNow = () => (router.state.matches.at(-1)!.route.handle as Screen).name;

/** What only a window has: its zoom, whose line goes above the screens, and its journey. */
function OfTheWindow() {
  useZoom();
  useView("studyaid", useSyncExternalStore(router.subscribe, screenNow));
  return <WebBar module="studyaid" />;
}
