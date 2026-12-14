(function (root) {
  'use strict';

  function readElementValue(element) {
    if (!element) return '';
    if (Array.isArray(element)) {
      const checked = element.find((r) => r && r.checked);
      return checked ? String(checked.value ?? '') : '';
    }
    const tag = (element.tagName || '').toUpperCase();
    const type = (element.type || 'text').toLowerCase();
    if (tag === 'INPUT' && type === 'checkbox') {
      return element.checked ? 'true' : 'false';
    }
    return typeof element.value === 'string' ? element.value : '';
  }

  function verifyField(element, expectedValue) {
    if (!element) {
      return {
        ok: false,
        actualValue: '',
        expectedValue: String(expectedValue ?? ''),
        reason: 'missing_element'
      };
    }
    const actualValue = readElementValue(element);
    const expected = String(expectedValue ?? '');
    const ok = actualValue === expected;
    return {
      ok,
      actualValue,
      expectedValue: expected,
      reason: ok ? 'verified' : 'overwritten_by_page'
    };
  }

  function waitTick(delayMs = 60) {
    return new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  async function verifyBatchAfterTick(items, delayMs = 60) {
    await waitTick(delayMs);
    return items.map((item) => {
      const check = verifyField(item.element, item.expectedValue);
      return {
        fieldKey: item.fieldKey,
        fingerprint: item.fingerprint,
        label: item.label,
        ...check
      };
    });
  }

  const api = {
    readElementValue,
    verifyField,
    verifyBatchAfterTick
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Verifier = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
