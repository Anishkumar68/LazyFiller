# LazyFiller — Code Review & Improvement Feedback

A thorough review of the current v1.0.0 implementation against [README.md](file:///home/devak/Desktop/LazyFiller/README.md) and real-world Chrome extension behavior.

---

## 1. Critical Bugs & Logic Issues

### 1.1 `fullName` Rule Shadows `company` (and Other `* Name` Fields)
- **Where**: [shared/constants.js](file:///home/devak/Desktop/LazyFiller/shared/constants.js#L118-L163) & [core/matcher.js](file:///home/devak/Desktop/LazyFiller/core/matcher.js#L69-L108)
- **Issue**: `FIELD_RULES` is evaluated sequentially in array order. `fullName` is placed *before* `company` and includes the broad keyword `'name'`. As a result, a field labeled `"Company Name"` or `"Organization Name"` matches `fullName` (`'name'`) before reaching `company` (`'company'`). Similarly, `"Username"` or `"Project Name"` will falsely match `fullName`.
- **Fix**:
  - Move specific rules (`company`, `firstName`, `lastName`, `linkedin`, `github`) above `fullName`.
  - Remove generic `'name'` from `fullName` or restrict `'name'` to exact label/name matches (`label === 'name' || name === 'name'`), and add negative keyword guards (e.g. `username`, `user name`, `company`, `project`, `cardholder`).

### 1.2 Radio Buttons (`input[type="radio"]`) Are Not Supported
- **Where**: [content/detector.js](file:///home/devak/Desktop/LazyFiller/content/detector.js#L43-L60) & [content/filler.js](file:///home/devak/Desktop/LazyFiller/content/filler.js#L69-L120)
- **Issue**: `detector.js` collects each radio input individually, and `filler.js` has branches only for `checkbox` and `SELECT`. For a radio button, `setNativeValue` calls the `value` setter instead of setting `checked = true` on the matching radio in the group, which mutates the radio's `value` attribute instead of selecting it.
- **Fix**: Group radio inputs by `name` (or handle `type === 'radio'` in `filler.js` / `verifier.js` by matching `element.value` or its label text and setting `checked` via `HTMLInputElement.prototype.checked` setter).

### 1.3 Verification Report Is Hidden Below the Fold in the Popup
- **Where**: [popup/popup.html](file:///home/devak/Desktop/LazyFiller/popup/popup.html#L72-L77) & [popup/popup.js](file:///home/devak/Desktop/LazyFiller/popup/popup.js#L194-L229)
- **Issue**: After clicking **Fill**, `verificationBox` is appended below `matchedSection` and `uncertainSection`. On forms with >5 fields, the user cannot see the verification result without scrolling down.
- **Fix**: Show a prominent verification status banner at the top of the Fill panel AND update each field row's badge inline (`Verified` / `Failed`) so results are immediately visible.

### 1.4 `loadMemoryView()` Runs Before `currentDomain` Is Known on Popup Open
- **Where**: [popup/popup.js](file:///home/devak/Desktop/LazyFiller/popup/popup.js#L351)
- **Issue**: `Promise.all([loadProfileForm(), loadMemoryView(), scanCurrentTab()])` runs `loadMemoryView()` in parallel with `scanCurrentTab()`, so `currentDomain` is still `''` during initial render—meaning `clearDomainBtn` stays hidden until the user clicks the Memory tab.
- **Fix**: Wait for `scanCurrentTab()` (or pass domain) before updating `clearDomainBtn`, or refresh it when `scanCurrentTab()` resolves.

---

## 2. Missing Features & UX Gaps

### 2.1 Multi-Step Form & SPA Route Change Support (README P1)
- **Where**: [content/content.js](file:///home/devak/Desktop/LazyFiller/content/content.js)
- **Gap**: Scanning only happens on manual popup open or clicking **Rescan**. On multi-step forms (e.g., Step 1 → Next → Step 2) or SPAs using `history.pushState`, new fields appear without resetting `lastFilledValues` or alerting the user.
- **Improvement**: Watch for major form DOM transitions / URL changes in `content.js`, clear stale `lastFilledValues` on route change, and optionally show a subtle "New form step detected" state.

### 2.2 Settings Tab / Floating Prompt Toggle
- **Where**: [shared/constants.js](file:///home/devak/Desktop/LazyFiller/shared/constants.js#L43-L46) & [popup/popup.html](file:///home/devak/Desktop/LazyFiller/popup/popup.html)
- **Gap**: `DEFAULT_SETTINGS` (`showFloatingPrompt`, `stabilityDelayMs`) is defined in `constants.js` but never read by `content.js` or configurable in the popup.
- **Improvement**: Add a lightweight Settings section (in Profile or a gear popover) to toggle the floating "Remember?" toast and adjust DOM stability delay.

### 2.3 Inline Value Editing & Quick-Save to Profile
- **Where**: [popup/popup.js](file:///home/devak/Desktop/LazyFiller/popup/popup.js#L118-L185)
- **Gap**:
  - Users cannot edit a matched value inline in the Fill preview before clicking **Fill**.
  - When an `uncertain` field shows `Set LinkedIn` (because `profile.linkedin` is empty), clicking it only highlights the field on the page instead of letting the user jump to the Profile tab or fill it right there.

### 2.4 Profile Export / Import (JSON)
- **Gap**: Users with detailed profiles and learned domain memories have no way to back up or transfer their `chrome.storage.local` data across machines/browsers.
- **Improvement**: Add **Export JSON** / **Import JSON** buttons in the Profile or Memory tab.

### 2.5 Per-Field Selection in the Floating "Remember?" Toast
- **Where**: [content/content.js](file:///home/devak/Desktop/LazyFiller/content/content.js#L254-L355)
- **Gap**: The in-page toast only offers **Remember** (all) or **Ignore** (all). If a user filled 3 fields and only wants to remember 1 of them, they have to accept all and delete the others in the popup.

---

## 3. Edge Cases & Framework Compatibility

### 3.1 Manual Input Tracking Relies Only on `change` Event
- **Where**: [content/content.js](file:///home/devak/Desktop/LazyFiller/content/content.js#L387)
- **Issue**: `document.addEventListener('change', handleUserFieldCommit, true)` misses edits if the user types into an input and immediately clicks **Submit** (or presses Enter) without blurring the input first, or if a custom framework swallows `change`.
- **Fix**: Also listen to `input` (debounced per element) and `submit` (capturing current values on form submit), while still strictly excluding sensitive fields and requiring `isTrusted` or user-focus context.

### 3.2 `InputEvent` vs `Event` for Modern Frameworks
- **Where**: [content/filler.js](file:///home/devak/Desktop/LazyFiller/content/filler.js#L35-L43)
- **Issue**: Dispatching `new Event('input', { bubbles: true })` works for React/Vue, but some libraries (e.g., masked inputs, Angular reactive forms, or rich inputs) check `event instanceof InputEvent` or `event.inputType`.
- **Fix**: Dispatch `InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: stringVal })` when `InputEvent` is available, falling back to `Event`.

### 3.3 Same-Origin / Embedded Iframe Forms
- **Where**: [manifest.json](file:///home/devak/Desktop/LazyFiller/manifest.json#L28-L41)
- **Issue**: `content_scripts` does not specify `all_frames: true`, so forms inside iframes (common in job portals like Greenhouse/Lever/Workday) are not detected.
- **Fix**: Evaluate enabling `all_frames: true` with top-frame coordination for the floating toast and popup aggregation.

---

## 4. Testing Gaps

- **Current**: [tests/run_tests.js](file:///home/devak/Desktop/LazyFiller/tests/run_tests.js) covers `manifest.json`, `Fingerprinter`, `Profile`, `Memory`, `Matcher`, and basic `Filler`/`Verifier` with plain JS mock objects (6 tests).
- **Missing**:
  - Real DOM tests (e.g., `Detector.scanFields`, `Fingerprinter.extractLabelText` with `<label for>`, wrapping `<label>`, `aria-labelledby`, open Shadow DOM).
  - End-to-end verification against a real React-controlled form and Vue-controlled form (to prove the acceptance criteria in `README.md` Section 7).
  - Unit tests for `SELECT` option matching, `checkbox` handling, and `radio` group handling.

---

## 5. Proposed Improvement Order

1. **Fix Matcher rule ordering & negative keywords** (`company` vs `fullName`, `username` guard) + add tests.
2. **Add `radio` group support** in `detector.js`, `filler.js`, `verifier.js`.
3. **Improve `Filler` (`InputEvent`) & `content.js` (`input`/`submit` commit tracking + SPA route change handling)**.
4. **Upgrade Popup UX**: inline verification badges + top summary banner, clickable `Set <Field>` jump to Profile, `clearDomainBtn` sync fix, Settings toggle for floating toast, and JSON Export/Import.
5. **Expand automated test suite** with DOM-level tests for `Detector`, `Fingerprinter`, `SELECT`/`checkbox`/`radio`, and a simulated React controlled-input test.
