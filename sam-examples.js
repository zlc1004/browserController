/**
 * SAM Extractor - Example Usage
 * 
 * This file demonstrates the three extraction modes and when to use each
 */

// ============================================================================
// MODE 1: MINIMAL - Only Interactive Elements
// ============================================================================
// Use when: Navigation, quick form filling, clicking buttons
// Token usage: ~1000-2000 tokens for most pages
// Example: "Click the Submit button" or "Fill out this form"

const samMinimal = (function(config = {}) {
  // Paste sam-extractor.js content here
})({ mode: 'minimal' });

console.log('MINIMAL MODE:', samMinimal.text);
/*
Expected output (Google Classroom example):
PAGE: "p.377 #1ace, 2ac, 3ac, 4, 5ac, 7" | URL: ...
SIZE: 1159x937 | MODE: minimal | INTERACTIVE: 20 | TOTAL: 20
------------------------------------------------------------
[0] btn: "Main Menu" | box: [16, 12, 40, 40] | flags: [prim, exp]
[1] lnk: "Classroom" | box: [72, 16, 153, 32]
[2] lnk: "1-4 Math 10" | box: [263, 18, 118, 28]
[3] btn: "Google apps" | box: [1051, 12, 40, 40] | flags: [col]
[4] btn: "Home" | box: [12, 77, 261, 48]
[5] btn: "Calendar" | box: [12, 125, 261, 48]
[6] btn: "To-do" | box: [12, 238, 261, 48]
[7] btn: "Add comment" | box: [362, 306, 150, 40] | flags: [prim]
[8] btn: "Unsubmit" | box: [859, 225, 252, 40] | flags: [prim]
...
*/

// Usage
samMinimal.click(8); // Click "Unsubmit" button


// ============================================================================
// MODE 2: BALANCED - Interactive + Important Content (RECOMMENDED)
// ============================================================================
// Use when: General web agent tasks, understanding page context
// Token usage: ~2000-5000 tokens for most pages
// Example: "What is this assignment about?" or "Submit the form with correct data"

const samBalanced = (function(config = {}) {
  // Paste sam-extractor.js content here
})({ mode: 'balanced' }); // This is the default

console.log('BALANCED MODE:', samBalanced.text);
/*
Expected output (Google Classroom example):
PAGE: "p.377 #1ace, 2ac, 3ac, 4, 5ac, 7" | URL: ...
SIZE: 1159x937 | MODE: balanced | INTERACTIVE: 20 | TOTAL: 45
------------------------------------------------------------
[0] btn: "Main Menu" | box: [16, 12, 40, 40] | flags: [prim, exp]
[1] lnk: "Classroom" | box: [72, 16, 153, 32]
[2] txt: "p.377 #1ace, 2ac, 3ac, 4, 5ac, 7" | box: [378, 85, 377, 80]
[3] txt: "Assigned: Jan 15, 2025" | box: [378, 165, 200, 24]
[4] txt: "Due: Jan 22, 2025" | box: [378, 189, 200, 24]
[5] txt: "Status: Turned in" | box: [859, 189, 150, 24]
[6] txt: "Complete problems 1ace, 2ac, 3ac, 4, 5ac, and 7 from page 377..." | box: [378, 220, 450, 60]
[7] btn: "Add comment" | box: [362, 306, 150, 40] | flags: [prim]
[8] btn: "Unsubmit" | box: [859, 225, 252, 40] | flags: [prim]
...
*/

// Now the agent has context!
// It knows: assignment title, due date, status, instructions, and available actions


// ============================================================================
// MODE 3: COMPLETE - All Visible Content
// ============================================================================
// Use when: Deep analysis, accessibility testing, comprehensive scraping
// Token usage: ~5000-10000 tokens for most pages
// Example: "Analyze this page's accessibility" or "Extract all information"

const samComplete = (function(config = {}) {
  // Paste sam-extractor.js content here
})({ mode: 'complete', minTextLength: 3 });

