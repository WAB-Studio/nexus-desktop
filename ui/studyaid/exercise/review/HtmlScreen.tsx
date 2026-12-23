import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MAX_IMAGE_BYTES, type ImageInput } from "studyaid-client/api";
import { base64 } from "../../../common/useAttachment";
import { useLatest } from "../../lib/useLatest";
import "./review.css";

/** A phone's. */
const WIDTH = 390;
/** Until its own is known. */
const HEIGHT = 844;

/** A screen as it was laid out. */
export interface Laid {
  document: Document;
  height: number;
}

/** A screen the server wrote: a page with nothing of the web in it, that runs no scripts and takes no clicks, as tall as
 * its content. The children are over it, in its own coordinates. */
export function HtmlScreen({ html, onLaid, children }: { html: string; onLaid?: (laid: Laid) => void; children?: ReactNode }) {
  const { t } = useTranslation("catalog");
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(HEIGHT);
  const latest = useLatest(onLaid);
  const lay = () => {
    const page = frame.current?.contentDocument;
    // While its tab is hidden it has no size.
    if (!page?.body || !frame.current!.clientWidth) return;
    const height = page.documentElement.scrollHeight;
    setHeight(height);
    latest.current?.({ document: page, height });
  };
  const laying = useLatest(lay);
  useEffect(() => {
    const shown = new ResizeObserver(() => laying.current());
    shown.observe(frame.current!);
    return () => shown.disconnect();
  }, [laying]);
  return (
    <div className="screen">
      {/* `allow-same-origin` alone: its elements can be read from here, and it can run nothing. */}
      <iframe
        ref={frame}
        title={t("uiLabels.screen")}
        sandbox="allow-same-origin"
        tabIndex={-1}
        srcDoc={html}
        width={WIDTH}
        height={height}
        onLoad={lay}
      />
      {children}
    </div>
  );
}

/** A picture of it, drawn through an SVG; none over what a message takes. */
export async function pictureOf({ document: page, height }: Laid): Promise<ImageInput | undefined> {
  const html = new XMLSerializer().serializeToString(page.documentElement);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`,
  )}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const ink = canvas.getContext("2d")!;
  // A page is white where nothing is drawn.
  ink.fillStyle = "white";
  ink.fillRect(0, 0, WIDTH, height);
  ink.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob && blob.size <= MAX_IMAGE_BYTES ? { mediaType: "image/png", base64: await base64(blob) } : undefined;
}
