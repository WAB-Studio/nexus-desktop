import uploadIcon from "@fluentui/svg-icons/icons/arrow_upload_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/stop_16_filled.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { FlowInfo } from "studyaid-client/flow";
import { MAX_ART_REQUEST, type Art, type ArtSlot, type Drawn } from "studyaid-client/community";
import { Button, Saving } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { keep, useKept } from "../../common/kept";
import { TextField } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import { useConnected } from "../data/connection";
import { startFlow, stopFlow, useRunningFlows, watchedValue } from "../data/flows";
import type { ApiError } from "../data/server";
import { Cover, type CoverOf } from "./Art";
import { cropImage } from "./cropImage";
import { useMyChange } from "./useCommunity";

/** Where what they wrote is kept until they decide: a drawing that fails is asked again as it was written. */
const asking = (slot: ArtSlot) => `studyaid.draw.${slot}`;

/** The avatar and the banner being drawn now, whatever shows. */
export const useDrawings = () => useRunningFlows().filter((info): info is FlowInfo<"draw-art"> => info.flow === "draw-art");

/** What the student stopped, which ends as one that was cut. */
const stopped = new Set<ArtSlot>();

/** Asks their Claude for a drawing and goes on: the server keeps it, and its news says that it is there or why it is not. */
const draw = async (args: FlowInfo<"draw-art">["args"]) => {
  stopped.delete(args.slot);
  const { id } = await startFlow("draw-art", args);
  void watchedValue(id).catch(({ message, status }: ApiError) => {
    // Its news do not say that it was cut (the PC slept, the server started again).
    if (status === 410 && !stopped.has(args.slot)) toast.error(message);
  });
};

/** Changes the avatar or the banner: drawn by their Claude, anew or from the one they have, or from an image; seen in its
 * place before it is used. `drawn`: what waits for them to decide. */
export function ArtDialog({ slot, of, drawn, onClose }: { slot: ArtSlot; of: CoverOf; drawn: Drawn | null; onClose: () => void }) {
  const { t } = useTranslation("community");
  const file = useRef<HTMLInputElement>(null);
  const running = useDrawings().find(({ args }) => args.slot === slot);
  const crop = useMutation({ mutationFn: (image: File) => cropImage(slot, image), meta: { inlineError: true } });
  const save = useMyChange((art: Art | null) => api.setArt(slot, art), {
    inline: true,
    onDone: () => {
      keep(asking(slot), "");
      onClose();
    },
  });
  const discard = useMyChange(() => api.discardDrawn(slot), { inline: true });
  const start = useMutation({ mutationFn: draw, onSuccess: onClose, meta: { inlineError: true } });
  const proposal: Art | undefined = crop.data ?? (drawn ? { kind: "svg", svg: drawn.svg } : undefined);
  const connected = useConnected();
  const busy = !connected || running !== undefined || [crop, save, discard, start].some(({ isPending }) => isPending);
  const wrong = start.error ?? crop.error ?? save.error ?? discard.error;
  // A photo is not something their Claude can change.
  const changes = !crop.data && (proposal ?? of[slot])?.kind === "svg";
  return (
    <Dialog
      size="wide"
      title={t(`art.${slot}`)}
      onClose={onClose}
      actions={
        proposal &&
        !running && (
          <>
            <Button className="button" disabled={busy} pending={discard.isPending} onClick={() => (crop.data ? crop.reset() : discard.mutate())}>
              {t("art.discard")}
            </Button>
            <Button className="button button-primary" disabled={busy} pending={save.isPending} onClick={() => save.mutate(proposal)}>
              {t("art.use")}
            </Button>
          </>
        )
      }
    >
      <div className="profile art-shown">
        <Cover of={proposal ? { ...of, [slot]: proposal } : of} busy={running && [slot]} />
      </div>
      <Ask
        // Another drawing, another request.
        key={drawn?.svg}
        slot={slot}
        asked={drawn?.request}
        running={running}
        changes={changes}
        primary={!proposal}
        disabled={busy}
        onAsk={(request, change) => {
          crop.reset();
          start.mutate({ slot, request, change });
        }}
      >
        <Button className="button" disabled={busy} pending={crop.isPending} onClick={() => file.current!.click()}>
          {!crop.isPending && <Icon svg={uploadIcon} />}
          {t("art.upload")}
        </Button>
        {of[slot] && !proposal && (
          <Button className="button art-remove" disabled={busy} pending={save.isPending} onClick={() => save.mutate(null)}>
            {t("art.remove")}
          </Button>
        )}
      </Ask>
      {wrong && <ActionError>{wrong.message}</ActionError>}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={({ target }) => {
          const image = target.files?.[0];
          if (image) crop.mutate(image);
          target.value = "";
        }}
      />
    </Dialog>
  );
}

interface AskProps {
  slot: ArtSlot;
  /** What they asked for the drawing that waits. */
  asked?: string;
  running?: FlowInfo<"draw-art">;
  /** There is a drawing to change. */
  changes: boolean;
  primary: boolean;
  disabled: boolean;
  onAsk: (request: string, change: boolean) => void;
  children: ReactNode;
}

/** What to draw, or what to change in the drawing they have. */
function Ask({ slot, asked, running, changes, primary, disabled, onAsk, children }: AskProps) {
  const { t } = useTranslation("community");
  const id = useId();
  const [written, setWritten] = useKept<string>(asking(slot));
  const [request, setRequest] = useState(written === asked ? "" : (written ?? ""));
  const ask = (change: boolean) => {
    if (request.trim() && !disabled) onAsk(request.trim(), change);
  };
  return (
    <form
      className="people-form"
      onSubmit={(event) => {
        event.preventDefault();
        ask(changes);
      }}
    >
      <div className="people-field">
        <label htmlFor={id}>{t(changes ? "art.changeRequest" : "art.request")}</label>
        <TextField
          id={id}
          maxLength={MAX_ART_REQUEST}
          readOnly={running !== undefined}
          value={running?.args.request ?? request}
          onChange={(event) => {
            setRequest(event.target.value);
            setWritten(event.target.value.trim());
          }}
        />
      </div>
      <div className="art-ways">
        {running ? (
          <>
            {/* One that just ended has nothing to stop. */}
            <Button className="button" onClick={() => {
                stopped.add(slot);
                void stopFlow(running.id).catch(() => {});
              }}>
              <Icon svg={stopIcon} small className="art-stop" />
              {t("art.stop")}
            </Button>
            <Saving>{t("art.drawing")}</Saving>
          </>
        ) : (
          <>
            <Button type="submit" className={primary ? "button button-primary" : "button"} disabled={disabled || !request.trim()}>
              {t(changes ? "art.change" : "art.draw")}
            </Button>
            {changes && (
              <Button className="button" disabled={disabled || !request.trim()} onClick={() => ask(false)}>
                {t("art.another")}
              </Button>
            )}
            {children}
          </>
        )}
      </div>
    </form>
  );
}
