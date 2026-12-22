import { TABS } from "studyaid-client/views";
import { useExercise } from "../contracts";
import { HtmlScreen } from "./HtmlScreen";

/** The solution of a screen to design: another screen. */
export default function Reference() {
  const { solution } = useExercise().center;
  const html = solution?.find(({ path }) => path === TABS.reference.file)?.content;
  return html !== undefined && (
    <div className="review">
      <HtmlScreen html={html} />
    </div>
  );
}
