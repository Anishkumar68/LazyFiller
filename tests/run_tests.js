'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Constants = require('../shared/constants.js');
const Profile = require('../core/profile.js');
const Memory = require('../core/memory.js');
const Matcher = require('../core/matcher.js');
const Fingerprinter = require('../content/fingerprinter.js');
const Filler = require('../content/filler.js');
const Verifier = require('../content/verifier.js');

function createMockStorage(initial = {}) {
  const store = { ...initial };
  return {
    async get(keys) {
      if (typeof keys === 'string') return { [keys]: store[keys] };
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) out[k] = store[k];
        return out;
      }
      return { ...store };
    },
    async set(obj) {
      Object.assign(store, obj);
    }
  };
}

test('manifest.json is valid MV3 and all referenced files exist', () => {
  const rootDir = path.resolve(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'LazyFiller');
  assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(rootDir, manifest.background.service_worker)));

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `Missing icon: ${iconPath}`);
  }
  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js) {
      assert.ok(fs.existsSync(path.join(rootDir, jsFile)), `Missing content script: ${jsFile}`);
    }
  }
});

test('Fingerprinter produces stable deterministic hashes', () => {
  const fp1 = Fingerprinter.generateFingerprint({
    domain: 'www.linkedin.com',
    label: ' First Name ',
    name: 'firstName',
    type: 'text',
    placeholder: 'Enter First Name'
  });
  const fp2 = Fingerprinter.generateFingerprint({
    domain: 'linkedin.com',
    label: 'first name',
    name: 'firstName',
    type: 'text',
    placeholder: 'enter first name'
  });
  const fp3 = Fingerprinter.generateFingerprint({
    domain: 'linkedin.com',
    label: 'Last Name',
    name: 'lastName',
    type: 'text',
    placeholder: 'enter last name'
  });

  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);
  assert.match(fp1, /^fp_[0-9a-f]{16}$/);
});

test('Profile CRUD normalizes and persists fields', async () => {
  const storage = createMockStorage();
  const saved = await Profile.saveProfile(
    { firstName: ' Ada ', lastName: 'Lovelace', email: ' ada@example.com ' },
    storage
  );
  assert.equal(saved.firstName, 'Ada');
  assert.equal(saved.email, 'ada@example.com');

  const loaded = await Profile.getProfile(storage);
  assert.equal(loaded.firstName, 'Ada');
  assert.equal(loaded.lastName, 'Lovelace');
});

test('Memory stores, reads, deletes, and clears domain mappings', async () => {
  const storage = createMockStorage();
  await Memory.saveBatchMappings(
    'www.example.com',
    [
      {
        fingerprint: 'fp_1234',
        value: '42',
        label: 'Years of Experience',
        name: 'yoe',
        type: 'text',
        placeholder: ''
      }
    ],
    storage
  );

  const domMem = await Memory.getDomainMemory('example.com', storage);
  assert.equal(domMem.fp_1234.value, '42');
  assert.equal(domMem.fp_1234.count, 1);

  await Memory.deleteFieldMapping('example.com', 'fp_1234', storage);
  const afterDelete = await Memory.getDomainMemory('example.com', storage);
  assert.equal(Object.keys(afterDelete).length, 0);
});

test('Matcher skips sensitive fields, prioritizes memory, and marks unknown as uncertain', () => {
  const profile = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    phone: '+1-555-0100'
  };
  const domainMemory = {
    fp_custom: { value: '8 years' }
  };

  // Password & OTP must be skipped
  assert.equal(
    Matcher.matchField({ type: 'password', label: 'Password', fingerprint: 'fp_pw' }, profile, domainMemory).status,
    'skipped'
  );
  assert.equal(
    Matcher.matchField({ type: 'text', label: 'One-Time Verification Code (OTP)', fingerprint: 'fp_otp' }, profile, domainMemory).status,
    'skipped'
  );
  assert.equal(
    Matcher.matchField({ type: 'text', autocomplete: 'cc-number', label: 'Card', fingerprint: 'fp_cc' }, profile, domainMemory).status,
    'skipped'
  );

  // Memory hit
  const memHit = Matcher.matchField({ type: 'text', label: 'Experience', fingerprint: 'fp_custom' }, profile, domainMemory);
  assert.equal(memHit.status, 'matched');
  assert.equal(memHit.source, 'memory');
  assert.equal(memHit.value, '8 years');

  // Derived fullName from firstName + lastName
  const fullNameHit = Matcher.matchField({ type: 'text', label: 'Full Name', fingerprint: 'fp_fn' }, profile, domainMemory);
  assert.equal(fullNameHit.status, 'matched');
  assert.equal(fullNameHit.source, 'profile');
  assert.equal(fullNameHit.value, 'Ada Lovelace');

  // Unknown field -> uncertain, never fabricated
  const unknown = Matcher.matchField({ type: 'text', label: 'Favorite Color', fingerprint: 'fp_unk' }, profile, domainMemory);
  assert.equal(unknown.status, 'uncertain');
  assert.equal(unknown.value, '');

  // Regression tests from feedback.md: Company Name must NOT shadow to fullName
  const profileWithCompany = { ...profile, company: 'Analytical Engines Inc' };
  const companyHit = Matcher.matchField(
    { type: 'text', label: 'Company Name', name: 'company_name', fingerprint: 'fp_comp' },
    profileWithCompany,
    domainMemory
  );
  assert.equal(companyHit.status, 'matched');
  assert.equal(companyHit.profileKey, 'company');
  assert.equal(companyHit.value, 'Analytical Engines Inc');

  // Negative keyword guards: Username & IP Address must NOT match fullName/addressLine1
  const usernameHit = Matcher.matchField(
    { type: 'text', label: 'Username', name: 'username', fingerprint: 'fp_user' },
    { ...profile, addressLine1: '10 Downing St' },
    domainMemory
  );
  assert.equal(usernameHit.status, 'uncertain');

  const ipHit = Matcher.matchField(
    { type: 'text', label: 'IP Address', name: 'ip_address', fingerprint: 'fp_ip' },
    { ...profile, addressLine1: '10 Downing St' },
    domainMemory
  );
  assert.equal(ipHit.status, 'uncertain');

  // Exact 'Name' still matches fullName
  const exactNameHit = Matcher.matchField(
    { type: 'text', label: 'Name', name: 'name', fingerprint: 'fp_exact_name' },
    profile,
    domainMemory
  );
  assert.equal(exactNameHit.status, 'matched');
  assert.equal(exactNameHit.profileKey, 'fullName');

  // Search fields must be skipped and never learned
  assert.equal(Matcher.isSearchField({ type: 'search', name: 'q' }), true);
  assert.equal(Matcher.isSearchField({ type: 'text', role: 'searchbox' }), true);
  assert.equal(Matcher.isSearchField({ type: 'text', isSearchContext: true }), true);
  assert.equal(Matcher.isSearchField({ type: 'text', name: 'q', placeholder: 'Search Google' }), true);
  assert.equal(Matcher.isSearchField({ type: 'text', placeholder: 'Filter results...' }), true);
  assert.equal(
    Matcher.matchField({ type: 'search', placeholder: 'Search...', fingerprint: 'fp_s1' }, profile, {
      fp_s1: { value: 'old query' }
    }).status,
    'skipped'
  );
  assert.equal(Matcher.isSearchField({ type: 'text', label: 'Company Name', name: 'company' }), false);
});

