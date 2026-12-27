// Clicking the toolbar icon opens the app page (or brings it back to the front).
chrome.action.onClicked.addListener(async (tab) => {
  const url = chrome.runtime.getURL('app.html');
  const [open] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
    return;
  }
  // Pass along the product page the person was looking at, if there is one.
  // (Chrome only shares the address of the stores this extension has access to.)
  const from = /^https:/.test(tab?.url) ? '#' + encodeURIComponent(tab.url) : '';
  await chrome.tabs.create({ url: url + from });
});
