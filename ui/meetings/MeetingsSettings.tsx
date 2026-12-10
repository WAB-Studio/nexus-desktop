import { DeepgramKey } from "../settings/DeepgramKey";
import { LabelsSettings } from "./LabelsSettings";
import { PeopleSettings } from "./PeopleSettings";
import { TypesSettings } from "./TypesSettings";

/** Settings › Meetings, as Meeting Transcriber's settings: the Deepgram key, people, the labels tree and the types. */
export function MeetingsSettings() {
  return (
    <>
      <DeepgramKey />
      <PeopleSettings />
      <LabelsSettings />
      <TypesSettings />
    </>
  );
}
