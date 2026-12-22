import { CaptureUpdateAction, Excalidraw, languages, MainMenu } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawProps, UIOptions } from "@excalidraw/excalidraw/types";
import { createRoot, type Root } from "react-dom/client";
import { Echo } from "../code/echo";
import type { CanvasProps } from "./Canvas";
import { read, versionOf, write } from "./scene";

/** Nothing that leaves the app: files, and with the props below, the web. */
const NO_WAY_OUT: UIOptions = {
  canvasActions: { loadScene: false, saveToActiveFile: false, saveAsImage: false, export: false, toggleTheme: false },
};

/** Keys Excalidraw has no option to turn off: save, open, a link, export as an image, its palette. */
const leads = ({ key, ctrlKey, metaKey, shiftKey }: KeyboardEvent) =>
  (ctrlKey || metaKey) && (["s", "o", "k", "p"].includes(key.toLowerCase()) || (shiftKey && key.toLowerCase() === "e"));

/** The live half of a `Canvas`: Excalidraw in a React root of its own. In the screen's, hiding the screen would empty it:
 * it throws its drawing away when React undoes its effects. */
export class Sheet {
  private readonly root: Root;
  private api: ExcalidrawImperativeAPI | null = null;
  private loaded = false;
  /** The drawing as last given or told. */
  private scene: string;
  private readonly echo: Echo;
  private version: string | null = null;

  constructor(
    private readonly host: HTMLElement,
    /** `menu`: the name of Excalidraw's menu, which it leaves without one. */
    private readonly props: () => CanvasProps & { menu: string },
    /** The drawing is on the canvas: from here on one can add to it. */
    private readonly onLoad: (api: ExcalidrawImperativeAPI) => void,
    onError: (error: unknown) => void,
  ) {
    this.scene = props().scene;
    this.echo = new Echo(this.scene);
    // One that can't be read is the screen's to say.
    read(this.scene);
    this.root = createRoot(host, { onUncaughtError: onError });
    host.addEventListener(
      "keydown",
      (event) => {
        if (!leads(event)) return;
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true },
    );
  }

  private readonly onChange: ExcalidrawProps["onChange"] = (elements, { cursorButton }, files) => {
    // It comes back without it when the canvas gets narrow or wide.
    this.host.querySelector(".main-menu-trigger")?.setAttribute("aria-label", this.props().menu);
    if (!this.loaded) {
      this.loaded = true;
      this.onLoad(this.api!);
    }
    // In the middle of a stroke or a drag there is nothing to keep yet.
    if (cursorButton !== "down") this.tell(elements, files);
  };

  private tell(elements: Parameters<typeof write>[0], files: BinaryFiles) {
    const version = versionOf(elements, files);
    if (version === this.version) return;
    const given = this.version === null;
    this.version = version;
    if (given) return;
    this.scene = write(elements, files);
    this.echo.tell(this.scene);
    this.props().onChange?.(this.scene);
  }

  private readonly initial = () => ({ ...read(this.scene), scrollToContent: true });

  private readonly onApi = (api: ExcalidrawImperativeAPI) => void (this.api = api);

  render() {
    const { label, scene, readOnly, language } = this.props();
    this.root.render(
      <div className="canvas-sheet" role="group" aria-label={label}>
        <Excalidraw
          theme={matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}
          langCode={languages.find(({ code }) => code.split("-")[0] === language)?.code}
          initialData={this.initial}
          excalidrawAPI={this.onApi}
          viewModeEnabled={!!readOnly}
          onChange={this.onChange}
          UIOptions={NO_WAY_OUT}
          aiEnabled={false}
          validateEmbeddable={false}
          onLinkOpen={(_element, event) => event.preventDefault()}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.Help />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </MainMenu>
        </Excalidraw>
      </div>,
    );
    if (this.echo.isNews(scene, this.scene)) this.replace(scene);
  }

  private replace(scene: string) {
    this.scene = scene;
    if (!this.api || !this.loaded) return;
    const { elements, files } = read(scene);
    this.version = null;
    this.api.addFiles(Object.values(files));
    this.api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }

  /** The screen hides or goes, maybe in the middle of a stroke. A dialog or a menu of Excalidraw is over the whole page,
   * and would stay there. */
  rest() {
    if (!this.api || !this.loaded) return;
    this.tell(this.api.getSceneElementsIncludingDeleted(), this.api.getFiles());
    const closed: Partial<AppState> = { openDialog: null, openMenu: null, openPopup: null, contextMenu: null };
    this.api.updateScene({ appState: closed as AppState, captureUpdate: CaptureUpdateAction.NEVER });
  }

  dispose() {
    this.root.unmount();
  }
}
