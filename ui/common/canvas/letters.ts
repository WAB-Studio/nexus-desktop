declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}

/** Excalidraw writes a CDN after the place of each of its fonts. */
const CDN = /, url\(https:[^)]*\)( format\('\w+'\))?/;
/** Its Chinese one, 13 MB, is not here: Windows' own instead. */
const CHINESE = { family: "Xiaolai", source: 'local("Microsoft YaHei")' };

class OwnFontFace extends FontFace {
  constructor(family: string, source: string | BufferSource, descriptors?: FontFaceDescriptors) {
    const own = typeof source === "string" ? source.replace(CDN, "") : source;
    super(family, family === CHINESE.family ? CHINESE.source : own, descriptors);
  }
}

/** Before Excalidraw loads: the letters it draws with come from where the app is served (`ui/public/excalidraw`), never from
 * the web. */
export function keepLettersIn() {
  window.EXCALIDRAW_ASSET_PATH = `${import.meta.env.BASE_URL}excalidraw/`;
  window.FontFace = OwnFontFace;
}
