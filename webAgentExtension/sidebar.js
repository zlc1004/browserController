// Web Agent - Chat Interface

class WebAgent {
  constructor() {
    this.currentTab = null;
    this.currentSAM = null;
    this.currentURL = null;
    this.isProcessing = false;
    this.messages = [];
    this.conversationContext = null; // Track ongoing multi-step task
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
    
    // Inject button
    document.getElementById('injectBtn').addEventListener('click', () => this.manualInject());
    
    // Auto-fetch models when API credentials change
    document.getElementById('apiEndpoint').addEventListener('blur', () => this.tryFetchModels());
    document.getElementById('apiKey').addEventListener('blur', () => this.tryFetchModels());
  }

  async getCurrentTab() {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs.length > 0) {
        this.currentTab = tabs[0];
        this.currentURL = tabs[0].url; // Initialize current URL
        
        // Check if content script is ready
        try {
          const response = await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
          this.updateStatus('Ready', 'active');
          this.updateStatusCount(`${response.url ? '✓ Connected' : ''}`);
        } catch (error) {
          this.updateStatus('Refresh page needed', 'error');
          this.addSystemMessage('⚠️ Content script not loaded. Press F5 on the page, or type "debug" for help.');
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

    // Check for debug command
    if (message.toLowerCase() === 'debug') {
      this.runDiagnostics();
      return;
    }

    // Start conversation with initial message
    this.conversationContext = message;
    await this.processConversation(message, false);
  }

  async processConversation(userMessage, isFollowUp = false, stepCount = 0) {
    const MAX_STEPS = 10; // Safety limit

    // Safety check
    if (stepCount >= MAX_STEPS) {
      this.addMessage('error', `Task exceeded maximum steps (${MAX_STEPS}). Stopping for safety.`);
      this.isProcessing = false;
      document.getElementById('sendBtn').disabled = false;
      this.updateStatus('Ready', 'active');
      this.conversationContext = null;
      return;
    }

    // Process
    if (!isFollowUp) {
      this.isProcessing = true;
      document.getElementById('sendBtn').disabled = true;
      this.updateStatus('Processing...', 'active');
    }

    try {
      // First, extract page if not already done
      if (!this.currentSAM) {
        this.addSystemMessage('Analyzing page...');
        await this.extractPage();
      }

      // Call AI
      if (!isFollowUp) {
        this.addSystemMessage('Thinking...');
      } else {
        this.addSystemMessage(`🔄 Step ${stepCount + 1}: Continuing task...`);
      }
      
      const response = await this.callAI(userMessage, isFollowUp);
      
      // Parse JSON response
      let jsonResponse;
      try {
        // Try to extract JSON if there's extra text
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          jsonResponse = JSON.parse(jsonMatch[0]);
        } else {
          jsonResponse = JSON.parse(response);
        }
      } catch (parseError) {
        // If not valid JSON, treat as plain text
        this.addMessage('assistant', response);
        this.addSystemMessage('⚠️ Response was not in JSON format');
        this.updateStatus('Ready', 'active');
        this.isProcessing = false;
        document.getElementById('sendBtn').disabled = false;
        this.conversationContext = null;
        return;
      }

      // Show thought process if present
      if (jsonResponse.thought) {
        this.addSystemMessage(`💭 ${jsonResponse.thought}`);
      }

      // Add AI response
      if (jsonResponse.response) {
        this.addMessage('assistant', jsonResponse.response);
      }

      // Store URL before executing commands
      const urlBefore = this.currentURL;

      // Execute commands
      if (jsonResponse.commands && jsonResponse.commands.length > 0) {
        await this.executeCommandsFromJSON(jsonResponse.commands, jsonResponse.finished !== false);
      }

      // Check if task is finished
      if (jsonResponse.finished === false) {
        this.addSystemMessage('⏳ Task not complete, checking for changes...');
        
        // Wait a moment for any changes to take effect
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // Check if page changed
        const urlAfter = await this.getCurrentURL();
        
        if (urlAfter !== urlBefore) {
          // Page changed, extract and continue
          this.addSystemMessage(`📄 Page navigated to: ${urlAfter}`);
          this.addSystemMessage('🔄 Auto-extracting new page...');
          
          await new Promise(resolve => setTimeout(resolve, 1500));
          
          // Try to ensure content script is loaded
          await this.ensureContentScript();
          
          // Extract new page
          this.currentSAM = null;
          this.currentURL = urlAfter;
          await this.extractPage();
        }
        
        // Continue conversation with AI
        await this.processConversation(this.conversationContext, true, stepCount + 1);
      } else {
        // Task complete
        this.addSystemMessage('✅ Task complete');
        this.updateStatus('Ready', 'active');
        this.isProcessing = false;
        document.getElementById('sendBtn').disabled = false;
        this.conversationContext = null;
      }

    } catch (error) {
      this.addMessage('error', `Error: ${error.message}`);
      this.updateStatus('Error', 'error');
      this.isProcessing = false;
      document.getElementById('sendBtn').disabled = false;
      this.conversationContext = null;
    }
  }