test('Filler & Verifier handle SELECT, checkbox, radio groups, and React _valueTracker', () => {
  class FakeEvent {
    constructor(type, init) {
      this.type = type;
      this.bubbles = Boolean(init?.bubbles);
    }
  }

  // SELECT option matching by text
  const selectEl = {
    tagName: 'SELECT',
    value: '',
    options: [
      { value: '', textContent: 'Choose...' },
      { value: 'US', textContent: 'United States' },
      { value: 'CA', textContent: 'Canada' }
    ],
    dispatchEvent() {}
  };
  const selRes = Filler.setNativeValue(selectEl, 'United States', { EventCtor: FakeEvent });
  assert.equal(selRes.applied, true);
  assert.equal(selRes.expectedValue, 'US');
  assert.equal(Verifier.verifyField(selectEl, 'US').ok, true);

  // Checkbox
  const cbEl = {
    tagName: 'INPUT',
    type: 'checkbox',
    checked: false,
    dispatchEvent() {}
  };
  const cbRes = Filler.setNativeValue(cbEl, 'true', { EventCtor: FakeEvent });
  assert.equal(cbRes.applied, true);
  assert.equal(cbEl.checked, true);
  assert.equal(Verifier.verifyField(cbEl, 'true').ok, true);

  // Radio group
  const radios = [
    { tagName: 'INPUT', type: 'radio', name: 'exp', value: 'junior', checked: false, dispatchEvent() {} },
    { tagName: 'INPUT', type: 'radio', name: 'exp', value: 'senior', checked: false, dispatchEvent() {} }
  ];
  const radRes = Filler.setNativeValue(radios, 'senior', { EventCtor: FakeEvent });
  assert.equal(radRes.applied, true);
  assert.equal(radRes.expectedValue, 'senior');
  assert.equal(radios[1].checked, true);
  assert.equal(Verifier.verifyField(radios, 'senior').ok, true);

  // React _valueTracker reset
  let trackedVal = 'old';
  const reactEl = {
    tagName: 'INPUT',
    type: 'text',
    value: 'old',
    _valueTracker: {
      setValue(v) {
        trackedVal = v;
      }
    },
    dispatchEvent() {}
  };
  Filler.setNativeValue(reactEl, 'new', { EventCtor: FakeEvent });
  assert.equal(trackedVal, 'old');
  assert.equal(reactEl.value, 'new');
});

test('Filler dispatches events and Verifier detects success vs framework overwrite', async () => {
  const dispatched = [];
  class FakeEvent {
    constructor(type, init) {
      this.type = type;
      this.bubbles = Boolean(init?.bubbles);
    }
  }

  // Simulated standard input
  const goodEl = {
    tagName: 'INPUT',
    type: 'text',
    value: '',
    dispatchEvent(ev) {
      dispatched.push(ev.type);
    }
  };

  const res1 = Filler.setNativeValue(goodEl, 'ada@example.com', { EventCtor: FakeEvent });
  assert.equal(res1.applied, true);
  assert.deepEqual(dispatched, ['focus', 'input', 'change', 'blur']);
  assert.equal(Verifier.verifyField(goodEl, 'ada@example.com').ok, true);

  // Simulated framework that overwrites value back to '' on input
  const hostileEl = {
    tagName: 'INPUT',
    type: 'text',
    value: '',
    dispatchEvent(ev) {
      if (ev.type === 'input') {
        this.value = '';
      }
    }
  };
  Filler.setNativeValue(hostileEl, 'ada@example.com', { EventCtor: FakeEvent });
  const batch = await Verifier.verifyBatchAfterTick(
    [{ fieldKey: 'k1', fingerprint: 'fp_1', label: 'Email', element: hostileEl, expectedValue: 'ada@example.com' }],
    10
  );
  assert.equal(batch[0].ok, false);
  assert.equal(batch[0].reason, 'overwritten_by_page');
});
