# LazyFiller

a chrome extension that help user auto fill the browser forms and if it doesn't have that field data it learns from that for future autofill.

## Conclusion: First make the "fill + verify + remember" loop work, then consider AI

Your original architecture map is detailed enough, but the build plan is too heavy. For a **fast, automatic, learning-capable, reusable** Chrome autofill extension, the core insight is: **the hardest part of autofill isn't "writing values in," it's making the website's frontend framework believe the user actually typed those values, and ensuring that after a successful fill, the next visit doesn't require doing it all over again**.

Therefore, the build plan should converge to three things:

1. **Fill successfully**: Bypass React/Vue's value interception and trigger real input events.
2. **Verify successfully**: Check whether the framework state actually accepted the values, not just whether the DOM looks filled.
3. **Remember successfully**: After the user manually fills a field or corrects a value, record the "field fingerprint → value" mapping so the next visit can apply it directly.

AI (WebLLM/local/cloud) is an **optional accelerator** for "understanding unfamiliar fields," not a prerequisite for the first version.

## 1. Corrections to the Original Plan

Your original plan has two places that need adjustment.

**First place: "Fill React-controlled inputs" is marked as Partial, but it should be upgraded to a P0 must-solve item.**

Directly assigning `element.value = 'xxx'` gets intercepted and overwritten by React/Vue's internal state. The correct approach is to call the native setter on the prototype chain, then dispatch a bubbling `input` event:

```javascript
function setNativeValue(element, value) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    element.tagName === 'TEXTAREA' 
      ? HTMLTextAreaElement.prototype 
      : HTMLInputElement.prototype, 
    'value'
  ).set;
  nativeSetter.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}
```

Without this step, no matter how accurate the fill looks, the form submission will still report "field is empty".

**Second place: "Learn new information when the user fills missing fields" is too broad and needs to be narrowed to "explicit save + field fingerprint."**

Do not automatically capture every value the user types. Change it to: after the user manually fills an unrecognized field or corrects an auto-filled value, **the extension shows a small "Remember this?" prompt**, and only after the user clicks does it save. The saved content is not the page's full HTML, but a **field fingerprint** (domain + field label/name/type/placeholder combination) mapped to the value. On the next visit, if the fingerprint matches, apply it directly.

## 2. Adjusted Build Priority: Three Must-Work First, Everything Else Later

### P0: Must work, otherwise the product doesn't exist

| Module | Completion Criteria | Key Implementation |
| --- | --- | --- |
| **Field Detection** | Detect all `input`/`textarea`/`select` on standard HTML forms and React/Vue SPA forms | DOM traversal + MutationObserver + stability check (no DOM changes for 500ms before judging stable) |
| **Field Fingerprint** | Each field generates a stable ID | `domain + label文本 + name + type + placeholder` hash |
| **Profile Storage** | User can save name/email/phone/address etc. | `chrome.storage.local`, JSON structure |
| **Deterministic Matching** | Match based on fingerprint + label keywords | Rule table: `email`/`phone`/`name`/`address` etc. |
| **Fill Execution** | Values written and framework recognizes them | Native setter + bubbling input/change events |
| **Fill Verification** | Read back value after fill, judge success/failure | Compare `element.value` with expected value; failure marks "needs manual confirmation" |
| **Manual Save Workflow** | After user manually fills, popup "Remember" | Only save after user clicks; exclude password/OTP/payment fields |

### P1: Makes "learning" truly work

| Module | Completion Criteria |
| --- | --- |
| **Domain-level Field Mapping Memory** | On the same website, next visit to the same fingerprint field auto-applies the last saved value |
| **Correction Learning** | After user modifies an auto-filled value, prompt whether to update the mapping |
| **Multi-step Form Support** | After each step's DOM stabilizes, detect new fields and fill them |
| **Fill Preview** | Before filling, show which fields will be filled with what values, and which are uncertain |

### P2: AI and Extensions

| Module | Positioning |
| --- | --- |
| **WebLLM / Local Model** | Only used for "unfamiliar field semantic matching," not for generating values |
| **Cloud Provider** | User-supplied key, direct connection, not through your backend |
| **Backend** | Not needed in the first version |

