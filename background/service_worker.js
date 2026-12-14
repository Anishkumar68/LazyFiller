/* global importScripts, chrome */
importScripts('../shared/constants.js', '../core/profile.js', '../core/memory.js');

const { Constants, Profile, Memory } = globalThis.LazyFiller;
const { MESSAGE_TYPES } = Constants;

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Constants.STORAGE_KEYS.PROFILE);
  if (!existing[Constants.STORAGE_KEYS.PROFILE]) {
    await Profile.saveProfile({});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === MESSAGE_TYPES.UPDATE_BADGE) {
    const count = Number(message.count) || 0;
    const tabId = sender?.tab?.id;
    const text = count > 0 ? String(count) : '';
    chrome.action.setBadgeText({ text, tabId });
    chrome.action.setBadgeBackgroundColor({ color: '#ff5e00', tabId });
    chrome.action.setBadgeTextColor({ color: '#111113', tabId });
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === MESSAGE_TYPES.GET_PROFILE) {
    Profile.getProfile()
      .then((profile) => sendResponse({ ok: true, data: profile }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.SAVE_PROFILE) {
    Profile.saveProfile(message.profile)
      .then((profile) => sendResponse({ ok: true, data: profile }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.GET_SETTINGS) {
    chrome.storage.local
      .get(Constants.STORAGE_KEYS.SETTINGS)
      .then((data) => {
        const settings = {
          ...Constants.DEFAULT_SETTINGS,
          ...(data[Constants.STORAGE_KEYS.SETTINGS] || {})
        };
        sendResponse({ ok: true, data: settings });
      })
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.SAVE_SETTINGS) {
    const next = { ...Constants.DEFAULT_SETTINGS, ...(message.settings || {}) };
    chrome.storage.local
      .set({ [Constants.STORAGE_KEYS.SETTINGS]: next })
      .then(() => sendResponse({ ok: true, data: next }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.GET_MEMORY) {
    Memory.getAllMemory()
      .then((memory) => sendResponse({ ok: true, data: memory }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.SAVE_LEARNED_FIELDS) {
    Memory.saveBatchMappings(message.domain, message.entries)
      .then((domainMap) => sendResponse({ ok: true, data: domainMap }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.DELETE_MEMORY_ENTRY) {
    Memory.deleteFieldMapping(message.domain, message.fingerprint)
      .then((memory) => sendResponse({ ok: true, data: memory }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === MESSAGE_TYPES.CLEAR_DOMAIN_MEMORY) {
    Memory.clearDomainMemory(message.domain)
      .then((memory) => sendResponse({ ok: true, data: memory }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
