// Web Agent Assistant - Content Script
// Handles page analysis and agent interactions

(function() {
  'use strict';

  console.log('Web Agent Assistant: Content script loaded');

  // Store the current SAM extraction
  let currentSAM = null;
  let isExtracting = false;

  // Listen for messages from sidebar
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Content script received message:', message.action);

    switch (message.action) {
      case 'extractPage':
        handleExtractPage(message.config).then(sendResponse);
        return true; // Async response

      case 'clickElement':
        handleClickElement(message.idx).then(sendResponse);
        return true;

      case 'setInputValue':
        handleSetInputValue(message.idx, message.value).then(sendResponse);
        return true;

      case 'getInputValue':
        handleGetInputValue(message.idx).then(sendResponse);
        return true;

      case 'executeScript':
        handleExecuteScript(message.script).then(sendResponse);
        return true;

      case 'ping':
        sendResponse({ success: true, url: window.location.href });
        return false;

      default:
        sendResponse({ success: false, error: 'Unknown action' });
        return false;
    }
  });

  // Extract page using SAM
  async function handleExtractPage(config = {}) {
    if (isExtracting) {
      return { success: false, error: 'Extraction already in progress' };
    }

    try {
      isExtracting = true;
      console.log('Extracting page with config:', config);

      // Use the global extractSAM function
      if (typeof window.extractSAM !== 'function') {
        throw new Error('SAM extractor not loaded');
      }

      currentSAM = window.extractSAM(config);

      return {
        success: true,
        sam: {
          text: currentSAM.text,
          json: currentSAM.json,
          config: currentSAM.config
        },
        url: window.location.href,
        title: document.title
      };

    } catch (error) {
      console.error('Extract page error:', error);
      return {
        success: false,
        error: error.message,
        stack: error.stack
      };
    } finally {
      isExtracting = false;
    }
  }

  // Click an element by index
  async function handleClickElement(idx) {
    try {
      if (!currentSAM) {
        throw new Error('No SAM extraction available. Extract page first.');
      }

      const result = currentSAM.click(idx);
      
      if (result) {
        return {
          success: true,
          message: `Clicked element ${idx}`,
          element: currentSAM.json.nodes[idx]?.label || 'Unknown'
        };
      } else {
        throw new Error(`Element ${idx} not found or not clickable`);
      }

    } catch (error) {
      console.error('Click element error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Set input value by index
  async function handleSetInputValue(idx, value) {
    try {
      if (!currentSAM) {
        throw new Error('No SAM extraction available. Extract page first.');
      }

      const result = currentSAM.setValue(idx, value);
      
      if (result) {
        return {
          success: true,
          message: `Set value of element ${idx} to "${value}"`,
          element: currentSAM.json.nodes[idx]?.label || 'Unknown'
        };
      } else {
        throw new Error(`Element ${idx} not found or not an input`);
      }

    } catch (error) {
      console.error('Set input value error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Get input value by index
  async function handleGetInputValue(idx) {
    try {
      if (!currentSAM) {
        throw new Error('No SAM extraction available. Extract page first.');
      }

      const value = currentSAM.getValue(idx);
      
      if (value !== null) {
        return {
          success: true,
          value: value,
          element: currentSAM.json.nodes[idx]?.label || 'Unknown'
        };
      } else {
        throw new Error(`Element ${idx} not found or not an input`);
      }

    } catch (error) {
      console.error('Get input value error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Execute arbitrary script in page context
  async function handleExecuteScript(script) {
    try {
      const result = eval(script);
      return {
        success: true,
        result: result
      };
    } catch (error) {
      console.error('Execute script error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Notify sidebar that content script is ready
  browser.runtime.sendMessage({
    action: 'contentScriptReady',
    url: window.location.href
  }).catch(err => {
    // Sidebar might not be open yet, ignore error
    console.log('Could not notify sidebar (might not be open):', err.message);
  });

})();
