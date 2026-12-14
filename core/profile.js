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

  function normalizeProfile(raw) {
    const base = { ...Constants.DEFAULT_PROFILE };
    if (!raw || typeof raw !== 'object') return base;
    for (const key of Object.keys(base)) {
      if (typeof raw[key] === 'string') {
        base[key] = raw[key].trim();
      }
    }
    return base;
  }

  async function getProfile(customStorage) {
    const storage = getStorage(customStorage);
    const data = await storage.get(Constants.STORAGE_KEYS.PROFILE);
    return normalizeProfile(data[Constants.STORAGE_KEYS.PROFILE]);
  }

  async function saveProfile(profile, customStorage) {
    const storage = getStorage(customStorage);
    const normalized = normalizeProfile(profile);
    await storage.set({ [Constants.STORAGE_KEYS.PROFILE]: normalized });
    return normalized;
  }

  async function clearProfile(customStorage) {
    return saveProfile({}, customStorage);
  }

  const api = {
    normalizeProfile,
    getProfile,
    saveProfile,
    clearProfile
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Profile = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
