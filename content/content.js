(function (root) {
  'use strict';

  if (root.__lazyFillerContentLoaded) return;
  root.__lazyFillerContentLoaded = true;

  const { Constants, Matcher, Detector, Filler, Verifier, Fingerprinter } = root.LazyFiller;
  const { MESSAGE_TYPES, STORAGE_KEYS, DEFAULT_SETTINGS } = Constants;

  let currentElementMap = new Map();
  let lastFilledValues = new Map(); // fieldKey -> { value, meta }
  let pendingLearnMap = new Map();  // fingerprint -> { fingerprint, domain, label, name, type, placeholder, value, isCorrection }
  let cachedDomainMemory = {};
  let cachedSettings = { ...DEFAULT_SETTINGS };
  let isApplyingAutofill = false;
  let toastHost = null;
  let lastUrl = location.href;
  const inputDebounceTimers = new WeakMap();

  function getDomain() {
    return Fingerprinter.normalizeDomain(location.hostname || 'localhost');
  }

  function resetRouteStateIfNeeded() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      lastFilledValues.clear();
      pendingLearnMap.clear();
      notifyBadge();
      renderToast();
    }
  }

  async function loadProfileAndMemory() {
    const domain = getDomain();
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.PROFILE,
      STORAGE_KEYS.MEMORY,
      STORAGE_KEYS.SETTINGS
    ]);
    const profile = data[STORAGE_KEYS.PROFILE] || {};
    const allMemory = data[STORAGE_KEYS.MEMORY] || {};
    const domainMemory = allMemory[domain] || {};
    cachedDomainMemory = domainMemory;
    cachedSettings = { ...DEFAULT_SETTINGS, ...(data[STORAGE_KEYS.SETTINGS] || {}) };
    return { domain, profile, domainMemory, settings: cachedSettings };
  }

  async function scanPage() {
    resetRouteStateIfNeeded();
    const { domain, profile, domainMemory, settings } = await loadProfileAndMemory();
    await Detector.waitForStableDOM({
      stabilityDelayMs: Math.min(Number(settings.stabilityDelayMs) || 350, 1000),
      maxWaitMs: 1800
    });
    const { fields, elementMap } = Detector.scanFields(document, domain);
    currentElementMap = elementMap;

    const items = Matcher.matchFields(fields, profile, domainMemory).map(({ field, match }) => ({
      field,
      match
    }));

    return {
      domain,
      url: location.href,
      items,
      pendingLearn: Array.from(pendingLearnMap.values())
    };
  }

  async function executeFill(requestedFieldKeys, customValues) {
    const { domain, profile, domainMemory } = await loadProfileAndMemory();
    const { fields, elementMap } = Detector.scanFields(document, domain);
    currentElementMap = elementMap;

    const matchedItems = Matcher.matchFields(fields, profile, domainMemory);
    const allowedSet = Array.isArray(requestedFieldKeys) ? new Set(requestedFieldKeys) : null;
    const overrides = customValues && typeof customValues === 'object' ? customValues : {};

    const results = [];
    const toVerify = [];

    isApplyingAutofill = true;
    try {
      for (const { field, match } of matchedItems) {
        if (match.status === 'skipped') {
          results.push({
            fieldKey: field.fieldKey,
            fingerprint: field.fingerprint,
            label: field.label || field.name || field.placeholder || field.type,
            status: 'skipped',
            reason: match.reason
          });
          continue;
        }

        const hasOverride = Object.prototype.hasOwnProperty.call(overrides, field.fieldKey);
        if (match.status !== 'matched' && !hasOverride) {
          results.push({
            fieldKey: field.fieldKey,
            fingerprint: field.fingerprint,
            label: field.label || field.name || field.placeholder || field.type,
            status: 'uncertain',
            reason: match.reason
          });
          continue;
        }

        if (allowedSet && !allowedSet.has(field.fieldKey)) {
          results.push({
            fieldKey: field.fieldKey,
            fingerprint: field.fingerprint,
            label: field.label || field.name || field.placeholder || field.type,
            status: 'skipped',
            reason: 'unchecked_by_user'
          });
          continue;
        }

        const targetValue = hasOverride ? overrides[field.fieldKey] : match.value;
        const el = elementMap.get(field.fieldKey);
        const fillRes = Filler.setNativeValue(el, targetValue);
        if (!fillRes.applied) {
          results.push({
            fieldKey: field.fieldKey,
            fingerprint: field.fingerprint,
            label: field.label || field.name || field.placeholder || field.type,
            status: 'failed',
            reason: fillRes.reason
          });
          continue;
        }

        toVerify.push({
          fieldKey: field.fieldKey,
          fingerprint: field.fingerprint,
          label: field.label || field.name || field.placeholder || field.type,
          element: el,
          expectedValue: fillRes.expectedValue,
          meta: field
        });
      }
    } finally {
      setTimeout(() => {
        isApplyingAutofill = false;
      }, 120);
    }

    const verified = await Verifier.verifyBatchAfterTick(toVerify, 60);
    for (let i = 0; i < verified.length; i++) {
      const v = verified[i];
      const item = toVerify[i];
      if (v.ok) {
        lastFilledValues.set(item.fieldKey, {
          value: v.actualValue,
          meta: item.meta
        });
      }
      results.push({
        fieldKey: v.fieldKey,
        fingerprint: v.fingerprint,
        label: v.label,
        status: v.ok ? 'success' : 'failed',
        reason: v.reason,
        expectedValue: v.expectedValue,
        actualValue: v.actualValue
      });
    }

    const summary = {
      success: results.filter((r) => r.status === 'success').length,
      failed: results.filter((r) => r.status === 'failed').length,
      uncertain: results.filter((r) => r.status === 'uncertain').length,
      skipped: results.filter((r) => r.status === 'skipped').length
    };

    return { results, summary };
  }

  function highlightField(fieldKey) {
    const ref = currentElementMap.get(fieldKey);
    const el = Array.isArray(ref) ? ref[0] : ref;
    if (!el || typeof el.scrollIntoView !== 'function') return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const prevOutline = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = '2px solid #ff5e00';
    el.style.outlineOffset = '2px';
    setTimeout(() => {
      el.style.outline = prevOutline;
      el.style.outlineOffset = prevOffset;
    }, 1600);
    return true;
  }

  function notifyBadge() {
    try {
      chrome.runtime.sendMessage({
        type: MESSAGE_TYPES.UPDATE_BADGE,
        count: pendingLearnMap.size
      });
    } catch (_) {
      // Ignore if extension context is invalidated
    }
  }

  async function savePendingLearn(fingerprints) {
    const domain = getDomain();
    const targetSet = Array.isArray(fingerprints) ? new Set(fingerprints) : null;
    const toSave = [];

    for (const [fp, entry] of pendingLearnMap.entries()) {
      if (!targetSet || targetSet.has(fp)) {
        toSave.push(entry);
        pendingLearnMap.delete(fp);
      }
    }

    if (toSave.length > 0) {
      await chrome.runtime.sendMessage({
        type: MESSAGE_TYPES.SAVE_LEARNED_FIELDS,
        domain,
        entries: toSave
      });
      for (const saved of toSave) {
        cachedDomainMemory[saved.fingerprint] = { value: saved.value };
      }
    }

    notifyBadge();
    renderToast();
    return { savedCount: toSave.length, remaining: Array.from(pendingLearnMap.values()) };
  }

  function dismissPendingLearn(fingerprints) {
    if (Array.isArray(fingerprints)) {
      for (const fp of fingerprints) pendingLearnMap.delete(fp);
    } else {
      pendingLearnMap.clear();
    }
    notifyBadge();
    renderToast();
    return { remaining: Array.from(pendingLearnMap.values()) };
  }

  function renderToast() {
    const items = Array.from(pendingLearnMap.values());
    if (items.length === 0 || !cachedSettings.showFloatingPrompt) {
      if (toastHost) {
        toastHost.remove();
        toastHost = null;
      }
      return;
    }

    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.setAttribute('data-lazyfiller-ui', 'true');
      toastHost.style.cssText =
        'position:fixed;bottom:18px;right:18px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;';
      const shadow = toastHost.attachShadow({ mode: 'open' });
      shadow.innerHTML = `
        <style>
          .lf-toast {
            width: 316px;
            background: #16161d;
            color: #f1f1f3;
            border: 1px solid #2c2c3a;
            border-left: 3px solid #ff5e00;
            border-radius: 10px;
            padding: 12px 14px;
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
            font-size: 13px;
            line-height: 1.4;
          }
          .lf-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 6px;
          }
          .lf-title {
            font-weight: 600;
            color: #ff9e66;
            font-size: 12px;
            letter-spacing: 0.02em;
            text-transform: uppercase;
          }
          .lf-close {
            background: transparent;
            border: none;
            color: #93939f;
            cursor: pointer;
            font-size: 15px;
            padding: 0 4px;
          }
          .lf-close:hover { color: #f1f1f3; }
          .lf-body {
            color: #e4e4e7;
            margin-bottom: 10px;
            font-size: 12.5px;
          }
          .lf-list {
            list-style: none;
            margin: 6px 0 0;
            padding: 0;
            color: #aeaeb7;
            font-size: 12px;
            max-height: 120px;
            overflow-y: auto;
          }
          .lf-list li {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 2px 0;
          }
          .lf-list input[type="checkbox"] {
            accent-color: #ff5e00;
            cursor: pointer;
          }
          .lf-actions {
            display: flex;
            gap: 8px;
            justify-content: flex-end;
          }
          .lf-btn {
            border-radius: 6px;
            padding: 6px 10px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            border: 1px solid transparent;
          }
          .lf-btn-ghost {
            background: #2c2c3a;
            color: #e4e4e7;
            border-color: #424257;
          }
          .lf-btn-ghost:hover { background: #424257; }
          .lf-btn-primary {
            background: #ff5e00;
            color: #111113;
          }
          .lf-btn-primary:hover { background: #ff7e33; }
        </style>
        <div class="lf-toast" role="dialog" aria-label="LazyFiller Remember Prompt">
          <div class="lf-header">
            <span class="lf-title">LazyFiller · Remember?</span>
            <button class="lf-close" id="lf-dismiss" title="Dismiss">&times;</button>
          </div>
          <div class="lf-body">
            <div id="lf-summary"></div>
            <ul class="lf-list" id="lf-items"></ul>
          </div>
          <div class="lf-actions">
            <button class="lf-btn lf-btn-ghost" id="lf-ignore">Ignore</button>
            <button class="lf-btn lf-btn-primary" id="lf-remember">Remember</button>
          </div>
        </div>
      `;

      shadow.getElementById('lf-dismiss').addEventListener('click', () => dismissPendingLearn());
      shadow.getElementById('lf-ignore').addEventListener('click', () => dismissPendingLearn());
      shadow.getElementById('lf-remember').addEventListener('click', () => {
        const checked = Array.from(shadow.querySelectorAll('#lf-items input[type="checkbox"]:checked')).map(
          (cb) => cb.dataset.fp
        );
        if (checked.length > 0) {
          savePendingLearn(checked);
        } else {
          dismissPendingLearn();
        }
      });

      (document.body || document.documentElement).appendChild(toastHost);
    }

    const shadow = toastHost.shadowRoot;
    const hasCorrection = items.some((i) => i.isCorrection);
    shadow.getElementById('lf-summary').textContent = hasCorrection
      ? `Update remembered value for ${items.length} field${items.length > 1 ? 's' : ''}?`
      : `Remember ${items.length} newly filled field${items.length > 1 ? 's' : ''} for ${getDomain()}?`;

    const listEl = shadow.getElementById('lf-items');
    listEl.innerHTML = '';
    for (const item of items) {
      const li = document.createElement('li');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.dataset.fp = item.fingerprint;

      const lbl = document.createElement('span');
      const name = item.label || item.name || item.placeholder || item.type;
      lbl.textContent = `${name}: "${item.value.slice(0, 26)}${item.value.length > 26 ? '…' : ''}"`;

      li.append(cb, lbl);
      listEl.appendChild(li);
    }
  }

  function extractCommitMetadata(el, domain) {
    const tag = (el.tagName || '').toUpperCase();
    const type = (el.type || '').toLowerCase();

    if (tag === 'INPUT' && type === 'radio' && el.name) {
      const group = Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`));
      const label =
        el.closest?.('fieldset')?.querySelector('legend')?.textContent?.trim() ||
        el.getAttribute('aria-label') ||
        el.name;
      const fingerprint = Fingerprinter.generateFingerprint({
        domain,
        label,
        name: el.name,
        type: 'radio',
        placeholder: ''
      });
      const checked = group.find((r) => r.checked);
      return {
        meta: {
          fingerprint,
          domain,
          label,
          name: el.name,
          type: 'radio',
          placeholder: ''
        },
        val: checked ? String(checked.value || '').trim() : ''
      };
    }

    const meta = Detector.extractFieldMetadata(el, domain, document);
    const val = Verifier.readElementValue(el).trim();
    return { meta, val };
  }

  function recordFieldEdit(el) {
    if (isApplyingAutofill || !el || !el.tagName) return;
    const tag = el.tagName.toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
    if (!Detector.isElementVisible(el)) return;

    const domain = getDomain();
    const { meta, val } = extractCommitMetadata(el, domain);
    if (Matcher.isSensitiveField(meta) || Matcher.isSearchField(meta)) return;
    if (!val || (meta.type === 'checkbox' && val === 'false')) return;

    let isCorrection = false;
    for (const [, filled] of lastFilledValues.entries()) {
      if (filled.meta.fingerprint === meta.fingerprint && filled.value !== val) {
        isCorrection = true;
        break;
      }
    }
    if (!isCorrection && cachedDomainMemory[meta.fingerprint] && cachedDomainMemory[meta.fingerprint].value !== val) {
      isCorrection = true;
    }

    pendingLearnMap.set(meta.fingerprint, {
      fingerprint: meta.fingerprint,
      domain,
      label: meta.label,
      name: meta.name,
      type: meta.type,
      placeholder: meta.placeholder,
      value: val,
      isCorrection
    });

    notifyBadge();
    renderToast();
  }

  function handleUserFieldCommit(event) {
    if (!event.isTrusted) return;
    recordFieldEdit(event.target);
  }

  function handleUserFieldInput(event) {
    if (isApplyingAutofill || !event.isTrusted) return;
    const el = event.target;
    if (!el || !el.tagName) return;
    const prev = inputDebounceTimers.get(el);
    if (prev) clearTimeout(prev);
    inputDebounceTimers.set(
      el,
      setTimeout(() => {
        recordFieldEdit(el);
      }, 700)
    );
  }

  function handleFormSubmit(event) {
    const form = event.target;
    if (!form || typeof form.querySelectorAll !== 'function') return;
    const controls = form.querySelectorAll('input, textarea, select');
    controls.forEach((el) => {
      if (el === document.activeElement || (el.value && el.value.trim())) {
        // Only capture if user interacted or activeElement
        if (el === document.activeElement) {
          recordFieldEdit(el);
        }
      }
    });
  }

  document.addEventListener('change', handleUserFieldCommit, true);
  document.addEventListener('input', handleUserFieldInput, true);
  document.addEventListener('submit', handleFormSubmit, true);
  window.addEventListener('popstate', resetRouteStateIfNeeded);
  window.addEventListener('hashchange', resetRouteStateIfNeeded);

  // Load initial settings/memory for toast behavior
  loadProfileAndMemory().catch(() => {});

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === MESSAGE_TYPES.SCAN_PAGE) {
      scanPage()
        .then((res) => sendResponse({ ok: true, data: res }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message.type === MESSAGE_TYPES.EXECUTE_FILL) {
      executeFill(message.fieldKeys, message.customValues)
        .then((res) => sendResponse({ ok: true, data: res }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message.type === MESSAGE_TYPES.HIGHLIGHT_FIELD) {
      const ok = highlightField(message.fieldKey);
      sendResponse({ ok });
      return false;
    }

    if (message.type === MESSAGE_TYPES.GET_PENDING_LEARN) {
      sendResponse({ ok: true, data: Array.from(pendingLearnMap.values()) });
      return false;
    }

    if (message.type === MESSAGE_TYPES.SAVE_LEARNED_FIELDS) {
      savePendingLearn(message.fingerprints)
        .then((res) => sendResponse({ ok: true, data: res }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message.type === MESSAGE_TYPES.DISMISS_LEARNED_FIELDS) {
      const res = dismissPendingLearn(message.fingerprints);
      sendResponse({ ok: true, data: res });
      return false;
    }

    return false;
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
