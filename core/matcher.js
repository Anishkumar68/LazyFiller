(function (root) {
  'use strict';

  const Constants =
    (root.LazyFiller && root.LazyFiller.Constants) ||
    (typeof require !== 'undefined' ? require('../shared/constants.js') : null);

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isSearchField(field) {
    if (!field) return false;
    const type = normalizeText(field.type);
    if (type === 'search') return true;

    const role = normalizeText(field.role);
    if (role === 'searchbox') return true;
    if (field.isSearchContext) return true;

    const name = normalizeText(field.name);
    const id = normalizeText(field.id);
    if (name === 'q' || name === 'query' || name === 'search' || id === 'q' || id === 'search') {
      return true;
    }

    const haystack = normalizeText(
      [field.label, field.name, field.id, field.placeholder, field.ariaLabel].join(' ')
    );
    if (!haystack) return false;

    return /(?:^|\b)(?:search|searchbox|keyword|keywords|filter)(?:\b|$)/.test(haystack);
  }

  function isSensitiveField(field) {
    if (!field) return true;
    const type = normalizeText(field.type);
    if (Constants.SENSITIVE_INPUT_TYPES.has(type)) return true;

    const rawAutocomplete = String(field.autocomplete || '').trim().toLowerCase();
    if (rawAutocomplete && Constants.SENSITIVE_AUTOCOMPLETE.has(rawAutocomplete)) {
      return true;
    }

    const haystack = normalizeText(
      [field.label, field.name, field.id, field.placeholder, field.ariaLabel].join(' ')
    );
    if (!haystack) return false;

    return Constants.SENSITIVE_KEYWORDS.some((kw) => haystack.includes(kw));
  }

  function resolveProfileValue(profile, profileKey) {
    if (!profile || !profileKey) return '';
    const direct = typeof profile[profileKey] === 'string' ? profile[profileKey].trim() : '';
    if (direct) return direct;

    if (profileKey === 'fullName') {
      const joined = [profile.firstName, profile.lastName]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
        .join(' ');
      return joined;
    }

    if (profileKey === 'firstName' && typeof profile.fullName === 'string' && profile.fullName.trim()) {
      return profile.fullName.trim().split(/\s+/)[0] || '';
    }

    if (profileKey === 'lastName' && typeof profile.fullName === 'string' && profile.fullName.trim()) {
      const parts = profile.fullName.trim().split(/\s+/);
      return parts.length > 1 ? parts.slice(1).join(' ') : '';
    }

    return '';
  }

  function matchRule(field) {
    const autocomplete = normalizeText(field.autocomplete);
    if (autocomplete) {
      for (const rule of Constants.FIELD_RULES) {
        if (rule.autocomplete.includes(autocomplete)) {
          return { rule, confidence: 'high' };
        }
      }
    }

    const type = normalizeText(field.type);
    if (type === 'email') {
      const emailRule = Constants.FIELD_RULES.find((r) => r.profileKey === 'email');
      if (emailRule) return { rule: emailRule, confidence: 'high' };
    }
    if (type === 'tel') {
      const phoneRule = Constants.FIELD_RULES.find((r) => r.profileKey === 'phone');
      if (phoneRule) return { rule: phoneRule, confidence: 'high' };
    }

    // Build candidate text from label, ariaLabel, placeholder, name, id
    const candidates = [
      normalizeText(field.label),
      normalizeText(field.ariaLabel),
      normalizeText(field.placeholder),
      normalizeText(field.name),
      normalizeText(field.id)
    ].filter(Boolean);

    if (candidates.length === 0) return null;

    const combined = candidates.join(' | ');

    for (const rule of Constants.FIELD_RULES) {
      if (
        Array.isArray(rule.negativeKeywords) &&
        rule.negativeKeywords.some((neg) => combined.includes(neg))
      ) {
        continue;
      }

      if (Array.isArray(rule.exactOnlyKeywords)) {
        const exactHit = rule.exactOnlyKeywords.some((kw) =>
          candidates.some((cand) => cand === kw)
        );
        if (exactHit) {
          return { rule, confidence: candidates[0] ? 'high' : 'medium' };
        }
      }

      for (const kw of rule.keywords) {
        // Prefer word-boundary match, fallback to substring for multi-char compound tokens
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(?:^|\\b|\\s)${escaped}(?:$|\\b|\\s)`);
        if (regex.test(combined)) {
          return { rule, confidence: candidates[0] ? 'high' : 'medium' };
        }
      }
    }

    return null;
  }

  function matchField(field, profile, domainMemory) {
    if (isSensitiveField(field)) {
      return {
        status: 'skipped',
        reason: 'sensitive',
        source: null,
        value: '',
        confidence: 'none'
      };
    }

    if (isSearchField(field)) {
      return {
        status: 'skipped',
        reason: 'search_field',
        source: null,
        value: '',
        confidence: 'none'
      };
    }

    // 1. Domain mapping memory takes highest precedence (learned per-field)
    if (domainMemory && field.fingerprint && domainMemory[field.fingerprint]) {
      const remembered = domainMemory[field.fingerprint];
      if (remembered && typeof remembered.value === 'string' && remembered.value !== '') {
        return {
          status: 'matched',
          source: 'memory',
          profileKey: null,
          value: remembered.value,
          confidence: 'high'
        };
      }
    }

    // 2. Deterministic rule table against profile
    const ruleHit = matchRule(field);
    if (ruleHit) {
      const value = resolveProfileValue(profile, ruleHit.rule.profileKey);
      if (value) {
        return {
          status: 'matched',
          source: 'profile',
          profileKey: ruleHit.rule.profileKey,
          value,
          confidence: ruleHit.confidence
        };
      }
      return {
        status: 'uncertain',
        reason: 'empty_profile_value',
        suggestedProfileKey: ruleHit.rule.profileKey,
        source: null,
        value: '',
        confidence: 'low'
      };
    }

    return {
      status: 'uncertain',
      reason: 'unrecognized_field',
      suggestedProfileKey: null,
      source: null,
      value: '',
      confidence: 'none'
    };
  }

  function matchFields(fields, profile, domainMemory) {
    return (fields || []).map((field) => ({
      field,
      match: matchField(field, profile, domainMemory)
    }));
  }

  const api = {
    normalizeText,
    isSearchField,
    isSensitiveField,
    resolveProfileValue,
    matchRule,
    matchField,
    matchFields
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Matcher = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