## 3. The Core Loop: What Happens from Click to "Next Visit Auto-Apply"

```
User clicks "Fill this page"
  → Detect fields (including dynamically loaded)
  → Generate fingerprint for each field
  → Query local profile + domain mapping memory
  → Matched: prepare value
  → Unmatched: mark "uncertain" (do not fabricate)
  → Show preview: matched N, uncertain M
  → User confirms
  → Execute fill: native setter + dispatch events
  → Verify: read back value, check consistency
  → Report: success X, failure Y, skipped Z
  → User manually fills remaining fields
  → Popup "Remember these newly filled fields?"
  → User clicks remember → save fingerprint → value mapping
  → Next visit to same domain: automatic matching hits, fill directly
```

The key to this loop is **the verification step**. Many autofill extensions stop after writing values and consider it done. You need to read back after writing. If the framework overwrites the value back, or the value disappears after submission, the verification step will catch it and mark it as "failed," not "successful".

## 4. Field Fingerprint Design: The Foundation for "Learning"

Without fingerprints, "learning" is just storing the entire page's HTML, which is unreliable and privacy-risky.

Recommended fingerprint composition:

```
fingerprint = hash(
  domain +
  field.label文本(trim, lowercase) +
  field.name +
  field.type +
  field.placeholder文本(trim, lowercase)
)
```

For example, on a job application site:

```
linkedin.com + "first name" + "firstName" + "text" + "enter first name"
```

On the next visit, even if the page's DOM structure has changed, as long as the label and name are the same, the same fingerprint can be generated and the saved value applied.

**The value of fingerprints is**: it turns "website-specific" into "field-semantic-specific." The same `email` field, whether on a job site or a shopping site, has the same fingerprint core (label + type), and only the domain differentiates priority.

## 5. What Not to Do (and Why)

| Don't do | Reason |
| --- | --- |
| Automatically capture all user input | Privacy risk; users will uninstall |
| Fill CAPTCHA | Cannot be reliably automated |
| Auto-submit forms | One mistake can cause irreversible consequences |
| Rely on AI to generate values | AI doesn't know your real phone number/address; fabricated values are worse than not filling |
| Store API keys in `chrome.storage.local` as a "secure vault" | Extension storage is not a secure vault |
| Promise "works on all websites" | Canvas forms, closed Shadow DOM, cross-origin iframes have hard limitations |

## 6. Minimal File Structure (Starting from Here)

```
form-filler/
├── manifest.json              # MV3, permissions: activeTab, storage, scripting
├── content/
│   ├── detector.js            # Field detection + MutationObserver
│   ├── fingerprinter.js       # Field fingerprint generation
│   ├── filler.js              # Native setter + event dispatch
│   └── verifier.js            # Post-fill readback verification
├── popup/
│   ├── popup.html             # Profile editing + fill preview + remember prompt
│   └── popup.js
├── background/
│   └── service_worker.js      # Message routing, storage management
├── core/
│   ├── profile.js             # Profile CRUD
│   ├── matcher.js             # Deterministic matching
│   └── memory.js              # Domain mapping memory
└── shared/
    └── constants.js
```

No backend directory, no providers directory, no WebLLM dependency. First make the above run.

## 7. Acceptance Criteria (Definition of Done)

Before entering P1, the following must all pass:

| Test | Expected |
| --- | --- |
| Standard HTML form | All fields detected, correctly filled, verified successful |
| React controlled form | After fill, click submit, framework does not report "empty" |
| Vue controlled form | Same as above |
| Dynamically loaded form (SPA) | After page load 2 seconds, click fill, fields detected and filled |
| Unknown field (no profile data) | Marked "uncertain," does not fabricate value |
| User manually fills and clicks remember | Next visit to same domain, this field auto-applies |
| User modifies auto-filled value | Popup asks "update memory?" |
| After fill, framework overwrites value back | Verification step reports "fill failed," does not falsely report success |
| Password/OTP fields | Automatically skipped, not saved, not filled |

After all pass, then consider whether WebLLM is needed to solve the "unfamiliar field semantic matching" problem. At that point, AI is icing on the cake, not a life-saving straw.
