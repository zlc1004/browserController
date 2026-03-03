/**
 * Semantic Affordance Map (SAM) Extractor
 * Converts a webpage into an agent-friendly data structure
 * Focuses on actionable elements while discarding visual noise
 * 
 * Configuration:
 * - mode: 'minimal' | 'balanced' | 'complete'
 *   - minimal: Only interactive elements (fastest, least tokens)
 *   - balanced: Interactive + important content (recommended)
 *   - complete: Interactive + all visible content (most context)
 */

// Make extractSAM available globally for the extension
window.extractSAM = function(config = {}) {
  'use strict';

  // Default configuration
  const MODE = config.mode || 'complete'; // 'minimal' | 'balanced' | 'complete'
  const VIEWPORT_BUFFER = config.viewportBuffer || 200; // pixels outside viewport to include
  const MIN_TEXT_LENGTH = config.minTextLength || (MODE === 'complete' ? 3 : 10);
  const MAX_ELEMENTS = config.maxElements || 500; // safety limit

  // Tag type mappings for compression
  const TAG_MAP = {
    'button': 'btn',
    'a': 'lnk',
    'input': 'inp',
    'textarea': 'inp',
    'select': 'inp',
    'option': 'opt',
    'img': 'img',
    'video': 'vid',
    'audio': 'aud',
    'iframe': 'frm',
    'form': 'frm',
    'label': 'lbl',
    'h1': 'txt',
    'h2': 'txt',
    'h3': 'txt',
    'h4': 'txt',
    'h5': 'txt',
    'h6': 'txt',
    'p': 'txt',
    'span': 'txt',
    'div': 'txt',
    'li': 'txt',
    'td': 'txt',
    'th': 'txt',
    '[role="button"]': 'btn',
    '[role="link"]': 'lnk',
    '[role="textbox"]': 'inp',
    '[role="checkbox"]': 'chk',
    '[role="radio"]': 'rad',
    '[role="menuitem"]': 'btn',
    '[role="tab"]': 'btn'
  };

  // Input type mappings
  const INPUT_TYPE_FLAGS = {
    'password': 'pw',
    'email': 'email',
    'tel': 'tel',
    'number': 'num',
    'date': 'date',
    'checkbox': 'chk',
    'radio': 'rad',
    'file': 'file',
    'search': 'search'
  };

  /**
   * Check if element is a structural/decorative element to skip
   */
  function isStructuralNoise(el) {
    const tag = el.tagName.toLowerCase();
    // Skip pure layout/structural elements unless they're interactive
    if (['svg', 'path', 'g', 'rect', 'circle', 'polygon', 'line', 'polyline', 'ellipse', 'use'].includes(tag)) {
      return true;
    }
    
    // Skip generic spans/divs without meaningful content or interaction
    if ((tag === 'span' || tag === 'div') && !el.hasAttribute('role')) {
      const text = el.innerText?.trim() || '';
      
      // Skip if text is just a tag name or structural label
      if (['div', 'span', 'section', 'main', 'header', 'footer', 'nav', 'aside'].includes(text.toLowerCase())) {
        return true;
      }
      
      // Skip Material Design icon names
      if (['more_vert', 'more_horiz', 'menu', 'close', 'arrow_back', 'arrow_forward', 
           'check', 'add', 'remove', 'edit', 'delete', 'search', 'settings',
           'home', 'person', 'mail', 'notifications'].includes(text.toLowerCase().replace(/_/g, ''))) {
        return true;
      }
      
      // Skip single character text (likely icons or decorative)
      if (text.length === 1) {
        return true;
      }
      
      // If it's just echoing a child's text, skip it
      const childTexts = Array.from(el.children).map(c => c.innerText?.trim() || '').filter(t => t);
      if (childTexts.length === 1 && childTexts[0] === text) {
        return true;
      }
    }
    
    return false;
  }

  /**
   * Check if element has interactive children (to avoid duplication)
   */
  function hasInteractiveChild(el, allInteractive) {
    for (const child of el.querySelectorAll('*')) {
      if (allInteractive.has(child)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if an element is visible and interactive
   */
  function isInteractive(el) {
    // Skip structural noise first
    if (isStructuralNoise(el)) {
      return false;
    }

    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();

    // Must be visible
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }

    // Must have some dimensions (unless it's an input)
    if (rect.width === 0 && rect.height === 0 && el.tagName !== 'INPUT') {
      return false;
    }

    // Must be in viewport or nearby (not way off screen)
    if (rect.y < -VIEWPORT_BUFFER || rect.y > window.innerHeight + VIEWPORT_BUFFER) {
      return false;
    }

    // Check for interactive attributes
    const isClickable = 
      el.tagName === 'BUTTON' ||
      el.tagName === 'A' ||
      el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.hasAttribute('onclick') ||
      el.hasAttribute('role') && ['button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'textbox'].includes(el.getAttribute('role')) ||
      style.cursor === 'pointer' ||
      (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1');

    return isClickable;
  }

  /**
   * Check if element should be included as static text
   */
  function isRelevantText(el) {
    // Skip structural noise first
    if (isStructuralNoise(el)) {
      return false;
    }

    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();

    // Must be visible
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }

    // Must have text content (direct text, not inherited from children)
    const text = el.innerText?.trim() || '';
    if (!text || text.length < MIN_TEXT_LENGTH) {
      return false;
    }

    // Must be in viewport or nearby
    if (rect.y < -VIEWPORT_BUFFER || rect.y > window.innerHeight + VIEWPORT_BUFFER) {
      return false;
    }

    // In minimal mode, skip all static text
    if (MODE === 'minimal') {
      return false;
    }

    // Check for semantic importance
    const isHeading = /^H[1-6]$/.test(el.tagName);
    const isParagraph = el.tagName === 'P' && text.length > 15;
    const hasImportantRole = el.hasAttribute('role') && 
      ['heading', 'alert', 'status', 'note', 'banner', 'contentinfo', 'main'].includes(el.getAttribute('role'));
    
    // Include labels as they provide context
    const isLabel = el.tagName === 'LABEL';
    
    // Include semantic sections
    const isSemanticSection = ['MAIN', 'ARTICLE', 'SECTION', 'HEADER', 'FOOTER', 'NAV', 'ASIDE'].includes(el.tagName);
    
    // Include elements with specific classes that indicate importance
    const hasImportantClass = el.classList && (
      el.classList.contains('title') ||
      el.classList.contains('description') ||
      el.classList.contains('content') ||
      el.classList.contains('message') ||
      el.classList.contains('error') ||
      el.classList.contains('warning') ||
      el.classList.contains('success') ||
      el.classList.contains('info') ||
      el.classList.contains('alert') ||
      el.classList.contains('notification') ||
      el.classList.contains('status') ||
      el.classList.contains('badge') ||
      el.classList.contains('tag') ||
      el.classList.contains('grade') ||
      el.classList.contains('score') ||
      el.classList.contains('points') ||
      el.classList.contains('date') ||
      el.classList.contains('time') ||
      el.classList.contains('deadline') ||
      el.classList.contains('due') ||
      el.classList.contains('assigned') ||
      el.classList.contains('teacher') ||
      el.classList.contains('instructor')
    );
    
    // Check for metadata patterns (dates, points, status indicators)
    const hasMetadataPattern = 
      /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(text) ||  // Date pattern
      /\d{1,3}\s*(point|pt)s?/i.test(text) ||     // Points pattern
      /(due|assigned|posted|turned in|missing|late|graded)[:]/i.test(text) || // Status labels
      /(status|grade|score)[:]/i.test(text);
    
    // Include divs/spans with meaningful text if they have important attributes
    const isMeaningfulContainer = (el.tagName === 'DIV' || el.tagName === 'SPAN') && 
      text.length > 10 && 
      (hasImportantClass || hasImportantRole || hasMetadataPattern);
    
    // In balanced mode, be more selective
    if (MODE === 'balanced') {
      return isHeading || 
             (isParagraph && text.length > 30) || 
             hasImportantRole || 
             hasImportantClass || 
             hasMetadataPattern ||
             (isLabel && text.length > 5);
    }
    
    // In complete mode, include more content
    return isHeading || isParagraph || hasImportantRole || isLabel || 
           (isSemanticSection && text.length > 10) || hasImportantClass || 
           isMeaningfulContainer || hasMetadataPattern;
  }

  /**
   * Extract label text from various sources
   */
  function extractLabel(el) {
    // Priority order for label extraction
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel?.trim()) return ariaLabel.trim();

    const ariaLabelledBy = el.getAttribute('aria-labelledby');
    if (ariaLabelledBy) {
      const labelEl = document.getElementById(ariaLabelledBy);
      if (labelEl?.textContent?.trim()) return labelEl.textContent.trim();
    }

    const title = el.getAttribute('title');
    if (title?.trim()) return title.trim();

    const placeholder = el.getAttribute('placeholder');
    if (placeholder?.trim() && el.tagName === 'INPUT') return placeholder.trim();

    const alt = el.getAttribute('alt');
    if (alt?.trim() && (el.tagName === 'IMG' || el.tagName === 'AREA')) return alt.trim();

    // For inputs, check for associated label
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') && el.id) {
      const label = document.querySelector(`label[for="${el.id}"]`);
      if (label?.textContent?.trim()) return label.textContent.trim();
    }

    // For buttons and links, use inner text (direct text only, not all descendants)
    const innerText = el.innerText?.trim() || '';
    if (innerText && innerText.length > 0 && innerText.length <= 200) {
      // Remove newlines and extra spaces
      return innerText.replace(/\s+/g, ' ').trim();
    }

    // For images, try to get meaningful name from src
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') || '';
      const filename = src.split('/').pop()?.split('?')[0];
      if (filename && filename !== 'undefined') return filename;
    }

    return el.tagName.toLowerCase();
  }

  /**
   * Get bounding box coordinates
   */
  function getBoundingBox(el) {
    const rect = el.getBoundingClientRect();
    return [
      Math.round(rect.x),
      Math.round(rect.y),
      Math.round(rect.width),
      Math.round(rect.height)
    ];
  }

  /**
   * Extract compact attribute flags
   */
  function extractFlags(el) {
    const flags = [];
    const style = window.getComputedStyle(el);

    // Visibility
    if (style.display === 'none' || style.visibility === 'hidden') {
      flags.push('hid');
    }

    // Disabled state
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') {
      flags.push('dis');
    }

    // Required fields
    if (el.required || el.getAttribute('aria-required') === 'true') {
      flags.push('req');
    }

    // Focus state
    if (el === document.activeElement) {
      flags.push('focus');
    }

    // Primary action (common button classes/attributes)
    if (el.classList.contains('primary') || 
        el.classList.contains('btn-primary') ||
        el.type === 'submit') {
      flags.push('prim');
    }

    // Input type specific flags
    if (el.tagName === 'INPUT') {
      const typeFlag = INPUT_TYPE_FLAGS[el.type];
      if (typeFlag) flags.push(typeFlag);

      // Checkbox/radio state
      if (el.type === 'checkbox' || el.type === 'radio') {
        flags.push(el.checked ? 'checked' : 'unchecked');
      }
    }

    // ARIA expanded state
    const expanded = el.getAttribute('aria-expanded');
    if (expanded === 'true') flags.push('exp');
    if (expanded === 'false') flags.push('col');

    // Selected state
    if (el.getAttribute('aria-selected') === 'true' || el.selected) {
      flags.push('sel');
    }

    // Error state
    if (el.getAttribute('aria-invalid') === 'true' || 
        el.classList.contains('error') ||
        el.classList.contains('invalid')) {
      flags.push('err');
    }

    return flags;
  }

  /**
   * Get tag type with ARIA role consideration
   */
  function getTagType(el) {
    const role = el.getAttribute('role');
    
    // Check role first
    if (role) {
      if (role === 'button' || role === 'menuitem' || role === 'tab') return 'btn';
      if (role === 'link') return 'lnk';
      if (role === 'textbox') return 'inp';
      if (role === 'checkbox') return 'chk';
      if (role === 'radio') return 'rad';
    }

    // Check input type
    if (el.tagName === 'INPUT') {
      if (el.type === 'checkbox') return 'chk';
      if (el.type === 'radio') return 'rad';
      return 'inp';
    }

    // Map standard tags
    const mapped = TAG_MAP[el.tagName.toLowerCase()];
    return mapped || 'txt';
  }

  /**
   * Find nearest container element
   */
  function findContainer(el, nodeList) {
    let parent = el.parentElement;
    while (parent && parent !== document.body) {
      const idx = nodeList.findIndex(n => n.element === parent);
      if (idx !== -1) return idx;
      
      // Check for semantic containers
      if (['FORM', 'NAV', 'HEADER', 'FOOTER', 'ASIDE', 'SECTION', 'MAIN', 'ARTICLE'].includes(parent.tagName)) {
        return nodeList.findIndex(n => n.element === parent);
      }
      
      parent = parent.parentElement;
    }
    return null;
  }

  /**
   * Aggregate text content in a region
   */
  function aggregateText(container) {
    const textNodes = [];
    const walker = document.createTreeWalker(
      container,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          const text = node.textContent.trim();
          return text.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      }
    );

    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node.textContent.trim());
    }

    return textNodes.join(' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * Main extraction function
   */
  function extractSAM() {
    const nodes = [];
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight
    };

    // First pass: collect all interactive elements
    const allElements = document.querySelectorAll('*');
    const interactiveElements = [];
    const interactiveSet = new Set();
    
    for (const el of allElements) {
      if (isInteractive(el)) {
        interactiveElements.push(el);
        interactiveSet.add(el);
      }
    }

    // Remove elements that have interactive children (to avoid duplication)
    const filteredInteractive = interactiveElements.filter(el => {
      // Keep leaf interactive elements
      for (const child of el.querySelectorAll('*')) {
        if (interactiveSet.has(child) && child !== el) {
          // This element has an interactive child, check if it should be kept
          // Keep it only if it has different interaction than its child
          const childTag = child.tagName;
          const parentTag = el.tagName;
          
          // Skip if parent is just a wrapper (div, span with role)
          if ((parentTag === 'DIV' || parentTag === 'SPAN') && el.hasAttribute('role')) {
            return false;
          }
        }
      }
      return true;
    });

    // Second pass: collect important text elements (headings, etc)
    const textElements = [];
    const textSet = new Set();
    const capturedTexts = new Set(); // Track text content to avoid duplicates
    
    // Build a map of interactive element texts
    const interactiveTexts = new Set();
    for (const interactiveEl of filteredInteractive) {
      const interactiveText = interactiveEl.innerText?.trim() || '';
      if (interactiveText) {
        interactiveTexts.add(interactiveText);
      }
    }
    
    for (const el of allElements) {
      if (isRelevantText(el) && !interactiveSet.has(el)) {
        const text = el.innerText?.trim() || '';
        
        // Don't include if a child is interactive
        let hasInteractiveDescendant = false;
        for (const child of el.querySelectorAll('*')) {
          if (interactiveSet.has(child)) {
            hasInteractiveDescendant = true;
            break;
          }
        }
        
        // Don't include if a parent text element already captured this content
        let hasTextAncestor = false;
        let parent = el.parentElement;
        while (parent && parent !== document.body) {
          if (textSet.has(parent)) {
            hasTextAncestor = true;
            break;
          }
          parent = parent.parentElement;
        }
        
        // Don't include if an interactive element already has this exact text
        if (interactiveTexts.has(text)) {
          continue;
        }
        
        // Don't include if we've already captured this exact text
        const textKey = text.substring(0, 100); // Use first 100 chars as key
        if (capturedTexts.has(textKey)) {
          continue;
        }
        
        if (!hasInteractiveDescendant && !hasTextAncestor) {
          textElements.push(el);
          textSet.add(el);
          capturedTexts.add(textKey);
        }
      }
    }

    // Combine and process all elements
    const allRelevant = [...filteredInteractive, ...textElements];
    const seenLabels = new Set(); // Track labels to avoid duplicates

    for (let i = 0; i < allRelevant.length; i++) {
      const el = allRelevant[i];
      const box = getBoundingBox(el);
      
      // Final filter: skip zero-size elements
      if (box[2] === 0 && box[3] === 0) {
        continue;
      }
      
      // Skip elements off screen (not just outside viewport buffer)
      if (box[1] < 0) {
        // Allow small negative values (like -5px for partially visible)
        if (box[1] < -50) {
          continue;
        }
      }
      if (box[1] > viewport.height + VIEWPORT_BUFFER) {
        continue;
      }
      
      // Safety limit
      if (nodes.length >= MAX_ELEMENTS) {
        console.warn(`SAM: Reached maximum element limit (${MAX_ELEMENTS}). Consider using 'minimal' or 'balanced' mode.`);
        break;
      }
      
      const label = extractLabel(el);
      
      // Skip if label is just structural noise
      if (['div', 'span', 'section', 'image', 'img'].includes(label.toLowerCase())) {
        continue;
      }
      
      // Skip duplicate labels (same text in multiple places)
      const labelKey = `${getTagType(el)}:${label}`;
      if (seenLabels.has(labelKey)) {
        continue;
      }
      seenLabels.add(labelKey);
      
      const node = {
        idx: nodes.length, // Use nodes.length to get correct sequential index
        tag: getTagType(el),
        label: label,
        attr: extractFlags(el),
        box: box,
        element: el // Store temporarily for container lookup
      };

      // Add value for inputs
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
        if (el.value) {
          node.val = el.value;
        }
      }

      nodes.push(node);
    }

    // Third pass: resolve container relationships
    for (const node of nodes) {
      const cont = findContainer(node.element, nodes);
      if (cont !== null && cont !== node.idx && cont >= 0) {
        node.cont = cont;
      }
      delete node.element; // Remove temporary reference
    }

    // Build final SAM structure
    const sam = {
      meta: {
        url: window.location.href,
        title: document.title,
        viewport: [viewport.width, viewport.height],
        timestamp: Date.now(),
        mode: MODE,
        interactiveCount: filteredInteractive.length,
        totalCount: nodes.length
      },
      nodes: nodes
    };

    return sam;
  }

  /**
   * Format SAM as compact text (alternative to JSON)
   */
  function formatSAMText(sam) {
    let output = `PAGE: "${sam.meta.title}" | URL: ${sam.meta.url}\n`;
    output += `SIZE: ${sam.meta.viewport[0]}x${sam.meta.viewport[1]} | MODE: ${sam.meta.mode} | INTERACTIVE: ${sam.meta.interactiveCount} | TOTAL: ${sam.meta.totalCount}\n`;
    output += '-'.repeat(60) + '\n';

    for (const node of sam.nodes) {
      const parts = [];
      parts.push(`[${node.idx}]`);
      parts.push(`${node.tag}: "${node.label}"`);
      parts.push(`| box: [${node.box.join(', ')}]`);
      
      if (node.attr && node.attr.length > 0) {
        parts.push(`| flags: [${node.attr.join(', ')}]`);
      }
      
      if (node.val) {
        parts.push(`| val: "${node.val}"`);
      }
      
      if (node.cont !== undefined) {
        parts.push(`| cont: ${node.cont}`);
      }

      output += parts.join(' ') + '\n';
    }

    return output;
  }

  // Execute extraction and return result
  const sam = extractSAM();
  
  // Store elements for later retrieval
  const allElements = document.querySelectorAll('*');
  const interactiveElements = [];
  const interactiveSet = new Set();
  
  for (const el of allElements) {
    if (isInteractive(el)) {
      interactiveElements.push(el);
      interactiveSet.add(el);
    }
  }

  const filteredInteractive = interactiveElements.filter(el => {
    for (const child of el.querySelectorAll('*')) {
      if (interactiveSet.has(child) && child !== el) {
        const childTag = child.tagName;
        const parentTag = el.tagName;
        if ((parentTag === 'DIV' || parentTag === 'SPAN') && el.hasAttribute('role')) {
          return false;
        }
      }
    }
    return true;
  });

  const textElements = [];
  for (const el of allElements) {
    if (isRelevantText(el) && !interactiveSet.has(el)) {
      let hasInteractiveDescendant = false;
      for (const child of el.querySelectorAll('*')) {
        if (interactiveSet.has(child)) {
          hasInteractiveDescendant = true;
          break;
        }
      }
      if (!hasInteractiveDescendant) {
        textElements.push(el);
      }
    }
  }

  const allRelevant = [...filteredInteractive, ...textElements];
  
  // Return both JSON and text formats
  return {
    json: sam,
    text: formatSAMText(sam),
    
    // Configuration info
    config: {
      mode: MODE,
      viewportBuffer: VIEWPORT_BUFFER,
      minTextLength: MIN_TEXT_LENGTH,
      maxElements: MAX_ELEMENTS
    },
    
    // Helper method to get element by index
    getElement: (idx) => {
      return allRelevant[idx] || null;
    },
    
    // Helper method to interact with element
    click: (idx) => {
      const el = allRelevant[idx];
      if (el) {
        el.click();
        return true;
      }
      return false;
    },
    
    // Helper to set input value
    setValue: (idx, value) => {
      const el = allRelevant[idx];
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
        el.value = value;
        // Trigger input and change events
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      return false;
    },
    
    // Helper to get current value
    getValue: (idx) => {
      const el = allRelevant[idx];
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
        return el.value;
      }
      return null;
    }
  };
};
