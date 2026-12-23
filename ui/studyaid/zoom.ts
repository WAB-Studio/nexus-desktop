import { useEffect } from "react";
import { onWebZoom, resetWebZoom, stepWebZoom, webZoom, zoomWindow } from "../api/window";

/** One notch of a wheel. A touchpad sends it in pieces. */
const NOTCH = 100;

/** The whole window's zoom, so that the editors still know where the pointer is; its sidebar stays as it was (App.css). */
function show(percent: number) {
  document.documentElement.style.setProperty("--window-zoom", String(percent / 100));
  zoomWindow(percent).catch(() => {});
}

/** RF-63: Ctrl + − 0 and Ctrl+wheel, as in an app's website, while studyAid is on screen. What has a zoom of its own (the
 * map, a diagram, a drawing) takes them first. */
export function useZoom() {
  useEffect(() => {
    let turned = 0;
    let on = true;
    const step = (closer: boolean) => void stepWebZoom("studyaid", closer).catch(() => {});
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.ctrlKey || event.altKey || !["+", "=", "-", "0"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "0") resetWebZoom("studyaid").catch(() => {});
      else step(event.key !== "-");
    };
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented || !event.ctrlKey) return;
      event.preventDefault();
      turned += event.deltaY;
      if (Math.abs(turned) < NOTCH) return;
      step(turned < 0);
      turned = 0;
    };
    webZoom("studyaid").then((percent) => on && show(percent), () => {});
    const stop = onWebZoom((module, percent) => on && module === "studyaid" && show(percent));
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      on = false;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      stop.then((unlisten) => unlisten());
      show(100);
    };
  }, []);
}
