// IGA 订场助手 — background service worker (minimal).
// Toolbar icon behavior:
//  - If the active tab already has the panel (any activitymessenger.com/org/*
//    page), tell the content script to toggle it.
//  - Otherwise, open the booking page in a new tab and ask the content
//    script to open the panel once the page has loaded.
// All booking logic lives in the content script (api.js + content.js),
// inside the page's own session.
const BOOKING_URL = "https://activitymessenger.com/org/2904/package/2452";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || tab.id === undefined) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "IGA_TOGGLE_PANEL" });
    return; // panel toggled on the current page — done
  } catch (e) {
    // Content script is not present on this page — fall through and
    // navigate to the booking page instead.
  }
  const newTab = await chrome.tabs.create({ url: BOOKING_URL });
  if (!newTab || newTab.id === undefined) return;
  const tabId = newTab.id;
  const onUpdated = async (id, info) => {
    if (id !== tabId || info.status !== "complete") return;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    try {
      await chrome.tabs.sendMessage(tabId, { type: "IGA_OPEN_PANEL" });
    } catch (e) {
      // Page loaded without the content script (unexpected) — nothing to do.
    }
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
  // Best-effort cleanup if the page somehow never finishes loading.
  setTimeout(() => chrome.tabs.onUpdated.removeListener(onUpdated), 30000);
});