console.log('COMPLETE MODE:', samComplete.text);
/*
Includes all paragraphs, labels, semantic sections, etc.
Use sparingly due to token cost.
*/


// ============================================================================
// CUSTOM CONFIGURATION
// ============================================================================

const samCustom = (function(config = {}) {
  // Paste sam-extractor.js content here
})({
  mode: 'balanced',
  viewportBuffer: 100,    // Only include elements within 100px of viewport
  minTextLength: 20,      // Only capture text with 20+ characters
  maxElements: 100        // Limit to 100 elements max
});


// ============================================================================
// REAL-WORLD AGENT EXAMPLE
// ============================================================================

class WebAgent {
  constructor(samText) {
    this.sam = samText;
    this.context = this.parseContext(samText);
  }
  
  parseContext(samText) {
    // Parse the SAM text to understand the page
    const lines = samText.split('\n');
    const header = lines[1];
    
    // Extract metadata
    const interactive = parseInt(header.match(/INTERACTIVE: (\d+)/)?.[1] || '0');
    const total = parseInt(header.match(/TOTAL: (\d+)/)?.[1] || '0');
    
    return {
      interactive,
      total,
      hasContent: total > interactive
    };
  }
  
  async executeTask(task) {
    if (task === 'unsubmit assignment') {
      // Agent can find the "Unsubmit" button and click it
      const match = this.sam.match(/\[(\d+)\] btn: "Unsubmit"/);
      if (match) {
        const idx = parseInt(match[1]);
        return `Clicking button at index ${idx}`;
      }
    }
    
    if (task === 'understand assignment') {
      // Agent can read the assignment details from static content
      const assignmentMatch = this.sam.match(/\[(\d+)\] txt: "([^"]+)"/);
      if (assignmentMatch && this.context.hasContent) {
        return `Assignment details: ${assignmentMatch[2]}`;
      } else {
        return 'No assignment details found. Try using "balanced" or "complete" mode.';
      }
    }
  }
}

// Usage
const agent = new WebAgent(samBalanced.text);
console.log(agent.executeTask('understand assignment'));
console.log(agent.executeTask('unsubmit assignment'));


// ============================================================================
// COMPARISON TABLE
// ============================================================================

/*
┌──────────────┬──────────────┬─────────────────┬─────────────────────────┐
│ Mode         │ Token Cost   │ Use Case        │ Captures                │
├──────────────┼──────────────┼─────────────────┼─────────────────────────┤
│ minimal      │ 1K-2K        │ Navigation,     │ • Buttons               │
│              │              │ clicking        │ • Links                 │
│              │              │                 │ • Inputs                │
├──────────────┼──────────────┼─────────────────┼─────────────────────────┤
│ balanced     │ 2K-5K        │ General tasks   │ • All interactive       │
│ (RECOMMENDED)│              │ (recommended)   │ • Headings              │
│              │              │                 │ • Important text        │
│              │              │                 │ • Labels                │
│              │              │                 │ • Status/alerts         │
├──────────────┼──────────────┼─────────────────┼─────────────────────────┤
│ complete     │ 5K-10K       │ Deep analysis,  │ • Everything above      │
│              │              │ scraping        │ • All paragraphs        │
│              │              │                 │ • Semantic sections     │
│              │              │                 │ • All visible text      │
└──────────────┴──────────────┴─────────────────┴─────────────────────────┘
*/


// ============================================================================
// RECOMMENDED APPROACH FOR WEB AGENTS
// ============================================================================

/*
1. START with 'balanced' mode (default)
   - Provides context + actions
   - Reasonable token cost
   - Works for 90% of tasks

2. FALL BACK to 'complete' if:
   - Agent says "I can't find that information"
   - Need to extract data not in headings/labels
   - Doing accessibility analysis

3. USE 'minimal' only for:
   - Simple navigation tasks
   - Token budget is very limited
   - You have other sources of context

4. CUSTOMIZE for specific sites:
   - Increase minTextLength for verbose sites
   - Decrease viewportBuffer for infinite scroll
   - Set maxElements for performance
*/
