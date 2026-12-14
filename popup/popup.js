/* global chrome */
(function () {
  'use strict';

  const { Constants } = globalThis.LazyFiller;
  const { MESSAGE_TYPES, DEFAULT_PROFILE, PROFILE_FIELD_LABELS } = Constants;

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
    matchedSection: document.getElementById('matchedSection'),
    matchedList: document.getElementById('matchedList'),
    toggleAllBtn: document.getElementById('toggleAllBtn'),
    uncertainSection: document.getElementById('uncertainSection'),
    uncertainList: document.getElementById('uncertainList'),
    verificationBox: document.getElementById('verificationBox'),
    verifySummary: document.getElementById('verifySummary'),
    verifyList: document.getElementById('verifyList'),
    fillBtn: document.getElementById('fillBtn'),
    profileForm: document.getElementById('profileForm'),
    profileFields: document.getElementById('profileFields'),
    profileStatus: document.getElementById('profileStatus'),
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
      // Inject content scripts if the tab was open before extension install/reload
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
    el.verificationBox.classList.add('hidden');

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

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.dataset.fieldKey = field.fieldKey;
      cb.addEventListener('change', updateFillButtonCount);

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
      badge.className = `badge ${match.source === 'memory' ? 'badge-memory' : 'badge-profile'}`;
      badge.textContent = match.source === 'memory' ? 'Memory' : 'Profile';

      top.append(nameSpan, badge);

      const valDiv = document.createElement('div');
      valDiv.className = 'field-val';
      valDiv.textContent = match.value;

      main.append(top, valDiv);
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
      badge.className = 'badge badge-uncertain';
      badge.textContent =
        match.reason === 'empty_profile_value' && match.suggestedProfileKey
          ? `Set ${PROFILE_FIELD_LABELS[match.suggestedProfileKey] || match.suggestedProfileKey}`
          : 'Uncertain';

      top.append(nameSpan, badge);
      main.appendChild(top);
      li.appendChild(main);
      el.uncertainList.appendChild(li);
    }

    updateFillButtonCount();
  }

  function getSelectedFieldKeys() {
    return Array.from(el.matchedList.querySelectorAll('input[type="checkbox"]:checked')).map(
      (cb) => cb.dataset.fieldKey
    );
  }

  function updateFillButtonCount() {
    const count = getSelectedFieldKeys().length;
    el.fillBtn.disabled = count === 0;
    el.fillBtn.textContent = count > 0 ? `Fill ${count} Field${count > 1 ? 's' : ''}` : 'Fill Page';
  }

  function renderVerificationReport(data) {
    const { results, summary } = data;
    el.verificationBox.classList.remove('hidden');
    el.verifySummary.textContent = `Verified ${summary.success} · Failed ${summary.failed} · Skipped ${summary.skipped}`;

    el.verifyList.innerHTML = '';
    for (const r of results) {
      if (r.status !== 'success' && r.status !== 'failed') continue;
      const li = document.createElement('li');
      li.className = 'field-item';

      const main = document.createElement('div');
      main.className = 'field-main';
      const top = document.createElement('div');
      top.className = 'field-top';

      const name = document.createElement('span');
      name.className = 'field-name';
      name.textContent = r.label;

      const badge = document.createElement('span');
      badge.className = `badge ${r.status === 'success' ? 'badge-ok' : 'badge-fail'}`;
      badge.textContent = r.status === 'success' ? 'Verified' : 'Failed';

      top.append(name, badge);
      main.appendChild(top);

      if (r.status === 'failed') {
        const note = document.createElement('div');
        note.className = 'field-val';
        note.textContent = 'Page overwrote or rejected value — needs manual confirmation';
        main.appendChild(note);
      }

      li.appendChild(main);
      el.verifyList.appendChild(li);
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
    const resp = await sendRuntime({ type: MESSAGE_TYPES.GET_PROFILE });
    const profile = resp?.data || DEFAULT_PROFILE;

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
    const fieldKeys = getSelectedFieldKeys();
    if (!activeTabId || fieldKeys.length === 0) return;
    el.fillBtn.disabled = true;
    el.fillBtn.textContent = 'Filling…';
    try {
      const resp = await ensureContentScriptsAndSend(activeTabId, {
        type: MESSAGE_TYPES.EXECUTE_FILL,
        fieldKeys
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
  Promise.all([loadProfileForm(), loadMemoryView(), scanCurrentTab()]);
})();
