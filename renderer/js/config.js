export const APP_CONFIG = {
  APP_VERSION: '2.0.1',
  GYM_NAME: 'Unique Gym',
  OWNER_NAME: 'Gagan',
  DEFAULT_COUNTRY_CODE: '91',
  GITHUB_PAGES_BASE: 'https://nareshku8020-max.github.io/unique-gym-system/',
  VERSION_CHECK_URL: 'https://nareshku8020-max.github.io/unique-gym-system/version.json',
  STORAGE_KEYS: {
    API_URL: 'unique_gym_api_url',
    RAW_INPUT: 'unique_gym_api_raw_input',
    MEMBER_APP_URL: 'unique_gym_member_app_url',
    DASHBOARD_CACHE: 'unique_gym_desktop_cache_v2',
  },
  DEFAULT_SETTINGS: {
    OneMonthFee: 1200,
    ThreeMonthFee: 3000,
    SixMonthFee: 5500,
    OneYearFee: 10000,
    MorningTiming: '5:30 AM - 10:30 AM',
    MorningDays: 'Tuesday – Sunday',
    MorningClosedDay: 'Monday',
    EveningTiming: '4:30 PM - 10:00 PM',
    EveningDays: 'Monday – Saturday',
    EveningClosedDay: 'Sunday',
    GymName: 'Unique Gym',
    OwnerName: 'Gagan',
    OwnerPhone: '',
    OtpWebhookUrl: '',
    WhatsAppWebhookUrl: '',
    WhatsAppPhoneNumberId: '',
    hasOtpApiKey: false,
    hasWhatsAppApiToken: false,
  },
  PLANS: {
    '1 Month': { label: '1 Month', days: 30, feeKey: 'OneMonthFee' },
    '3 Months': { label: '3 Months', days: 90, feeKey: 'ThreeMonthFee' },
    '6 Months': { label: '6 Months', days: 180, feeKey: 'SixMonthFee' },
    '1 Year': { label: '1 Year', days: 365, feeKey: 'OneYearFee' },
    Custom: { label: 'Custom', days: 30, feeKey: 'OneMonthFee' },
  },
};

export const VALID_PLAN_NAMES = ['1 Month', '3 Months', '6 Months', '1 Year'];

export function resolveApiUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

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
  return (
    localStorage.getItem(APP_CONFIG.STORAGE_KEYS.MEMBER_APP_URL) ||
    `${APP_CONFIG.GITHUB_PAGES_BASE}member-app/`
  );
}

export function saveMemberAppUrl(url) {
  localStorage.setItem(APP_CONFIG.STORAGE_KEYS.MEMBER_APP_URL, String(url || '').trim());
}