  async runDiagnostics() {
    this.addSystemMessage('Running diagnostics...');
    
    // Check 1: Current tab
    if (!this.currentTab) {
      this.addMessage('error', '❌ No active tab found');
      return;
    }
    this.addSystemMessage(`✓ Active tab: ${this.currentTab.title}`);
    this.addSystemMessage(`✓ URL: ${this.currentTab.url}`);

    // Check 2: Try to ping content script
    try {
      const response = await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
      this.addSystemMessage('✓ Content script is loaded and responding');
      this.addSystemMessage(`✓ Response: ${JSON.stringify(response)}`);
    } catch (error) {
      this.addMessage('error', `❌ Content script NOT loaded: ${error.message}`);
      this.addSystemMessage('');
      this.addSystemMessage('Possible fixes:');
      this.addSystemMessage('1. Press F5 to refresh the page');
      this.addSystemMessage('2. Check browser console (F12) for errors');
      this.addSystemMessage('3. Go to about:debugging and reload extension');
      this.addSystemMessage('4. Try a different page (like example.com)');
      return;
    }

    // Check 3: Try extraction
    try {
      this.addSystemMessage('Testing page extraction...');
      await this.extractPage();
      this.addSystemMessage('✓ Page extraction successful!');
    } catch (error) {
      this.addMessage('error', `❌ Extraction failed: ${error.message}`);
    }
  }

