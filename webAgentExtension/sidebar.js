// Web Agent Assistant - Sidebar Interface

class WebAgentAssistant {
  constructor() {
    this.currentTab = null;
    this.currentSAM = null;
    this.isExecuting = false;
    this.extractionMode = 'balanced';
    this.logs = [];

    this.init();
  }

  async init() {
    this.bindEvents();
    this.loadSettings();
    this.getCurrentTab();
    this.log('Web Agent Assistant initialized');
  }

  bindEvents() {
    // Mode selector
    document.querySelectorAll('.mode-option').forEach(el => {
      el.addEventListener('click', () => this.selectMode(el.dataset.mode));
    });

    // Main buttons
    document.getElementById('extractBtn').addEventListener('click', () => this.extractPage());
    document.getElementById('refreshPageBtn').addEventListener('click', () => this.refreshPage());
    document.getElementById('executeBtn').addEventListener('click', () => this.executeAgent());
    document.getElementById('stopBtn').addEventListener('click', () => this.stopExecution());

    // Quick actions
    document.getElementById('clickElBtn').addEventListener('click', () => this.quickClick());
    document.getElementById('getValueBtn').addEventListener('click', () => this.quickGetValue());
    document.getElementById('setValueBtn').addEventListener('click', () => this.quickSetValue());

    // Copy buttons
    document.getElementById('copyTextBtn').addEventListener('click', () => this.copySAMText());
    document.getElementById('copyJsonBtn').addEventListener('click', () => this.copySAMJson());
    
    // Clear logs
    document.getElementById('clearLogsBtn').addEventListener('click', () => this.clearLogs());

    // Tabs
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => this.switchTab(tab.dataset.tab));
    });

    // Accordion
    document.getElementById('actionsHeader').addEventListener('click', () => {
      this.toggleAccordion('actions');
    });

    // Auto-save settings
    ['apiEndpoint', 'apiKey'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => this.saveSettings());
    });
  }

  selectMode(mode) {
    this.extractionMode = mode;
    
    // Update UI
    document.querySelectorAll('.mode-option').forEach(el => {
      el.classList.toggle('active', el.dataset.mode === mode);
    });
    
    document.getElementById('modeBadge').textContent = mode;
    this.log(`Extraction mode changed to: ${mode}`);
  }

  async getCurrentTab() {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs.length > 0) {
        this.currentTab = tabs[0];
        
        // Check if content script is ready by sending a ping
        try {
          await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
          this.updateStatus('Ready', true);
          this.log(`✓ Connected to: ${this.currentTab.title}`);
        } catch (error) {
          this.updateStatus('Refresh page needed', false);
          this.log(`⚠️ Page loaded before extension. Please refresh the page.`);
        }
      }
    } catch (error) {
      this.logError('Failed to get current tab: ' + error.message);
    }
  }

  async sendMessageToTab(message) {
    if (!this.currentTab) {
      await this.getCurrentTab();
    }

    if (!this.currentTab) {
      throw new Error('No active tab found');
    }

    try {
      return await browser.tabs.sendMessage(this.currentTab.id, message);
    } catch (error) {
      // Check if it's a "receiving end does not exist" error
      if (error.message.includes('Receiving end does not exist')) {
        this.logError('⚠️ Content script not loaded. Please REFRESH the page (F5) and try again.');
        
        // Show a more prominent error
        this.updateStatus('Please refresh page', false);
        
        // Offer to reload the page automatically
        if (confirm('The page needs to be refreshed for the extension to work. Refresh now?')) {
          await browser.tabs.reload(this.currentTab.id);
          this.log('Page reloaded. Please wait a moment and try extracting again.');
          this.updateStatus('Page reloaded - try again', false);
        }
      } else {
        this.logError('Failed to communicate with page: ' + error.message);
      }
      throw error;
    }
  }

  async extractPage() {
    try {
      this.log(`Extracting page in ${this.extractionMode} mode...`);
      this.updateStatus('Extracting...', false);
      
      const btn = document.getElementById('extractBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Extracting...';

      const response = await this.sendMessageToTab({
        action: 'extractPage',
        config: { mode: this.extractionMode }
      });

      if (response.success) {
        this.currentSAM = response.sam;
        
        // Update UI
        document.getElementById('elementCount').textContent = response.sam.json.meta.totalCount;
        document.getElementById('interactiveCount').textContent = response.sam.json.meta.interactiveCount;
        document.getElementById('samOutput').textContent = response.sam.text;
        
        this.updateStatus('Page extracted', true);
        this.log(`✓ Extracted ${response.sam.json.meta.totalCount} elements (${response.sam.json.meta.interactiveCount} interactive)`);
        
        // Switch to SAM tab to show output
        this.switchTab('sam');
      } else {
        throw new Error(response.error || 'Extraction failed');
      }

    } catch (error) {
      this.logError('Extraction failed: ' + error.message);
      this.updateStatus('Extraction failed', false);
    } finally {
      const btn = document.getElementById('extractBtn');
      btn.disabled = false;
      btn.textContent = '📊 Extract Page';
    }
  }

  async refreshPage() {
    try {
      if (!this.currentTab) {
        await this.getCurrentTab();
      }

      this.log('Refreshing page...');
      this.updateStatus('Refreshing...', false);
      
      await browser.tabs.reload(this.currentTab.id);
      
      // Wait a moment for the page to reload
      setTimeout(() => {
        this.log('✓ Page refreshed. Content script should now be loaded.');
        this.updateStatus('Refreshed - try extracting', false);
        this.getCurrentTab(); // Re-check status
      }, 1000);
      
    } catch (error) {
      this.logError('Failed to refresh page: ' + error.message);
    }
  }

  async executeAgent() {
    try {
      if (!this.currentSAM) {
        throw new Error('Please extract the page first');
      }

      const prompt = document.getElementById('agentPrompt').value.trim();
      if (!prompt) {
        throw new Error('Please enter a task description');
      }

      const apiEndpoint = document.getElementById('apiEndpoint').value.trim();
      const apiKey = document.getElementById('apiKey').value.trim();

      if (!apiEndpoint || !apiKey) {
        throw new Error('Please configure API endpoint and key');
      }

      this.isExecuting = true;
      this.updateStatus('Executing agent...', false);
      this.log('Starting agent execution...');
      
      const executeBtn = document.getElementById('executeBtn');
      const stopBtn = document.getElementById('stopBtn');
      executeBtn.disabled = true;
      stopBtn.disabled = false;

      // Switch to output tab
      this.switchTab('output');

      // Build the agent prompt
      const agentPrompt = this.buildAgentPrompt(prompt);
      
      this.log('Calling AI API...');
      
      // Call the AI API
      const response = await this.callAI(apiEndpoint, apiKey, agentPrompt);
      
      // Display the response
      this.displayAgentOutput(response);
      
      // Try to parse and execute any commands from the AI
      await this.parseAndExecuteCommands(response);
      
      this.log('✓ Agent execution completed');
      this.updateStatus('Execution complete', true);

    } catch (error) {
      this.logError('Agent execution failed: ' + error.message);
      this.updateStatus('Execution failed', false);
      this.displayAgentOutput(`Error: ${error.message}`, true);
    } finally {
      this.isExecuting = false;
      document.getElementById('executeBtn').disabled = false;
      document.getElementById('stopBtn').disabled = true;
    }
  }

  buildAgentPrompt(userTask) {
    return `You are a web automation agent. You have access to a webpage represented as a Semantic Affordance Map (SAM).

Current Page SAM:
${this.currentSAM.text}

User Task: ${userTask}

Based on the SAM above, respond with:
1. Your understanding of the task
2. The specific actions you will take (use element indices from the SAM)
3. Commands in this format:
   CLICK(index) - to click an element
   SET(index, "value") - to set an input value
   GET(index) - to get an input value

Example:
To fill a login form, you might respond:
"I will fill the login form:
1. Username field is at index 5
2. Password field is at index 6
3. Submit button is at index 8

Commands:
SET(5, "user@example.com")
SET(6, "password123")
CLICK(8)"

Now respond to the user's task:`;
  }

  async callAI(endpoint, apiKey, prompt) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'system', content: 'You are a helpful web automation assistant.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.1,
        max_tokens: 500
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  displayAgentOutput(text, isError = false) {
    const output = document.getElementById('agentOutput');
    const div = document.createElement('div');
    div.className = 'log-entry';
    if (isError) {
      div.className += ' log-error';
    }
    
    const time = new Date().toLocaleTimeString();
    div.innerHTML = `<span class="log-time">${time}</span><span class="log-message">${this.escapeHtml(text)}</span>`;
    
    output.appendChild(div);
    output.scrollTop = output.scrollHeight;
  }

  async parseAndExecuteCommands(response) {
    // Extract commands from AI response
    const clickPattern = /CLICK\((\d+)\)/g;
    const setPattern = /SET\((\d+),\s*"([^"]+)"\)/g;
    const getPattern = /GET\((\d+)\)/g;

    let match;
    
    // Execute CLICK commands
    while ((match = clickPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      this.log(`Executing: CLICK(${idx})`);
      await this.clickElement(idx);
    }

    // Execute SET commands
    while ((match = setPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      const value = match[2];
      this.log(`Executing: SET(${idx}, "${value}")`);
      await this.setElementValue(idx, value);
    }

    // Execute GET commands
    while ((match = getPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      this.log(`Executing: GET(${idx})`);
      await this.getElementValue(idx);
    }
  }

  async clickElement(idx) {
    try {
      const response = await this.sendMessageToTab({
        action: 'clickElement',
        idx: idx
      });

      if (response.success) {
        this.log(`✓ Clicked: ${response.element}`);
        this.displayAgentOutput(`Clicked element ${idx}: ${response.element}`);
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.logError(`Failed to click element ${idx}: ${error.message}`);
    }
  }

  async setElementValue(idx, value) {
    try {
      const response = await this.sendMessageToTab({
        action: 'setInputValue',
        idx: idx,
        value: value
      });

      if (response.success) {
        this.log(`✓ Set value: ${response.element} = "${value}"`);
        this.displayAgentOutput(`Set element ${idx} (${response.element}) to: ${value}`);
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.logError(`Failed to set value for element ${idx}: ${error.message}`);
    }
  }

  async getElementValue(idx) {
    try {
      const response = await this.sendMessageToTab({
        action: 'getInputValue',
        idx: idx
      });

      if (response.success) {
        this.log(`✓ Got value: ${response.element} = "${response.value}"`);
        this.displayAgentOutput(`Element ${idx} (${response.element}) value: ${response.value}`);
        return response.value;
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.logError(`Failed to get value from element ${idx}: ${error.message}`);
      return null;
    }
  }

  stopExecution() {
    this.isExecuting = false;
    this.log('⏹ Execution stopped by user');
    this.updateStatus('Stopped', false);
    document.getElementById('stopBtn').disabled = true;
  }

  // Quick actions
  async quickClick() {
    const idx = parseInt(document.getElementById('elementIdx').value);
    if (isNaN(idx)) {
      this.logError('Please enter a valid element index');
      return;
    }
    await this.clickElement(idx);
  }

  async quickGetValue() {
    const idx = parseInt(document.getElementById('elementIdx').value);
    if (isNaN(idx)) {
      this.logError('Please enter a valid element index');
      return;
    }
    const value = await this.getElementValue(idx);
    if (value !== null) {
      document.getElementById('elementValue').value = value;
    }
  }

  async quickSetValue() {
    const idx = parseInt(document.getElementById('elementIdx').value);
    const value = document.getElementById('elementValue').value;
    
    if (isNaN(idx)) {
      this.logError('Please enter a valid element index');
      return;
    }
    
    await this.setElementValue(idx, value);
  }

  // Copy SAM data
  copySAMText() {
    if (!this.currentSAM) {
      this.logError('No SAM data to copy. Extract page first.');
      return;
    }
    
    navigator.clipboard.writeText(this.currentSAM.text).then(() => {
      this.log('✓ SAM text copied to clipboard');
    }).catch(err => {
      this.logError('Failed to copy: ' + err.message);
    });
  }

  copySAMJson() {
    if (!this.currentSAM) {
      this.logError('No SAM data to copy. Extract page first.');
      return;
    }
    
    navigator.clipboard.writeText(JSON.stringify(this.currentSAM.json, null, 2)).then(() => {
      this.log('✓ SAM JSON copied to clipboard');
    }).catch(err => {
      this.logError('Failed to copy: ' + err.message);
    });
  }

  // UI helpers
  updateStatus(text, isActive) {
    document.getElementById('statusText').textContent = text;
    document.getElementById('statusDot').classList.toggle('active', isActive);
  }

  switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === tabName);
    });

    // Update tab contents
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });
    
    document.getElementById(tabName + 'Tab').classList.add('active');
  }

  toggleAccordion(name) {
    const content = document.getElementById(name + 'Content');
    const header = document.getElementById(name + 'Header');
    const arrow = header.querySelector('.accordion-arrow');
    
    content.classList.toggle('active');
    arrow.classList.toggle('active');
  }

  log(message) {
    const time = new Date().toLocaleTimeString();
    this.logs.push({ time, message, type: 'info' });
    
    const logsOutput = document.getElementById('logsOutput');
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `<span class="log-time">${time}</span><span class="log-message">${this.escapeHtml(message)}</span>`;
    logsOutput.appendChild(entry);
    logsOutput.scrollTop = logsOutput.scrollHeight;
    
    console.log('[WebAgent]', message);
  }

  logError(message) {
    const time = new Date().toLocaleTimeString();
    this.logs.push({ time, message, type: 'error' });
    
    const logsOutput = document.getElementById('logsOutput');
    const entry = document.createElement('div');
    entry.className = 'log-entry log-error';
    entry.innerHTML = `<span class="log-time">${time}</span><span class="log-message">❌ ${this.escapeHtml(message)}</span>`;
    logsOutput.appendChild(entry);
    logsOutput.scrollTop = logsOutput.scrollHeight;
    
    console.error('[WebAgent]', message);
  }

  clearLogs() {
    this.logs = [];
    document.getElementById('logsOutput').innerHTML = '';
    this.log('Logs cleared');
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // Settings
  saveSettings() {
    const settings = {
      apiEndpoint: document.getElementById('apiEndpoint').value,
      apiKey: document.getElementById('apiKey').value
    };
    
    browser.storage.local.set({ settings }).then(() => {
      this.log('Settings saved');
    }).catch(err => {
      this.logError('Failed to save settings: ' + err.message);
    });
  }

  loadSettings() {
    browser.storage.local.get('settings').then(result => {
      if (result.settings) {
        document.getElementById('apiEndpoint').value = result.settings.apiEndpoint || '';
        document.getElementById('apiKey').value = result.settings.apiKey || '';
        this.log('Settings loaded');
      }
    }).catch(err => {
      this.logError('Failed to load settings: ' + err.message);
    });
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.agent = new WebAgentAssistant();
});
