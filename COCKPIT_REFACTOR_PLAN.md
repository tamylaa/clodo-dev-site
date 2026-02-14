# Cockpit Scripts Modular Refactoring Plan

## Current State
- **File**: `cockpit-scripts.mjs` (1900+ lines)
- **Issue**: Massive template string is hard to debug and maintain
- **Errors**: Fixed template literal backticks and async/await syntax

## Modular Architecture

### Phase 1: Core Utilities (Completed)
These are foundation modules that all others depend on:

1. **modules/ui.mjs** - UI Helpers
   - `escH()` - HTML escaping
   - `rwStr()` - AI field extraction
   - `showToast()` - Toast notifications
   - `celebrate()` - Confetti animation
   - `copyText()` / `copySibling()` - Copy utilities
   - Modals (note modal, completion modal)

2. **modules/api.mjs** - API Communication
   - `callAPI()` - Fetch with retry logic (2 retries, exponential backoff)
   - Error handling with save status indicator
   - Button state management during API calls

3. **modules/keyboard.mjs** - Keyboard Shortcuts
   - Number keys (1=Pulse, 2=Action, 3=Explore, 4=AI)
   - ESC key for closing modals/views

### Phase 2: Navigation & Theme
4. **modules/theme.mjs** - Theme Management
   - Dark/light theme toggle with localStorage persistence
   - `toggleCockpitTheme()`

5. **modules/navigation.mjs** - View Switching
   - `switchView()` - Main view router
   - Lazy-loading for Explore charts and AI forecasts
   - List filtering and expansion
   - `exitActionView()`

### Phase 3: Complex Logic (Largest)
6. **modules/actions.mjs** - Priority & Action Flows
   - `startPriority()` - Begin priority task
   - `startQuickWin()` - Open quick win links
   - `renderCurrentPage()` - Page rendering
   - `renderPageCard()` - Detailed page layout with before/after comparisons
   - Step management and persistence
   - `actionDonePage()` / `actionSkipPage()` - Page completion
   - `allPagesComplete()` - Task completion flow
   - Pattern application to similar tasks
   - Progress tracking

### Phase 4: Data Visualization (Future)
7. **modules/explore.mjs** - Chart Rendering (TODO)
   - Keyword Opportunity Map (KOM) - Scatter plot
   - Sparkline trends
   - Geographic table
   - KPI trend chart
   - Chart filtering and interactivity

### Phase 5: AI Features (Future)
8. **modules/ai.mjs** - AI Features (TODO)
   - AI Chat interface
   - Forecast generation and rendering
   - Content rewrite generation
   - AI reasoning display

## Migration Strategy

### Step 1: File Organization ✓
```
src/visualization/cockpit/
├── cockpit-scripts.mjs          (Main file - imports modules)
└── modules/
    ├── ui.mjs                   ✓ Created
    ├── api.mjs                  ✓ Created
    ├── keyboard.mjs             ✓ Created
    ├── theme.mjs                ✓ Created
    ├── navigation.mjs           ✓ Created
    ├── actions.mjs              ✓ Created
    ├── explore.mjs              (TODO - charts)
    └── ai.mjs                   (TODO - AI features)
```

### Step 2: Import Structure
Main file imports and composes modules:
```javascript
import { getThemeCode } from './modules/theme.mjs';
import { getNavigationCode } from './modules/navigation.mjs';
// ... etc

export function getCockpitJS() {
  return `
    (function() {
      // Assemble modules
      ${getThemeCode()}
      ${getUICode()}
      ${getAPICode()}
      // ... etc
      
      // Remaining code that isn't yet modularized
      ${getRestOfCode()}
    })();
  `;
}
```

## Benefits of Modularization

1. **Easier Debugging**
   - Each module handles specific feature
   - Smaller files = easier to find issues
   - Can test modules independently

2. **Better Maintainability**
   - Clear separation of concerns
   - Related code grouped together
   - Easier to add features

3. **Code Reuse**
   - Modules can be used in other components
   - Helper functions available across system

4. **Gradual Refactoring**
   - Done incrementally, not all at once
   - Each phase can be tested and deployed
   - Lower risk of breaking changes

## Current Remaining Work

The following sections still need to be extracted:
- [ ] Explore Charts (renderExploreCharts, chart rendering functions)
- [ ] AI Features (chat,forecasts, rewrites)
- [ ] Lifecycle Funnel (  loadLifecycleSummary)
- [ ] Export/Share (  triggers, JSON export)
- [ ] Content operations (crawl, refresh triggers)
- [ ] Feedback handlers (dismiss check-in, apply to similar - FIXED)

## Testing Checklist

- [x] All modules have no async/await at top level
- [x] All backtick template literals use proper escaping
- [x] No arrow functions in template strings
- [x] All window.* functions properly attached
- [x] Event listeners use addEventListener, not onclick
- [ ] E2E test: View switching works
- [ ] E2E test: Priority flows work
- [ ] E2E test: API calls complete successfully
- [ ] E2E test: Charts load and render
- [ ] E2E test: AI features functional

## Deployment Strategy

1. **Phase 1**: Deploy UI + API + Keyboard (low risk)
2. **Phase 2**: Deploy Theme + Navigation (medium risk)
3. **Phase 3**: Deploy Actions (high risk - test thoroughly)
4. **Phase 4**: Deploy Charts (research/visualization)
5. **Phase 5**: Deploy AI (new features)

Each phase tested with `npm test` before deployment.
