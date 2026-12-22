import { useState, type DragEvent } from "react";
import { MAX_DOCUMENT_BYTES, type DocumentInput } from "studyaid-client/api";
import { base64 } from "../../common/useAttachment";

/** The PDF that goes with the next message (a CV, a programme), chosen or dropped anywhere on `drop`'s element. `off`: not
 * now. `problem` is a key of `curriculumAgent.attach`. */
export function usePdf(off: boolean) {
  const [pdf, setPdf] = useState<DocumentInput | null>(null);
  const [problem, setProblem] = useState<"notPdf" | "tooLarge" | null>(null);
  const [dragging, setDragging] = useState(false);

  const attach = async (file: File | undefined) => {
    setProblem(null);
    if (!file) return;
    if (file.type !== "application/pdf") return setProblem("notPdf");
    if (file.size > MAX_DOCUMENT_BYTES) return setProblem("tooLarge");
    setPdf({ name: file.name, mediaType: file.type, base64: await base64(file) });
  };
  const takes = (event: DragEvent) => !off && event.dataTransfer.types.includes("Files");
  const drop = {
    onDragEnter: (event: DragEvent) => {
      if (!takes(event)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!takes(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (event: DragEvent) => {
      // Onto a child is still over it.
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      // Also when it takes none: the page would open the file.
      event.preventDefault();
      setDragging(false);
      if (!off) void attach(event.dataTransfer.files[0]);
    },
  };
  return { pdf, attach, clear: () => setPdf(null), problem, dragging, drop };
}
