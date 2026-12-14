(function (root) {
  'use strict';

  function normalizePart(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  function normalizeDomain(hostname) {
    return String(hostname || '')
      .trim()
      .toLowerCase()
      .replace(/^www\./, '');
  }

  // Deterministic 64-bit FNV-1a hash (two 32-bit halves -> 16-char hex)
  function fnv1a64Hex(input) {
    let h1 = 0x811c9dc5;
    let h2 = 0x811c9dc5 ^ 0x9e3779b9;
    const str = String(input || '');
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + (i & 0xff);
      h2 = Math.imul(h2, 0x01000193);
    }
    const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return `fp_${p1}${p2}`;
  }

  function extractLabelText(el, doc) {
    if (!el) return '';
    const documentRef = doc || el.ownerDocument;

    // 1. Explicit <label for="id">
    if (el.id && documentRef) {
      try {
        const escapedId =
          typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id.replace(/"/g, '\\"');
        const explicit = documentRef.querySelector(`label[for="${escapedId}"]`);
        if (explicit && explicit.textContent) {
          return explicit.textContent.trim();
        }
      } catch (_) {
        // Ignore selector errors on unusual IDs
      }
    }

    // 2. Wrapping <label>
    if (typeof el.closest === 'function') {
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const clone = parentLabel.cloneNode(true);
        const inputs = clone.querySelectorAll('input, textarea, select');
        inputs.forEach((n) => n.remove());
        const text = (clone.textContent || '').trim();
        if (text) return text;
      }
    }

    // 3. aria-labelledby
    const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby');
    if (labelledBy && documentRef) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => documentRef.getElementById(id))
        .filter(Boolean)
        .map((node) => (node.textContent || '').trim())
        .filter(Boolean);
      if (parts.length > 0) return parts.join(' ');
    }

    // 4. aria-label
    const ariaLabel = el.getAttribute && el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

    // 5. Previous sibling <label> or short text node
    if (el.previousElementSibling) {
      const prev = el.previousElementSibling;
      if (prev.tagName === 'LABEL' || prev.tagName === 'SPAN') {
        const t = (prev.textContent || '').trim();
        if (t && t.length <= 80) return t;
      }
    }

    return '';
  }

  function buildFingerprintSource(meta) {
    return [
      normalizeDomain(meta.domain),
      normalizePart(meta.label),
      normalizePart(meta.name),
      normalizePart(meta.type),
      normalizePart(meta.placeholder)
    ].join('|');
  }

  function generateFingerprint(meta) {
    return fnv1a64Hex(buildFingerprintSource(meta));
  }

  const api = {
    normalizePart,
    normalizeDomain,
    fnv1a64Hex,
    extractLabelText,
    buildFingerprintSource,
    generateFingerprint
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Fingerprinter = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
