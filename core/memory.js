(function (root) {
  'use strict';

  const Constants =
    (root.LazyFiller && root.LazyFiller.Constants) ||
    (typeof require !== 'undefined' ? require('../shared/constants.js') : null);

  function getStorage(customStorage) {
    if (customStorage) return customStorage;
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    throw new Error('chrome.storage.local is not available');
  }

  function normalizeDomain(domain) {
    return String(domain || '')
      .trim()
      .toLowerCase()
      .replace(/^www\./, '');
  }

  async function getAllMemory(customStorage) {
    const storage = getStorage(customStorage);
    const data = await storage.get(Constants.STORAGE_KEYS.MEMORY);
    const raw = data[Constants.STORAGE_KEYS.MEMORY];
    return raw && typeof raw === 'object' ? raw : {};
  }

  async function getDomainMemory(domain, customStorage) {
    const all = await getAllMemory(customStorage);
    const key = normalizeDomain(domain);
    return all[key] && typeof all[key] === 'object' ? all[key] : {};
  }

  async function saveFieldMapping(domain, fingerprint, entry, customStorage) {
    const storage = getStorage(customStorage);
    const all = await getAllMemory(storage);
    const domKey = normalizeDomain(domain);
    if (!domKey || !fingerprint) return all[domKey] || {};

    const domainMap = { ...(all[domKey] || {}) };
    const existing = domainMap[fingerprint];
    domainMap[fingerprint] = {
      value: String(entry.value ?? ''),
      label: String(entry.label || existing?.label || ''),
      name: String(entry.name || existing?.name || ''),
      type: String(entry.type || existing?.type || ''),
      placeholder: String(entry.placeholder || existing?.placeholder || ''),
      updatedAt: Date.now(),
      count: (existing?.count || 0) + 1
    };

    all[domKey] = domainMap;
    await storage.set({ [Constants.STORAGE_KEYS.MEMORY]: all });
    return domainMap;
  }

  async function saveBatchMappings(domain, entries, customStorage) {
    const storage = getStorage(customStorage);
    const all = await getAllMemory(storage);
    const domKey = normalizeDomain(domain);
    if (!domKey || !Array.isArray(entries) || entries.length === 0) {
      return all[domKey] || {};
    }

    const domainMap = { ...(all[domKey] || {}) };
    for (const entry of entries) {
      if (!entry || !entry.fingerprint || entry.value === undefined || entry.value === '') {
        continue;
      }
      const existing = domainMap[entry.fingerprint];
      domainMap[entry.fingerprint] = {
        value: String(entry.value),
        label: String(entry.label || existing?.label || ''),
        name: String(entry.name || existing?.name || ''),
        type: String(entry.type || existing?.type || ''),
        placeholder: String(entry.placeholder || existing?.placeholder || ''),
        updatedAt: Date.now(),
        count: (existing?.count || 0) + 1
      };
    }

    all[domKey] = domainMap;
    await storage.set({ [Constants.STORAGE_KEYS.MEMORY]: all });
    return domainMap;
  }

  async function deleteFieldMapping(domain, fingerprint, customStorage) {
    const storage = getStorage(customStorage);
    const all = await getAllMemory(storage);
    const domKey = normalizeDomain(domain);
    if (!all[domKey] || !all[domKey][fingerprint]) return all;

    delete all[domKey][fingerprint];
    if (Object.keys(all[domKey]).length === 0) {
      delete all[domKey];
    }
    await storage.set({ [Constants.STORAGE_KEYS.MEMORY]: all });
    return all;
  }

  async function clearDomainMemory(domain, customStorage) {
    const storage = getStorage(customStorage);
    const all = await getAllMemory(storage);
    const domKey = normalizeDomain(domain);
    if (all[domKey]) {
      delete all[domKey];
      await storage.set({ [Constants.STORAGE_KEYS.MEMORY]: all });
    }
    return all;
  }

  const api = {
    normalizeDomain,
    getAllMemory,
    getDomainMemory,
    saveFieldMapping,
    saveBatchMappings,
    deleteFieldMapping,
    clearDomainMemory
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Memory = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
