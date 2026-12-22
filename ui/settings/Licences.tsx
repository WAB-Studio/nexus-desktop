import fraunces from "../assets/fonts/Fraunces-OFL.txt?raw";
import inter from "../assets/fonts/Inter-OFL.txt?raw";
import jetBrainsMono from "../assets/fonts/JetBrainsMono-OFL.txt?raw";
import sourceSerif from "../assets/fonts/SourceSerif4-OFL.txt?raw";
import spaceGrotesk from "../assets/fonts/SpaceGrotesk-OFL.txt?raw";
import cedict from "../studyaid/lib/pinyin/NOTICE-CEDICT.txt?raw";
import unicode from "../studyaid/lib/pinyin/LICENSE-UNICODE.txt?raw";
import { Credits, type Credited } from "./Credits";

const font = (name: string, author: string, url: string, text: string): Credited => ({
  name,
  credits: [{ author, licence: "SIL Open Font License 1.1", url }],
  text,
});

/** What Nexus carries under a licence that is not its own and asks to be said. ONNX Runtime's texts are also beside
 * `nexus.exe`, in `licenses/` (`tauri.release.json`). */
const CARRIED: readonly Credited[] = [
  {
    name: "CC-CEDICT",
    credits: [{ author: "MDBG", licence: "CC BY-SA 4.0", url: "https://www.mdbg.net/chinese/dictionary?page=cc-cedict" }],
    text: cedict,
  },
  {
    name: "Unicode CLDR · Unihan",
    credits: [{ author: "Unicode, Inc.", licence: "Unicode License v3", url: "https://www.unicode.org/license.txt" }],
    text: unicode,
  },
  {
    name: "ONNX Runtime",
    credits: [{ author: "Microsoft Corporation", licence: "MIT", url: "https://github.com/microsoft/onnxruntime/blob/main/LICENSE" }],
  },
  {
    name: "Microsoft Visual C++ Runtime",
    credits: [{ author: "Microsoft Corporation", licence: "Microsoft Visual Studio", url: "https://visualstudio.microsoft.com/license-terms/" }],
  },
  font("Source Serif 4", "The Source Serif 4 Project Authors", "https://github.com/adobe-fonts/source-serif", sourceSerif),
  font("Inter", "The Inter Project Authors", "https://github.com/rsms/inter", inter),
  font("Space Grotesk", "The Space Grotesk Project Authors", "https://github.com/floriankarsten/space-grotesk", spaceGrotesk),
  font("Fraunces", "The Fraunces Project Authors", "https://github.com/undercasetype/Fraunces", fraunces),
  font("JetBrains Mono", "The JetBrains Mono Project Authors", "https://github.com/JetBrains/JetBrainsMono", jetBrainsMono),
];

export default function Licences() {
  return <Credits of={CARRIED} />;
}
