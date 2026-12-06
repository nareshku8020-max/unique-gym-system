export const APP_CONFIG = {
  GYM_NAME: 'Unique Gym',
  OWNER_NAME: 'Gagan',
  DEFAULT_COUNTRY_CODE: '91',
  STORAGE_KEYS: {
    API_URL: 'unique_gym_api_url',
    RAW_INPUT: 'unique_gym_api_raw_input',
    MEMBER_APP_URL: 'unique_gym_member_app_url',
  },
  DEFAULT_SETTINGS: {
    OneMonthFee: 1200,
    ThreeMonthFee: 3000,
    MorningTiming: '5:30 AM - 10:30 AM',
    EveningTiming: '4:30 PM - 10:00 PM',
  },
  PLANS: {
    '1 Month': {
      label: '1 Month',
      days: 30,
      feeKey: 'OneMonthFee',
    },
    '3 Months': {
      label: '3 Months',
      days: 90,
      feeKey: 'ThreeMonthFee',
    },
  },
};

export const VALID_PLAN_NAMES = ['1 Month', '3 Months'];

export function resolveApiUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Treat Deployment ID (e.g. AKfycb...) as Google Apps Script Web App deployment ID
  const cleanedId = trimmed.replace(/^\/+|\/+$/g, '');
  if (/^[A-Za-z0-9_-]{10,}$/.test(cleanedId)) {
    return `https://script.google.com/macros/s/${cleanedId}/exec`;
  }

  return '';
}

export function getSavedApiUrl() {
  return localStorage.getItem(APP_CONFIG.STORAGE_KEYS.API_URL) || '';
}

export function getSavedRawApiInput() {
  return localStorage.getItem(APP_CONFIG.STORAGE_KEYS.RAW_INPUT) || getSavedApiUrl();
}

export function saveApiUrl(rawInput, resolvedUrl) {
  localStorage.setItem(APP_CONFIG.STORAGE_KEYS.RAW_INPUT, String(rawInput || '').trim());
  localStorage.setItem(APP_CONFIG.STORAGE_KEYS.API_URL, String(resolvedUrl || '').trim());
}

export function getSavedMemberAppUrl() {
  return localStorage.getItem(APP_CONFIG.STORAGE_KEYS.MEMBER_APP_URL) || '';
}

export function saveMemberAppUrl(url) {
  localStorage.setItem(APP_CONFIG.STORAGE_KEYS.MEMBER_APP_URL, String(url || '').trim());
}
