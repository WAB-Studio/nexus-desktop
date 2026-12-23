import pdfIcon from "@fluentui/svg-icons/icons/document_pdf_16_regular.svg?raw";
import { memo } from "react";
import type { CurriculumAgentEntry } from "studyaid-client/api";
import { Icon } from "../../common/Icon";
import { Bubble, ChatNote } from "../chat/Chat";
import { StudyMarkdown } from "../common/StudyMarkdown";

/** What was said, with what the app did in between. */
export const Conversation = memo(function Conversation({ entries }: { entries: CurriculumAgentEntry[] }) {
  return entries.map(({ ts, role, text, attachments }, i) => {
    const key = `${ts}-${i}`;
    if (role === "app") return <ChatNote key={key}>{text}</ChatNote>;
    if (role === "student") return <Message key={key} text={text} documents={attachments} />;
    return (
      <Bubble key={key} from="agent">
        <StudyMarkdown text={text} />
      </Bubble>
    );
  });
});

/** What the student sent, with the names of its documents. */
export function Message({ text, documents, live }: { text: string; documents?: string[]; live?: boolean }) {
  return (
    <Bubble from="student" live={live}>
      {documents?.map((name) => (
        <span key={name} className="designer-document">
          <Icon svg={pdfIcon} small />
          {name}
        </span>
      ))}
      {text}
    </Bubble>
  );
}
