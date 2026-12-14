(function (root) {
  'use strict';

  const STORAGE_KEYS = {
    PROFILE: 'lazyfiller_profile_v1',
    MEMORY: 'lazyfiller_memory_v1',
    SETTINGS: 'lazyfiller_settings_v1'
  };

  const DEFAULT_PROFILE = {
    firstName: '',
    lastName: '',
    fullName: '',
    email: '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    country: '',
    company: '',
    jobTitle: '',
    website: '',
    linkedin: '',
    github: ''
  };

  const PROFILE_FIELD_LABELS = {
    firstName: 'First Name',
    lastName: 'Last Name',
    fullName: 'Full Name',
    email: 'Email',
    phone: 'Phone',
    addressLine1: 'Address Line 1',
    addressLine2: 'Address Line 2',
    city: 'City',
    state: 'State / Province',
    postalCode: 'Postal / ZIP Code',
    country: 'Country',
    company: 'Company',
    jobTitle: 'Job Title',
    website: 'Website',
    linkedin: 'LinkedIn',
    github: 'GitHub'
  };

  const DEFAULT_SETTINGS = {
    stabilityDelayMs: 500,
    showFloatingPrompt: true
  };

  // Security & privacy: never auto-fill, read, or remember sensitive fields
  const SENSITIVE_INPUT_TYPES = new Set([
    'password',
    'hidden',
    'file',
    'submit',
    'reset',
    'button',
    'image'
  ]);

  const SENSITIVE_KEYWORDS = [
    'password',
    'passwd',
    'passcode',
    'pin',
    'otp',
    'one-time',
    'onetime',
    '2fa',
    'mfa',
    'totp',
    'verification code',
    'security code',
    'auth code',
    'cvv',
    'cvc',
    'csc',
    'card number',
    'cardnumber',
    'cc-number',
    'cc-csc',
    'cc-exp',
    'credit card',
    'debit card',
    'expiry',
    'expiration',
    'ssn',
    'social security',
    'tax id',
    'passport',
    'captcha'
  ];

  const SENSITIVE_AUTOCOMPLETE = new Set([
    'current-password',
    'new-password',
    'one-time-code',
    'cc-number',
    'cc-csc',
    'cc-exp',
    'cc-exp-month',
    'cc-exp-year',
    'cc-type'
  ]);

  // Deterministic keyword rule table for matching profile fields
  // Ordered from most specific to more general
  const FIELD_RULES = [
    {
      profileKey: 'email',
      types: ['email'],
      autocomplete: ['email'],
      keywords: ['email', 'e-mail', 'mail address']
    },
    {
      profileKey: 'phone',
      types: ['tel'],
      autocomplete: ['tel', 'tel-national', 'tel-local'],
      keywords: ['phone', 'mobile', 'cell', 'telephone', 'tel', 'contact number']
    },
    {
      profileKey: 'firstName',
      types: ['text'],
      autocomplete: ['given-name'],
      keywords: ['first name', 'firstname', 'given name', 'given-name', 'fname', 'forename']
    },
    {
      profileKey: 'lastName',
      types: ['text'],
      autocomplete: ['family-name'],
      keywords: ['last name', 'lastname', 'family name', 'family-name', 'surname', 'lname']
    },
    {
      profileKey: 'company',
      types: ['text'],
      autocomplete: ['organization'],
      keywords: ['company', 'organization', 'organisation', 'employer', 'business name', 'workplace']
    },
    {
      profileKey: 'jobTitle',
      types: ['text'],
      autocomplete: ['organization-title'],
      keywords: ['job title', 'title', 'role', 'position', 'occupation', 'designation'],
      negativeKeywords: ['project title', 'book title', 'page title', 'post title']
    },
    {
      profileKey: 'fullName',
      types: ['text'],
      autocomplete: ['name'],
      keywords: ['full name', 'fullname', 'your name', 'applicant name', 'contact name'],
      exactOnlyKeywords: ['name'],
      negativeKeywords: ['username', 'user name', 'company', 'account', 'project', 'file', 'cardholder', 'domain', 'pet']
    },
    {
      profileKey: 'addressLine2',
      types: ['text'],
      autocomplete: ['address-line2'],
      keywords: ['address 2', 'address line 2', 'apt', 'apartment', 'suite', 'unit', 'floor']
    },
    {
      profileKey: 'addressLine1',
      types: ['text'],
      autocomplete: ['street-address', 'address-line1'],
      keywords: ['street address', 'address line 1', 'address 1', 'street', 'mailing address', 'address'],
      negativeKeywords: ['email', 'ip address', 'mac address', 'wallet address', 'web address']
    },
    {
      profileKey: 'city',
      types: ['text'],
      autocomplete: ['address-level2'],
      keywords: ['city', 'town', 'locality', 'municipality']
    },
    {
      profileKey: 'state',
      types: ['text', 'select-one'],
      autocomplete: ['address-level1'],
      keywords: ['state', 'province', 'region', 'county', 'prefecture']
    },
    {
      profileKey: 'postalCode',
      types: ['text', 'number'],
      autocomplete: ['postal-code'],
      keywords: ['postal', 'zip', 'zipcode', 'zip code', 'postcode', 'pin code']
    },
    {
      profileKey: 'country',
      types: ['text', 'select-one'],
      autocomplete: ['country', 'country-name'],
      keywords: ['country', 'nation']
    },
    {
      profileKey: 'linkedin',
      types: ['url', 'text'],
      autocomplete: [],
      keywords: ['linkedin']
    },
    {
      profileKey: 'github',
      types: ['url', 'text'],
      autocomplete: [],
      keywords: ['github']
    },
    {
      profileKey: 'website',
      types: ['url', 'text'],
      autocomplete: ['url'],
      keywords: ['website', 'portfolio', 'homepage', 'personal site', 'blog', 'url']
    }
  ];

  const MESSAGE_TYPES = {
    SCAN_PAGE: 'LAZYFILLER_SCAN_PAGE',
    EXECUTE_FILL: 'LAZYFILLER_EXECUTE_FILL',
    GET_PENDING_LEARN: 'LAZYFILLER_GET_PENDING_LEARN',
    SAVE_LEARNED_FIELDS: 'LAZYFILLER_SAVE_LEARNED_FIELDS',
    DISMISS_LEARNED_FIELDS: 'LAZYFILLER_DISMISS_LEARNED_FIELDS',
    HIGHLIGHT_FIELD: 'LAZYFILLER_HIGHLIGHT_FIELD',
    GET_PROFILE: 'LAZYFILLER_GET_PROFILE',
    SAVE_PROFILE: 'LAZYFILLER_SAVE_PROFILE',
    GET_SETTINGS: 'LAZYFILLER_GET_SETTINGS',
    SAVE_SETTINGS: 'LAZYFILLER_SAVE_SETTINGS',
    GET_MEMORY: 'LAZYFILLER_GET_MEMORY',
    DELETE_MEMORY_ENTRY: 'LAZYFILLER_DELETE_MEMORY_ENTRY',
    CLEAR_DOMAIN_MEMORY: 'LAZYFILLER_CLEAR_DOMAIN_MEMORY',
    UPDATE_BADGE: 'LAZYFILLER_UPDATE_BADGE'
  };

  const api = {
    STORAGE_KEYS,
    DEFAULT_PROFILE,
    PROFILE_FIELD_LABELS,
    DEFAULT_SETTINGS,
    SENSITIVE_INPUT_TYPES,
    SENSITIVE_KEYWORDS,
    SENSITIVE_AUTOCOMPLETE,
    FIELD_RULES,
    MESSAGE_TYPES
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Constants = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
