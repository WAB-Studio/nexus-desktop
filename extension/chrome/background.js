// Nexus's tab recorder (RF-75). The toolbar icon starts or stops recording its tab; the offscreen document
// captures it, keeps it audible and streams it to Nexus. The offscreen document knows what records: this worker
// can be stopped by Chrome at any time and keeps nothing.

const TITLES = {
  recording: "Recording this tab in Nexus",
  stopped: "Record this tab in Nexus",
  failed: "Nexus didn't take the tab: is it open, with Meetings on?",
};
const BADGES = { recording: "REC", stopped: "", failed: "!" };

// To the offscreen document; one that isn't there or doesn't answer is nothing to tell.
const toOffscreen = (message) => chrome.runtime.sendMessage({ target: "offscreen", ...message }).catch(() => null);

async function offscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen
    .createDocument({ url: "offscreen.html", reasons: ["USER_MEDIA"], justification: "Records a tab for Nexus" })
    // Two clicks at once: the other one created it.
    .catch(() => {});
}

chrome.action.onClicked.addListener(async (tab) => {
  await offscreen();
  const recording = (await toOffscreen({ type: "list" })) ?? [];
  if (recording.includes(tab.id)) return toOffscreen({ type: "stop", tabId: tab.id });
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  toOffscreen({ type: "start", tabId: tab.id, streamId, title: tab.title ?? "", url: tab.url ?? "" });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if (await chrome.offscreen.hasDocument()) toOffscreen({ type: "stop", tabId });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.target !== "background") return;
  const { tabId, state } = message;
  // The tab may be gone already: nothing to show it on.
  const ignore = () => {};
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#c5221f" }).catch(ignore);
  chrome.action.setBadgeText({ tabId, text: BADGES[state] }).catch(ignore);
  chrome.action.setTitle({ tabId, title: TITLES[state] }).catch(ignore);
});
