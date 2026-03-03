// Web Agent - Chat Interface

class WebAgent {
  constructor() {
    this.currentTab = null;
    this.currentSAM = null;
    this.isProcessing = false;
    this.extractionMode = 'balanced';
    this.messages = [];
    this.settings = {
      apiEndpoint: '',
      apiKey: '',
      modelName: 'gpt-3.5-turbo',
      maxTokens: 500,
      temperature: 0.1,
      defaultMode: 'balanced',
      autoExtract: false
    };

    this.init();
  }

  async init() {
    this.bindEvents();
    await this.loadSettings();
    await this.getCurrentTab();
    this.addSystemMessage('Web Agent ready. Ask me to interact with this page.');
  }

  bindEvents() {
    // Mode selector
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => this.selectMode(btn.dataset.mode));
    });

    // Send message
    document.getElementById('sendBtn').addEventListener('click', () => this.sendMessage());
    document.getElementById('messageInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // Settings
    document.getElementById('openSettingsBtn').addEventListener('click', () => this.openSettings());
    document.getElementById('backBtn').addEventListener('click', () => this.closeSettings());
    document.getElementById('saveSettingsBtn').addEventListener('click', () => this.saveSettings());
    document.getElementById('testApiBtn').addEventListener('click', () => this.testApi());
    document.getElementById('clearHistoryBtn').addEventListener('click', () => this.clearHistory());
  }

  selectMode(mode) {
    this.extractionMode = mode;
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
  }

  async getCurrentTab() {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs.length > 0) {
        this.currentTab = tabs[0];
        
        // Check if content script is ready
        try {
          await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
          this.updateStatus('Ready', 'active');
        } catch (error) {
          this.updateStatus('Refresh page needed', 'error');
          this.addSystemMessage('⚠️ Page needs to be refreshed. Press F5 to enable the agent.');
        }
      }
    } catch (error) {
      console.error('Failed to get current tab:', error);
    }
  }

  async sendMessage() {
    const input = document.getElementById('messageInput');
    const message = input.value.trim();
    
    if (!message || this.isProcessing) return;

    // Clear input
    input.value = '';

    // Add user message
    this.addMessage('user', message);

    // Process
    this.isProcessing = true;
    document.getElementById('sendBtn').disabled = true;
    this.updateStatus('Processing...', 'active');

    try {
      // First, extract page if not already done
      if (!this.currentSAM) {
        this.addSystemMessage('Analyzing page...');
        await this.extractPage();
      }

      // Call AI
      this.addSystemMessage('Thinking...');
      const response = await this.callAI(message);
      
      // Add AI response
      this.addMessage('assistant', response);

      // Parse and execute commands
      await this.executeCommands(response);

      this.updateStatus('Ready', 'active');

    } catch (error) {
      this.addMessage('error', `Error: ${error.message}`);
      this.updateStatus('Error', 'error');
    } finally {
      this.isProcessing = false;
      document.getElementById('sendBtn').disabled = false;
    }
  }

  async extractPage() {
    try {
      const response = await this.sendMessageToTab({
        action: 'extractPage',
        config: { mode: this.extractionMode }
      });

      if (response.success) {
        this.currentSAM = response.sam;
        this.updateStatusCount(`${response.sam.json.meta.interactiveCount} interactive`);
        this.addSystemMessage(`Page analyzed: ${response.sam.json.meta.totalCount} elements found`);
      } else {
        throw new Error(response.error || 'Extraction failed');
      }
    } catch (error) {
      if (error.message.includes('Receiving end does not exist')) {
        throw new Error('Please refresh the page (F5) and try again');
      }
      throw error;
    }
  }

  async callAI(userMessage) {
    if (!this.settings.apiEndpoint || !this.settings.apiKey) {
      throw new Error('Please configure API settings first (click Settings)');
    }

    const prompt = this.buildPrompt(userMessage);

    const response = await fetch(this.settings.apiEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.settings.apiKey}`
      },
      body: JSON.stringify({
        model: this.settings.modelName,
        messages: [
          { role: 'system', content: 'You are a helpful web automation assistant. Parse the page structure and execute commands.' },
          { role: 'user', content: prompt }
        ],
        temperature: this.settings.temperature,
        max_tokens: this.settings.maxTokens
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  buildPrompt(userMessage) {
    return `Current Page:
${this.currentSAM.text}

User Request: ${userMessage}

Respond with your plan and commands. Use these formats:
- CLICK(index) - to click an element
- SET(index, "value") - to set input value
- GET(index) - to get input value

Be concise.`;
  }

  async executeCommands(response) {
    // Extract and execute commands
    const clickPattern = /CLICK\((\d+)\)/g;
    const setPattern = /SET\((\d+),\s*"([^"]+)"\)/g;
    
    let match;
    let executed = false;

    // Execute CLICK
    while ((match = clickPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      await this.clickElement(idx);
      executed = true;
    }

    // Execute SET
    while ((match = setPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      const value = match[2];
      await this.setElementValue(idx, value);
      executed = true;
    }

    if (executed) {
      this.addSystemMessage('✓ Commands executed');
    }
  }

  async clickElement(idx) {
    try {
      const response = await this.sendMessageToTab({
        action: 'clickElement',
        idx: idx
      });

      if (response.success) {
        this.addSystemMessage(`Clicked: ${response.element}`);
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.addMessage('error', `Failed to click element ${idx}: ${error.message}`);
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
        this.addSystemMessage(`Set ${response.element} = "${value}"`);
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.addMessage('error', `Failed to set value: ${error.message}`);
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
      if (error.message.includes('Receiving end does not exist')) {
        this.updateStatus('Refresh page needed', 'error');
        throw new Error('Content script not loaded. Please refresh the page (F5)');
      }
      throw error;
    }
  }

  // UI Methods
  addMessage(role, content) {
    const messagesEl = document.getElementById('messages');
    
    // Remove empty state
    const emptyState = messagesEl.querySelector('.empty-state');
    if (emptyState) emptyState.remove();

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    const messageEl = document.createElement('div');
    messageEl.className = `message ${role}`;
    
    const roleLabel = {
      'user': 'You',
      'assistant': 'Agent',
      'system': 'System',
      'error': 'Error'
    }[role] || role;

    messageEl.innerHTML = `
      <div class="message-header">
        <span class="message-role">${roleLabel}</span>
        <span class="message-time">${time}</span>
      </div>
      <div class="message-content">${this.formatMessage(content)}</div>
    `;

    messagesEl.appendChild(messageEl);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    this.messages.push({ role, content, time });
  }

  addSystemMessage(content) {
    this.addMessage('system', content);
  }

  formatMessage(content) {
    // Basic markdown-like formatting
    content = this.escapeHtml(content);
    
    // Code blocks
    content = content.replace(/```([\s\S]*?)```/g, '<pre>$1</pre>');
    
    // Inline code
    content = content.replace(/`([^`]+)`/g, '<code>$1</code>');
    
    // Line breaks
    content = content.replace(/\n/g, '<br>');
    
    return content;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  updateStatus(text, state = '') {
    document.getElementById('statusText').textContent = text;
    const dot = document.getElementById('statusDot');
    dot.className = 'status-dot';
    if (state) dot.classList.add(state);
  }

  updateStatusCount(text) {
    document.getElementById('statusCount').textContent = text;
  }

  // Settings
  openSettings() {
    document.getElementById('chatView').style.display = 'none';
    document.getElementById('settingsView').classList.add('active');
  }

  closeSettings() {
    document.getElementById('chatView').style.display = 'flex';
    document.getElementById('settingsView').classList.remove('active');
  }

  async loadSettings() {
    try {
      const result = await browser.storage.local.get('settings');
      if (result.settings) {
        this.settings = { ...this.settings, ...result.settings };
        
        // Update UI
        document.getElementById('apiEndpoint').value = this.settings.apiEndpoint || '';
        document.getElementById('apiKey').value = this.settings.apiKey || '';
        document.getElementById('modelName').value = this.settings.modelName || 'gpt-3.5-turbo';
        document.getElementById('maxTokens').value = this.settings.maxTokens || 500;
        document.getElementById('temperature').value = this.settings.temperature || 0.1;
        document.getElementById('defaultMode').value = this.settings.defaultMode || 'balanced';
        document.getElementById('autoExtract').checked = this.settings.autoExtract || false;
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  }

  async saveSettings() {
    this.settings = {
      apiEndpoint: document.getElementById('apiEndpoint').value,
      apiKey: document.getElementById('apiKey').value,
      modelName: document.getElementById('modelName').value,
      maxTokens: parseInt(document.getElementById('maxTokens').value),
      temperature: parseFloat(document.getElementById('temperature').value),
      defaultMode: document.getElementById('defaultMode').value,
      autoExtract: document.getElementById('autoExtract').checked
    };

    try {
      await browser.storage.local.set({ settings: this.settings });
      this.addSystemMessage('Settings saved');
      this.closeSettings();
    } catch (error) {
      alert('Failed to save settings: ' + error.message);
    }
  }

  async testApi() {
    const endpoint = document.getElementById('apiEndpoint').value;
    const apiKey = document.getElementById('apiKey').value;

    if (!endpoint || !apiKey) {
      alert('Please enter API endpoint and key');
      return;
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: document.getElementById('modelName').value,
          messages: [{ role: 'user', content: 'test' }],
          max_tokens: 5
        })
      });

      if (response.ok) {
        alert('✓ API connection successful!');
      } else {
        alert(`✗ API error: ${response.status} ${response.statusText}`);
      }
    } catch (error) {
      alert(`✗ Connection failed: ${error.message}`);
    }
  }

  clearHistory() {
    if (confirm('Clear all chat messages?')) {
      this.messages = [];
      const messagesEl = document.getElementById('messages');
      messagesEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">💬</div>
          <div class="empty-state-text">
            Chat history cleared.<br>
            Ask me to do something on this page.
          </div>
        </div>
      `;
      this.currentSAM = null;
    }
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  window.agent = new WebAgent();
});
