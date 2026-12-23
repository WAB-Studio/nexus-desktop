import imageIcon from "@fluentui/svg-icons/icons/image_add_20_regular.svg?raw";
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ImageInput } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import i18n from "../i18n";
import { shrinkImage } from "../lib/images";
import "./CapturePicker.css";

/** The longest side one is sent with: a program's panels can still be read. */
const CAPTURE_SIDE = 2000;

/** A capture as it is sent. */
export const captureOf = (file: Blob): Promise<ImageInput> =>
  shrinkImage(file, CAPTURE_SIDE).catch(() => {
    throw new Error(i18n.t("errors.imageUnreadable", { ns: "common" }));
  });

const imageIn = (files: FileList) => [...files].find(({ type }) => type.startsWith("image/"));

/** A capture of work done in another program, chosen, pasted or dropped. `replace`: one was sent already. `children`: how
 * the last one is going. */
export function CapturePicker(props: { busy: boolean; replace: boolean; onFile: (file: File) => void; children?: ReactNode }) {
  const { busy, onFile } = props;
  const { t } = useTranslation("exercise");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (event: ClipboardEvent | DragEvent, files: FileList) => {
    if (!files.length) return;
    // Also one it doesn't take: the page would open the file.
    event.preventDefault();
    const file = imageIn(files);
    if (file && !busy) onFile(file);
  };
  return (
    <div
      className="capture-picker"
      data-over={over || undefined}
      // A click on it is enough to paste.
      tabIndex={-1}
      onPaste={(event) => take(event, event.clipboardData.files)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(!busy);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        setOver(false);
        take(event, event.dataTransfer.files);
      }}
    >
      <Button className="button button-small" pending={busy} onClick={() => input.current!.click()}>
        <Icon svg={imageIcon} />
        {t(props.replace ? "work.image.replace" : "work.image.choose")}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={({ target }) => {
          const file = imageIn(target.files!);
          if (file) onFile(file);
          target.value = "";
        }}
      />
      <span role="status" className="capture-note">
        {props.children || t("work.image.paste")}
      </span>
    </div>
  );
}