  async extractPage() {
    try {
      const response = await this.sendMessageToTab({
        action: 'extractPage',
        config: { mode: this.settings.defaultMode }
      });

      if (response.success) {
        this.currentSAM = response.sam;
        this.currentURL = response.url; // Track current URL
        this.updateStatusCount(`${response.sam.json.meta.interactiveCount} interactive`);
        this.addSystemMessage(`Page analyzed (${this.settings.defaultMode} mode): ${response.sam.json.meta.totalCount} elements found`);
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

  async getCurrentURL() {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs.length > 0) {
        return tabs[0].url;
      }
    } catch (error) {
      console.error('Failed to get current URL:', error);
    }
    return this.currentURL;
  }

  async ensureContentScript() {
    try {
      await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
    } catch (error) {
      // Content script not loaded, inject it
      this.addSystemMessage('Injecting content scripts...');
      try {
        await browser.tabs.executeScript(this.currentTab.id, {
          file: 'scripts/sam-extractor.js'
        });
        await browser.tabs.executeScript(this.currentTab.id, {
          file: 'scripts/content.js'
        });
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch (injectError) {
        throw new Error('Failed to inject scripts on new page');
      }
    }
  }

  async callAI(userMessage, isFollowUp = false) {
    if (!this.settings.apiEndpoint || !this.settings.apiKey) {
      throw new Error('Please configure API settings first (click Settings)');
    }

    const prompt = this.buildPrompt(userMessage, isFollowUp);
    
    // Build full endpoint URL
    const chatEndpoint = this.settings.apiEndpoint + '/chat/completions';

    console.log('Calling AI with model:', this.settings.modelName);
    console.log('Endpoint:', chatEndpoint);
    console.log('Is follow-up:', isFollowUp);

    const response = await fetch(chatEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.settings.apiKey}`
      },
      body: JSON.stringify({
        model: this.settings.modelName,
        messages: [
          { 
            role: 'system', 
            content: `You are a web automation assistant that analyzes page structure and executes commands. 

You will receive a page structure with numbered elements and a user request.

CRITICAL INDEXING RULE: Elements use ZERO-BASED indexing. The first element is [0], second is [1], etc.
When you see [0] in the structure, use index 0 in your command (NOT 1).

CRITICAL: Always respond with ONLY valid JSON. No extra text before or after. Format:
{
  "thought": "your internal reasoning",
  "response": "natural language answer to user",
  "finished": false,
  "commands": [
    {"action": "CLICK", "index": 5},
    {"action": "SET", "index": 3, "value": "text"},
    {"action": "GET", "index": 2}
  ]
}

The "finished" field:
- Set to false if the task requires multiple steps or navigation (e.g., "fill form then submit", "go to page X then click Y")
- Set to true when the task is complete or you're just answering a question
- If finished=false, you will receive the new page context after actions complete

Available commands:
- CLICK(index): Click buttons/links (btn, lnk types)
- SET(index, value): Set input values (inp, textarea, select types)  
- GET(index): Read input values (inp, textarea, select types only)

Rules:
- Use the EXACT index number shown in brackets [X] - do not modify it
- Use GET only on input fields, never on text or buttons
- To describe page content, just explain what you see in "response"
- If no commands needed, use empty array: "commands": []` 
          },
          { role: 'user', content: prompt }
        ],
        temperature: this.settings.temperature,
        max_tokens: this.settings.maxTokens
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  buildPrompt(userMessage, isFollowUp = false) {
    const baseContext = `Current Page Structure:
${this.currentSAM.text}

${isFollowUp ? 'Status: Previous actions completed. Continue with the task.' : `User Request: ${userMessage}`}

Instructions:
- Analyze the page structure above
- The page is represented as numbered elements with types (btn, lnk, inp, txt, etc.)
- CRITICAL: Elements use ZERO-BASED indexing starting from 0
- The FIRST element is [0], the SECOND is [1], the THIRD is [2], etc.
- When you see [0] in the page structure, use index 0 (NOT 1) in your commands

Available Commands:
- CLICK(index) - Click a button or link (use for: btn, lnk)
- SET(index, "value") - Set value of an input field (use for: inp, textarea, select)
- GET(index) - Get value from an input field (use for: inp, textarea, select)

Example:
If the page shows:
[0] btn: "Login"
[1] inp: "Email"
[2] inp: "Password"

To click Login button, use: {"action": "CLICK", "index": 0}
To fill Email field, use: {"action": "SET", "index": 1, "value": "test@email.com"}
To fill Password field, use: {"action": "SET", "index": 2, "value": "pass123"}

Rules:
- Only use GET() on input fields (inp, textarea, select), not on text or buttons
- To answer "what's on the page", describe the elements you see, don't try to GET them
- For text elements, just describe what you see from the structure
- USE THE EXACT INDEX NUMBER shown in brackets [X] - do not add or subtract 1

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "thought": "Your reasoning about what you see and what to do",
  "response": "Your answer to the user in natural language",
  "finished": true,
  "commands": [
    {"action": "CLICK", "index": 5},
    {"action": "SET", "index": 3, "value": "example"},
    {"action": "GET", "index": 2}
  ]
}

Set "finished" to false if you need to continue after actions (e.g., navigation, multi-step tasks).
Set "finished" to true when the task is complete.
If no commands needed, use empty array: "commands": []
Do not include any text outside the JSON object.`;
    
    return baseContext;
  }

  async executeCommandsFromJSON(commands) {
    let executed = false;

    for (const cmd of commands) {
      const action = cmd.action;
      const idx = cmd.index;

      // Validate index exists
      if (!this.currentSAM || !this.currentSAM.json.nodes[idx]) {
        const maxIdx = this.currentSAM ? this.currentSAM.json.nodes.length - 1 : 0;
        this.addSystemMessage(`⚠️ Invalid index [${idx}]. Valid range: 0-${maxIdx}. (Note: indexing starts at 0, not 1)`);
        continue;
      }

      if (action === 'CLICK') {
        await this.clickElement(idx);
        executed = true;
      } else if (action === 'SET') {
        await this.setElementValue(idx, cmd.value);
        executed = true;
      } else if (action === 'GET') {
        // Check if element is actually an input before trying to get value
        const element = this.currentSAM.json.nodes[idx];
        if (element.tag === 'inp' || element.tag === 'textarea' || element.tag === 'select') {
          await this.getElementValue(idx);
          executed = true;
        } else {
          this.addSystemMessage(`⚠️ Cannot GET from [${idx}] (${element.tag}: "${element.label}") - not an input field`);
        }
      }
    }

    if (executed) {
      this.addSystemMessage('✓ Commands executed');
    }
  }

  async executeCommands(response) {
    // Legacy text parsing (fallback if JSON parsing fails)
    const clickPattern = /CLICK\((\d+)\)/g;
    const setPattern = /SET\((\d+),\s*"([^"]+)"\)/g;
    const getPattern = /GET\((\d+)\)/g;
    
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

    // Execute GET
    while ((match = getPattern.exec(response)) !== null) {
      const idx = parseInt(match[1]);
      
      // Check if element is actually an input before trying to get value
      if (this.currentSAM && this.currentSAM.json.nodes[idx]) {
        const element = this.currentSAM.json.nodes[idx];
        if (element.tag === 'inp' || element.tag === 'textarea' || element.tag === 'select') {
          await this.getElementValue(idx);
          executed = true;
        } else {
          this.addSystemMessage(`⚠️ Cannot GET from [${idx}] (${element.tag}: "${element.label}") - not an input field`);
        }
      }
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

  async getElementValue(idx) {
    try {
      const response = await this.sendMessageToTab({
        action: 'getInputValue',
        idx: idx
      });

      if (response.success) {
        this.addSystemMessage(`Got ${response.element} = "${response.value}"`);
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.addMessage('error', `Failed to get value: ${error.message}`);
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
        // Content script not loaded - try to inject it manually
        this.addSystemMessage('Injecting content script...');
        
        try {
          // Inject SAM extractor first
          await browser.tabs.executeScript(this.currentTab.id, {
            file: 'scripts/sam-extractor.js'
          });
          
          // Then inject content script
          await browser.tabs.executeScript(this.currentTab.id, {
            file: 'scripts/content.js'
          });
          
          // Wait a moment for scripts to initialize
          await new Promise(resolve => setTimeout(resolve, 500));
          
          // Try again
          this.addSystemMessage('Scripts injected, retrying...');
          return await browser.tabs.sendMessage(this.currentTab.id, message);
          
        } catch (injectError) {
          this.addMessage('error', `Failed to inject scripts: ${injectError.message}`);
          throw new Error('Could not inject content scripts. The page might have security restrictions.');
        }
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
    // Try to detect if this is a JSON object (for displaying structured responses)
    if (typeof content === 'object') {
      // Format as pretty JSON
      return '<pre>' + this.escapeHtml(JSON.stringify(content, null, 2)) + '</pre>';
    }
    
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
        
        // Try to fetch models if credentials are set
        if (this.settings.apiEndpoint && this.settings.apiKey) {
          this.tryFetchModels();
        }
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  }

  async tryFetchModels() {
    const endpoint = document.getElementById('apiEndpoint').value.trim();
    const apiKey = document.getElementById('apiKey').value.trim();

    if (!endpoint || !apiKey) {
      return; // Not ready yet
    }

    try {
      // Show loading state
      document.getElementById('modelHint').textContent = 'Fetching available models...';
      
      // Build models endpoint from base URL
      const modelsEndpoint = endpoint + '/models';
      
      const response = await fetch(modelsEndpoint, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${apiKey}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        
        if (data.data && Array.isArray(data.data)) {
          // Populate dropdown
          const modelSelect = document.getElementById('modelSelect');
          const modelInput = document.getElementById('modelName');
          
          // Clear existing options
          modelSelect.innerHTML = '';
          
          // Add models (sort alphabetically)
          const models = data.data.sort((a, b) => a.id.localeCompare(b.id));
          models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.id;
            option.textContent = model.id;
            modelSelect.appendChild(option);
          });
          
          // Select current model if it exists in the list
          const currentModel = this.settings.modelName || modelInput.value || 'gpt-3.5-turbo';
          const modelExists = models.some(m => m.id === currentModel);
          
          if (modelExists) {
            modelSelect.value = currentModel;
          } else if (models.length > 0) {
            // Select first model if current one doesn't exist
            modelSelect.value = models[0].id;
            this.settings.modelName = models[0].id;
          }
          
          // Show dropdown, hide input
          modelSelect.style.display = 'block';
          modelInput.style.display = 'none';
          
          // Update hint
          document.getElementById('modelHint').textContent = `Found ${data.data.length} models`;
          
          // Remove old event listener if exists
          modelSelect.onchange = null;
          
          // Add event listener to update settings when model changes
          modelSelect.addEventListener('change', (e) => {
            this.settings.modelName = e.target.value;
            console.log('Model selected:', e.target.value);
          });
          
        } else {
          throw new Error('Invalid response format');
        }
      } else {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (error) {
      console.log('Could not fetch models:', error.message);
      // Keep manual input visible
      document.getElementById('modelSelect').style.display = 'none';
      document.getElementById('modelName').style.display = 'block';
      document.getElementById('modelHint').textContent = 'Enter model name manually (could not fetch models)';
    }
  }

  async saveSettings() {
    // Get model from either select or input
    const modelSelect = document.getElementById('modelSelect');
    const modelInput = document.getElementById('modelName');
    
    let modelName;
    if (modelSelect.style.display !== 'none' && modelSelect.value) {
      // Dropdown is visible and has a value
      modelName = modelSelect.value;
    } else {
      // Use text input
      modelName = modelInput.value;
    }
    
    console.log('Saving model:', modelName);
    
    this.settings = {
      apiEndpoint: document.getElementById('apiEndpoint').value,
      apiKey: document.getElementById('apiKey').value,
      modelName: modelName,
      maxTokens: parseInt(document.getElementById('maxTokens').value),
      temperature: parseFloat(document.getElementById('temperature').value),
      defaultMode: document.getElementById('defaultMode').value,
      autoExtract: document.getElementById('autoExtract').checked
    };

    try {
      await browser.storage.local.set({ settings: this.settings });
      this.addSystemMessage(`Settings saved (Model: ${modelName})`);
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
      const chatEndpoint = endpoint + '/chat/completions';
      
      const response = await fetch(chatEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: document.getElementById('modelName').value || 'gpt-3.5-turbo',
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

  async manualInject() {
    try {
      this.addSystemMessage('Manually injecting content scripts...');
      
      if (!this.currentTab) {
        await this.getCurrentTab();
      }

      // Inject SAM extractor
      await browser.tabs.executeScript(this.currentTab.id, {
        file: 'scripts/sam-extractor.js'
      });
      
      // Inject content script
      await browser.tabs.executeScript(this.currentTab.id, {
        file: 'scripts/content.js'
      });
      
      // Wait for initialization
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Test if it worked
      try {
        await browser.tabs.sendMessage(this.currentTab.id, { action: 'ping' });
        this.addSystemMessage('✓ Content scripts injected successfully!');
        this.updateStatus('Ready', 'active');
      } catch (e) {
        throw new Error('Scripts injected but not responding');
      }
      
    } catch (error) {
      this.addMessage('error', `Injection failed: ${error.message}`);
      this.addSystemMessage('This page might have security restrictions that prevent script injection.');
    }
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  window.agent = new WebAgent();
});
