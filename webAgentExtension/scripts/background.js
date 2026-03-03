// Web Agent Assistant - Background Script
console.log('Web Agent Assistant: Background script loaded');

// Keep track of active tabs
const activeTabs = new Map();

// Listen for messages from sidebar and content scripts
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('Background received message:', message.action);

  if (message.action === 'contentScriptReady') {
    // Content script is ready on this tab
    if (sender.tab) {
      activeTabs.set(sender.tab.id, {
        url: message.url,
        ready: true
      });
    }
  }

  // Forward messages between sidebar and content scripts
  return false;
});

// Clean up when tabs are closed
browser.tabs.onRemoved.addListener((tabId) => {
  activeTabs.delete(tabId);
});

// Update tab info when URL changes
browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    activeTabs.set(tabId, {
      url: changeInfo.url,
      ready: false
    });
  }
});
