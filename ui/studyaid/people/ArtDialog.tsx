import uploadIcon from "@fluentui/svg-icons/icons/arrow_upload_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/stop_16_filled.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_ART_REQUEST, type Art, type ArtSlot } from "studyaid-client/community";
import type { FlowArgs } from "studyaid-client/flows";
import { flowValue, stopFlow, watchedValue, type FlowInfo } from "../../api/studyaid";
import { Button, Saving } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { useKept } from "../../common/kept";
import { TextField } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import { useRunningFlows } from "../data/live";
import { Cover, type CoverOf } from "./Art";
import { cropImage } from "./cropImage";
import { useMyChange } from "./useCommunity";

/** What they asked for and, once it is drawn, its answer: it cost their Claude, so it waits here until they decide. */
interface Draft {
  request: string;
  svg?: string;
}

/** The drawing of a slot. It goes on with the dialog closed, and is found again. */
function useDrawing(slot: ArtSlot) {
  const [draft, setDraft] = useKept<Draft | null>(`studyaid.art.${slot}`);
  // A flow that is stopped ends as one that failed.
  const [stopped, setStopped] = useState(false);
  const draw = useMutation({
    mutationFn: ({ flow, request }: { flow?: string; request: string }) =>
      flow ? watchedValue<"draw-art">(flow) : flowValue("draw-art", { slot, request }),
    onSuccess: ({ svg }, { request }) => setDraft({ request, svg }),
    meta: { inlineError: true },
  });
  const running = useRunningFlows().find(
    (info): info is FlowInfo<"draw-art"> => info.flow === "draw-art" && (info.args as FlowArgs<"draw-art">).slot === slot,
  );
  const { isIdle, mutate } = draw;
  useEffect(() => {
    if (running && isIdle) mutate({ request: running.args.request, flow: running.id });
  }, [running, isIdle, mutate]);
  return {
    draft,
    setDraft,
    drawing: draw.isPending,
    /** What it draws, while it does. */
    request: draw.isPending ? draw.variables.request : draft?.request,
    error: stopped ? null : draw.error,
    start: (request: string) => {
      setStopped(false);
      mutate({ request });
    },
    stop:
      running &&
      (() => {
        setStopped(true);
        // One that just ended has nothing to stop.
        stopFlow(running.id).catch(() => {});
      }),
  };
}

/** Changes the avatar or the banner: drawn by their Claude or from an image, seen in its place before it is used. */
export function ArtDialog({ slot, of, onClose }: { slot: ArtSlot; of: CoverOf; onClose: () => void }) {
  const { t } = useTranslation("community");
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const { draft, setDraft, drawing, error, start, stop, ...drawn } = useDrawing(slot);
  const crop = useMutation({ mutationFn: (image: File) => cropImage(slot, image), meta: { inlineError: true } });
  const save = useMyChange((art: Art | null) => api.setArt(slot, art), {
    inline: true,
    onDone: () => {
      setDraft(null);
      onClose();
    },
  });
  const request = drawn.request ?? "";
  const proposal: Art | undefined = crop.data ?? (draft?.svg ? { kind: "svg", svg: draft.svg } : undefined);
  const busy = drawing || crop.isPending || save.isPending;
  const wrong = error ?? crop.error ?? save.error;
  const draw = () => {
    crop.reset();
    save.reset();
    start(request.trim());
  };
  const discard = () => {
    crop.reset();
    save.reset();
    // What was asked stays, to change it.
    setDraft(draft && { request: draft.request });
  };
  return (
    <Dialog
      size="wide"
      title={t(`art.${slot}`)}
      onClose={onClose}
      actions={
        proposal &&
        !drawing && (
          <>
            <Button className="button" disabled={busy} onClick={discard}>
              {t("art.discard")}
            </Button>
            <Button className="button button-primary" disabled={busy} pending={save.isPending} onClick={() => save.mutate(proposal)}>
              {t("art.use")}
            </Button>
          </>
        )
      }
    >
      <form
        className="people-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (request.trim() && !busy) draw();
        }}
      >
        <div className="profile">
          <Cover of={proposal ? { ...of, [slot]: proposal } : of} busy={drawing ? slot : undefined} />
        </div>
        <div className="people-field">
          <label htmlFor={id}>{t("art.request")}</label>
          <TextField
            id={id}
            maxLength={MAX_ART_REQUEST}
            readOnly={drawing}
            value={request}
            onChange={(event) => setDraft({ ...draft, request: event.target.value })}
          />
        </div>
        {wrong && <ActionError>{wrong.message}</ActionError>}
        <div className="art-ways">
          {drawing ? (
            <>
              <Button className="button" disabled={!stop} onClick={stop}>
                <Icon svg={stopIcon} small className="art-stop" />
                {t("art.stop")}
              </Button>
              <Saving>{t("art.drawing")}</Saving>
            </>
          ) : (
            <>
              <Button type="submit" className={proposal ? "button" : "button button-primary"} disabled={busy || !request.trim()}>
                {t(draft?.svg && !crop.data ? "art.another" : "art.draw")}
              </Button>
              <Button className="button" disabled={busy} pending={crop.isPending} onClick={() => file.current!.click()}>
                {!crop.isPending && <Icon svg={uploadIcon} />}
                {t("art.upload")}
              </Button>
              {of[slot] && !proposal && (
                <Button className="button art-remove" disabled={busy} pending={save.isPending} onClick={() => save.mutate(null)}>
                  {t("art.remove")}
                </Button>
              )}
            </>
          )}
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
        </div>
      </form>
    </Dialog>
  );
}
