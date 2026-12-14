/* global chrome */
(function () {
  'use strict';

  const { Constants } = globalThis.LazyFiller;
  const { MESSAGE_TYPES, DEFAULT_PROFILE, PROFILE_FIELD_LABELS, STORAGE_KEYS } = Constants;

  let activeTabId = null;
  let currentDomain = '';
  let scannedItems = [];

  const el = {
    domainPill: document.getElementById('domainPill'),
    rescanBtn: document.getElementById('rescanBtn'),
    tabs: document.querySelectorAll('.tab'),
    panels: document.querySelectorAll('.panel'),
    learnBanner: document.getElementById('learnBanner'),
    learnCount: document.getElementById('learnCount'),
    learnList: document.getElementById('learnList'),
    saveLearnBtn: document.getElementById('saveLearnBtn'),
    dismissLearnBtn: document.getElementById('dismissLearnBtn'),
    statMatched: document.getElementById('statMatched'),
    statUncertain: document.getElementById('statUncertain'),
    statSkipped: document.getElementById('statSkipped'),
    pageNotice: document.getElementById('pageNotice'),
    verifyBanner: document.getElementById('verifyBanner'),
    matchedSection: document.getElementById('matchedSection'),
    matchedList: document.getElementById('matchedList'),
    toggleAllBtn: document.getElementById('toggleAllBtn'),
    uncertainSection: document.getElementById('uncertainSection'),
    uncertainList: document.getElementById('uncertainList'),
    fillBtn: document.getElementById('fillBtn'),
    profileForm: document.getElementById('profileForm'),
    profileFields: document.getElementById('profileFields'),
    profileStatus: document.getElementById('profileStatus'),
    settingFloatingPrompt: document.getElementById('settingFloatingPrompt'),
    exportDataBtn: document.getElementById('exportDataBtn'),
    importDataBtn: document.getElementById('importDataBtn'),
    importFileInput: document.getElementById('importFileInput'),
    memoryCount: document.getElementById('memoryCount'),
    memorySubtitle: document.getElementById('memorySubtitle'),
    clearDomainBtn: document.getElementById('clearDomainBtn'),
    memoryContainer: document.getElementById('memoryContainer')
  };

  function sendRuntime(message) {
    return chrome.runtime.sendMessage(message);
  }

  async function ensureContentScriptsAndSend(tabId, message) {
    try {
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (_) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [
          'shared/constants.js',
          'core/matcher.js',
          'content/fingerprinter.js',
          'content/detector.js',
          'content/filler.js',
          'content/verifier.js',
          'content/content.js'
        ]
      });
      return chrome.tabs.sendMessage(tabId, message);
    }
  }

  function switchTab(tabName) {
    el.tabs.forEach((t) => {
      const active = t.dataset.tab === tabName;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    el.panels.forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${tabName}`);
    });
    if (tabName === 'memory') {
      loadMemoryView();
    }
  }

  function fieldDisplayName(field) {
    return field.label || field.placeholder || field.name || field.id || field.type || 'Field';
  }

  function renderLearnBanner(pendingLearn) {
    if (!Array.isArray(pendingLearn) || pendingLearn.length === 0) {
      el.learnBanner.classList.add('hidden');
      return;
    }
    el.learnBanner.classList.remove('hidden');
    el.learnCount.textContent = String(pendingLearn.length);
    el.learnList.innerHTML = '';
    for (const item of pendingLearn) {
      const li = document.createElement('li');
      const name = item.label || item.name || item.placeholder || item.type;
      li.textContent = `${name} → "${item.value}"${item.isCorrection ? ' (update)' : ''}`;
      el.learnList.appendChild(li);
    }
  }

  function renderScanResults(data) {
    currentDomain = data.domain || '';
    el.domainPill.textContent = currentDomain || 'current page';
    scannedItems = data.items || [];

    renderLearnBanner(data.pendingLearn || []);

    const matched = scannedItems.filter((i) => i.match.status === 'matched');
    const uncertain = scannedItems.filter((i) => i.match.status === 'uncertain');
    const skipped = scannedItems.filter((i) => i.match.status === 'skipped');

    el.statMatched.textContent = String(matched.length);
    el.statUncertain.textContent = String(uncertain.length);
    el.statSkipped.textContent = String(skipped.length);

    el.matchedList.innerHTML = '';
    el.uncertainList.innerHTML = '';
    el.verifyBanner.classList.add('hidden');
    el.verifyBanner.classList.remove('has-failures');

    if (scannedItems.length === 0) {
      el.pageNotice.textContent = 'No visible form fields detected on this page.';
      el.pageNotice.classList.remove('hidden');
      el.matchedSection.classList.add('hidden');
      el.uncertainSection.classList.add('hidden');
      el.fillBtn.disabled = true;
      el.fillBtn.textContent = 'Fill Page';
      return;
    }

    el.pageNotice.classList.add('hidden');
    el.matchedSection.classList.toggle('hidden', matched.length === 0);
    el.uncertainSection.classList.toggle('hidden', uncertain.length === 0);

    for (const { field, match } of matched) {
      const li = document.createElement('li');
      li.className = 'field-item';
      li.dataset.fieldKey = field.fieldKey;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.dataset.fieldKey = field.fieldKey;
      cb.addEventListener('change', updateFillButtonCount);

      const main = document.createElement('div');
      main.className = 'field-main';

      const top = document.createElement('div');
      top.className = 'field-top';
      top.addEventListener('click', () => {
        ensureContentScriptsAndSend(activeTabId, {
          type: MESSAGE_TYPES.HIGHLIGHT_FIELD,
          fieldKey: field.fieldKey
        });
      });

      const nameSpan = document.createElement('span');
      nameSpan.className = 'field-name';
      nameSpan.textContent = fieldDisplayName(field);

      const badge = document.createElement('span');
      badge.className = `badge ${match.source === 'memory' ? 'badge-memory' : 'badge-profile'}`;
      badge.dataset.role = 'status-badge';
      badge.textContent = match.source === 'memory' ? 'Memory' : 'Profile';

      top.append(nameSpan, badge);

      const valInput = document.createElement('input');
      valInput.type = 'text';
      valInput.className = 'field-inline-input';
      valInput.value = match.value;
      valInput.dataset.fieldKey = field.fieldKey;
      valInput.dataset.originalValue = match.value;

      main.append(top, valInput);
      li.append(cb, main);
      el.matchedList.appendChild(li);
    }

    for (const { field, match } of uncertain) {
      const li = document.createElement('li');
      li.className = 'field-item';

      const main = document.createElement('div');
      main.className = 'field-main';
      main.addEventListener('click', () => {
        ensureContentScriptsAndSend(activeTabId, {
          type: MESSAGE_TYPES.HIGHLIGHT_FIELD,
          fieldKey: field.fieldKey
        });
      });

      const top = document.createElement('div');
      top.className = 'field-top';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'field-name';
      nameSpan.textContent = fieldDisplayName(field);

      const badge = document.createElement('span');
      if (match.reason === 'empty_profile_value' && match.suggestedProfileKey) {
        badge.className = 'badge badge-uncertain badge-action';
        badge.textContent = `Set ${PROFILE_FIELD_LABELS[match.suggestedProfileKey] || match.suggestedProfileKey}`;
        badge.title = 'Open Profile tab to set this value';
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          switchTab('profile');
          const targetInput = document.getElementById(`pf-${match.suggestedProfileKey}`);
          if (targetInput) {
            targetInput.focus();
            targetInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      } else {
        badge.className = 'badge badge-uncertain';
        badge.textContent = 'Uncertain';
      }

      top.append(nameSpan, badge);
      main.appendChild(top);
      li.appendChild(main);
      el.uncertainList.appendChild(li);
    }

    updateFillButtonCount();
  }

  function getSelectedFieldPayload() {
    const fieldKeys = [];
    const customValues = {};
    const checkboxes = el.matchedList.querySelectorAll('input[type="checkbox"]:checked');

    checkboxes.forEach((cb) => {
      const fk = cb.dataset.fieldKey;
      fieldKeys.push(fk);
      const valInput = el.matchedList.querySelector(`.field-inline-input[data-field-key="${CSS.escape(fk)}"]`);
      if (valInput && valInput.value !== valInput.dataset.originalValue) {
        customValues[fk] = valInput.value;
      }
    });

    return { fieldKeys, customValues };
  }

  function updateFillButtonCount() {
    const count = el.matchedList.querySelectorAll('input[type="checkbox"]:checked').length;
    el.fillBtn.disabled = count === 0;
    el.fillBtn.textContent = count > 0 ? `Fill ${count} Field${count > 1 ? 's' : ''}` : 'Fill Page';
  }

  function renderVerificationReport(data) {
    const { results, summary } = data;
    el.verifyBanner.classList.remove('hidden');
    el.verifyBanner.classList.toggle('has-failures', summary.failed > 0);
    el.verifyBanner.textContent =
      summary.failed > 0
        ? `Verified ${summary.success} · Failed ${summary.failed} (page rejected/overwrote value) · Skipped ${summary.skipped}`
        : `Verified ${summary.success} field${summary.success === 1 ? '' : 's'} successfully · Skipped ${summary.skipped}`;

    for (const r of results) {
      if (r.status !== 'success' && r.status !== 'failed') continue;
      const row = el.matchedList.querySelector(`.field-item[data-field-key="${CSS.escape(r.fieldKey)}"]`);
      if (!row) continue;
      const badge = row.querySelector('[data-role="status-badge"]');
      if (badge) {
        badge.className = `badge ${r.status === 'success' ? 'badge-ok' : 'badge-fail'}`;
        badge.textContent = r.status === 'success' ? 'Verified' : 'Failed';
      }
    }
  }

  async function scanCurrentTab() {
    el.domainPill.textContent = 'scanning…';
    el.pageNotice.classList.add('hidden');
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id || !tab.url || !/^https?:|^file:/.test(tab.url)) {
        el.domainPill.textContent = 'unsupported page';
        el.pageNotice.textContent = 'Open an http/https web page to scan and fill forms.';
        el.pageNotice.classList.remove('hidden');
        el.fillBtn.disabled = true;
        return;
      }
      activeTabId = tab.id;
      const resp = await ensureContentScriptsAndSend(activeTabId, { type: MESSAGE_TYPES.SCAN_PAGE });
      if (resp && resp.ok) {
        renderScanResults(resp.data);
        await loadMemoryView();
      } else {
        throw new Error(resp?.error || 'Scan failed');
      }
    } catch (err) {
      el.domainPill.textContent = 'unavailable';
      el.pageNotice.textContent = `Could not access page: ${err.message}`;
      el.pageNotice.classList.remove('hidden');
      el.fillBtn.disabled = true;
    }
  }

  async function loadProfileForm() {
    const [profResp, setResp] = await Promise.all([
      sendRuntime({ type: MESSAGE_TYPES.GET_PROFILE }),
      sendRuntime({ type: MESSAGE_TYPES.GET_SETTINGS })
    ]);
    const profile = profResp?.data || DEFAULT_PROFILE;
    const settings = setResp?.data || Constants.DEFAULT_SETTINGS;

    el.settingFloatingPrompt.checked = Boolean(settings.showFloatingPrompt);

    el.profileFields.innerHTML = '';
    for (const key of Object.keys(DEFAULT_PROFILE)) {
      const row = document.createElement('div');
      row.className = 'form-row';

      const label = document.createElement('label');
      label.setAttribute('for', `pf-${key}`);
      label.textContent = PROFILE_FIELD_LABELS[key] || key;

      const input = document.createElement('input');
      input.id = `pf-${key}`;
      input.name = key;
      input.type = key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text';
      input.value = profile[key] || '';
      input.placeholder = PROFILE_FIELD_LABELS[key] || key;

      row.append(label, input);
      el.profileFields.appendChild(row);
    }
  }

  async function loadMemoryView() {
    const resp = await sendRuntime({ type: MESSAGE_TYPES.GET_MEMORY });
    const allMemory = resp?.data || {};
    const domains = Object.keys(allMemory).sort((a, b) => {
      if (a === currentDomain) return -1;
      if (b === currentDomain) return 1;
      return a.localeCompare(b);
    });

    let totalEntries = 0;
    for (const d of domains) {
      totalEntries += Object.keys(allMemory[d] || {}).length;
    }
    el.memoryCount.textContent = String(totalEntries);
    el.clearDomainBtn.classList.toggle('hidden', !currentDomain || !allMemory[currentDomain]);

    el.memoryContainer.innerHTML = '';
    if (domains.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'notice';
      empty.textContent =
        'No remembered fields yet. Fill an unfamiliar field on any site and click "Remember" to save it here.';
      el.memoryContainer.appendChild(empty);
      return;
    }

    for (const domain of domains) {
      const entries = allMemory[domain] || {};
      const keys = Object.keys(entries);
      if (keys.length === 0) continue;

      const card = document.createElement('div');
      card.className = 'memory-domain-card';

      const title = document.createElement('div');
      title.className = 'memory-domain-title';
      title.textContent = domain === currentDomain ? `${domain} (current)` : domain;
      card.appendChild(title);

      for (const fp of keys) {
        const entry = entries[fp];
        const row = document.createElement('div');
        row.className = 'memory-entry';

        const meta = document.createElement('div');
        meta.className = 'memory-entry-meta';

        const lbl = document.createElement('div');
        lbl.className = 'memory-entry-label';
        lbl.textContent = entry.label || entry.name || entry.placeholder || fp;

        const val = document.createElement('div');
        val.className = 'memory-entry-val';
        val.textContent = entry.value;

        meta.append(lbl, val);

        const delBtn = document.createElement('button');
        delBtn.className = 'del-btn';
        delBtn.title = 'Delete remembered field';
        delBtn.textContent = '×';
        delBtn.addEventListener('click', async () => {
          await sendRuntime({
            type: MESSAGE_TYPES.DELETE_MEMORY_ENTRY,
            domain,
            fingerprint: fp
          });
          await loadMemoryView();
          await scanCurrentTab();
        });

        row.append(meta, delBtn);
        card.appendChild(row);
      }

      el.memoryContainer.appendChild(card);
    }
  }

  // Event listeners
  el.tabs.forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  el.rescanBtn.addEventListener('click', () => scanCurrentTab());

  el.toggleAllBtn.addEventListener('click', () => {
    const checkboxes = Array.from(el.matchedList.querySelectorAll('input[type="checkbox"]'));
    const allChecked = checkboxes.every((cb) => cb.checked);
    checkboxes.forEach((cb) => {
      cb.checked = !allChecked;
    });
    el.toggleAllBtn.textContent = allChecked ? 'Select all' : 'Deselect all';
    updateFillButtonCount();
  });

  el.fillBtn.addEventListener('click', async () => {
    const { fieldKeys, customValues } = getSelectedFieldPayload();
    if (!activeTabId || fieldKeys.length === 0) return;
    el.fillBtn.disabled = true;
    el.fillBtn.textContent = 'Filling…';
    try {
      const resp = await ensureContentScriptsAndSend(activeTabId, {
        type: MESSAGE_TYPES.EXECUTE_FILL,
        fieldKeys,
        customValues
      });
      if (resp && resp.ok) {
        renderVerificationReport(resp.data);
      }
    } finally {
      updateFillButtonCount();
    }
  });

  el.saveLearnBtn.addEventListener('click', async () => {
    if (!activeTabId) return;
    await ensureContentScriptsAndSend(activeTabId, { type: MESSAGE_TYPES.SAVE_LEARNED_FIELDS });
    await loadMemoryView();
    await scanCurrentTab();
  });

  el.dismissLearnBtn.addEventListener('click', async () => {
    if (!activeTabId) return;
    await ensureContentScriptsAndSend(activeTabId, { type: MESSAGE_TYPES.DISMISS_LEARNED_FIELDS });
    renderLearnBanner([]);
  });

  el.settingFloatingPrompt.addEventListener('change', async () => {
    await sendRuntime({
      type: MESSAGE_TYPES.SAVE_SETTINGS,
      settings: { showFloatingPrompt: el.settingFloatingPrompt.checked }
    });
  });

  el.exportDataBtn.addEventListener('click', async () => {
    const [profResp, memResp] = await Promise.all([
      sendRuntime({ type: MESSAGE_TYPES.GET_PROFILE }),
      sendRuntime({ type: MESSAGE_TYPES.GET_MEMORY })
    ]);
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: profResp?.data || {},
      memory: memResp?.data || {}
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lazyfiller-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  el.importDataBtn.addEventListener('click', () => el.importFileInput.click());

  el.importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.profile && typeof parsed.profile === 'object') {
        await sendRuntime({ type: MESSAGE_TYPES.SAVE_PROFILE, profile: parsed.profile });
      }
      if (parsed.memory && typeof parsed.memory === 'object') {
        await chrome.storage.local.set({ [STORAGE_KEYS.MEMORY]: parsed.memory });
      }
      el.profileStatus.textContent = 'Imported ✓';
      setTimeout(() => {
        el.profileStatus.textContent = '';
      }, 2000);
      await loadProfileForm();
      await loadMemoryView();
      await scanCurrentTab();
    } catch (_) {
      el.profileStatus.textContent = 'Invalid JSON';
    } finally {
      el.importFileInput.value = '';
    }
  });

  el.profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(el.profileForm);
    const profile = {};
    for (const [k, v] of formData.entries()) {
      profile[k] = String(v);
    }
    await sendRuntime({ type: MESSAGE_TYPES.SAVE_PROFILE, profile });
    el.profileStatus.textContent = 'Saved ✓';
    setTimeout(() => {
      el.profileStatus.textContent = '';
    }, 2000);
    await scanCurrentTab();
  });

  el.clearDomainBtn.addEventListener('click', async () => {
    if (!currentDomain) return;
    await sendRuntime({ type: MESSAGE_TYPES.CLEAR_DOMAIN_MEMORY, domain: currentDomain });
    await loadMemoryView();
    await scanCurrentTab();
  });

  // Initial load
  loadProfileForm();
  scanCurrentTab();
})();
