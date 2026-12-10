import { DeepgramKey } from "../settings/DeepgramKey";
import { LabelsSettings } from "./LabelsSettings";
import { PeopleSettings } from "./PeopleSettings";

/** Settings › Meetings, as Meeting Transcriber's settings: the Deepgram key, people and the labels tree. */
export function MeetingsSettings() {
  return (
    <>
      <DeepgramKey />
      <PeopleSettings />
      <LabelsSettings />
    </>
  );
}
