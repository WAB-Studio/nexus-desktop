/** Says `text` with one of Windows' own voices, what is left when the app's cannot. `false`, and nothing is said, without
 * one for the language: another would read it with its own sounds. `anyVoice`, that is better than nothing. */
export function saySystem(text: string, language: string, { rate = 1, anyVoice = false } = {}): boolean {
  if (typeof speechSynthesis === "undefined") return false;
  const voices = speechSynthesis.getVoices();
  const voice =
    voices.find(({ lang }) => lang === language) ?? voices.find(({ lang }) => lang.startsWith(language.split("-")[0])) ?? null;
  // The list is empty until the browser has read it: then the language alone picks one.
  if (!voice && voices.length && !anyVoice) return false;
  const speech = new SpeechSynthesisUtterance(text);
  Object.assign(speech, { lang: language, voice, rate });
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
  return true;
}
