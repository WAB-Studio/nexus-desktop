// Records tabs for Nexus (RF-75): each tab's stream plays on to the speakers (capturing a tab mutes it) and goes, as
// 16 kHz mono 16-bit samples, to Nexus's loopback socket. One socket per tab: each is its own meeting.

const NEXUS = "ws://127.0.0.1:47616";
const captures = new Map();

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.target !== "offscreen") return;
  if (message.type === "list") reply([...captures.keys()]);
  if (message.type === "start") start(message).catch(() => tell(message.tabId, "failed"));
  if (message.type === "stop") stop(message.tabId);
});

const tell = (tabId, state) => chrome.runtime.sendMessage({ target: "background", tabId, state }).catch(() => {});

async function start({ tabId, streamId, title, url }) {
  const media = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
  });
  const speakers = new AudioContext();
  speakers.createMediaStreamSource(media).connect(speakers.destination);
  const recorder = new AudioContext({ sampleRate: 16000 });
  const capture = { media, speakers, recorder, socket: null, open: false };
  captures.set(tabId, capture);
  // The tab closed or navigated away from what was captured.
  media.getAudioTracks()[0].onended = () => stop(tabId);

  await recorder.audioWorklet.addModule("pcm.js");
  // Stopped meanwhile.
  if (captures.get(tabId) !== capture) return;
  // One input, mixed down to mono; no output, so nothing plays twice.
  const pcm = new AudioWorkletNode(recorder, "pcm", {
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: "explicit",
    channelInterpretation: "speakers",
  });
  recorder.createMediaStreamSource(media).connect(pcm);

  const socket = new WebSocket(NEXUS);
  capture.socket = socket;
  socket.onopen = () => socket.send(JSON.stringify({ title, url }));
  // Nexus started the meeting: the samples go from now on.
  socket.onmessage = () => {
    capture.open = true;
    tell(tabId, "recording");
  };
  // Nexus stopped the meeting, refused it or isn't running.
  socket.onclose = () => stop(tabId);
  pcm.port.onmessage = ({ data }) => capture.open && socket.send(data);
}

function stop(tabId) {
  const capture = captures.get(tabId);
  if (!capture) return;
  captures.delete(tabId);
  capture.media.getTracks().forEach((track) => track.stop());
  capture.speakers.close();
  capture.recorder.close();
  capture.socket?.close();
  tell(tabId, capture.open ? "stopped" : "failed");
}
