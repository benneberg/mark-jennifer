export const APP_NAME = 'Mark & Jennifer AI Marketing Studio';
export const APP_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;

// Keep existing IndexedDB database name so owner data from earlier versions is preserved non-destructively.
export const DB_NAME = 'hedetangen-studio';
export const DB_VERSION = 3;

export const DEMO_MODEL_ID = 'studio-demo-v1';

export const LS_KEYS = {
  THEME: 'studio.theme',
  LAST_PROVIDER: 'studio.lastProvider',
  LAST_MODEL: 'studio.lastModel',
  LAST_MODEL_BY_PROVIDER: 'studio.lastModelByProvider',
  ONBOARDED: 'studio.onboarded',
  ONBOARDING_STATE: 'studio.onboardingState',
  RAIL_PINNED: 'studio.railPinned',
  JSON_MODE_SUPPORT: 'studio.jsonModeSupport',
} as const;

export const MODEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const HISTORY_MAX_MESSAGES = 8;
export const HISTORY_MAX_EXPERT_MESSAGES = 2;
export const HISTORY_MAX_TOKENS_APPROX = 3200;
export const CHAT_DISPLAY_CAP = 500;
export const REQUEST_TIMEOUT_MS = 60000;
export const STREAM_CHUNK_TIMEOUT_MS = 45000;
export const MAX_DELEGATES_PER_TURN = 3;
export const PLANNER_MAX_TOKENS = 750;
export const EXPERT_MAX_TOKENS = 1200;
export const SYNTHESIS_MAX_TOKENS = 2400;
export const DIRECT_CHAT_MAX_TOKENS = 3200;
export const STRATEGY_MAX_TOKENS = 4096;
export const DELIVERABLE_MAX_TOKENS = 4096;

export const PRIVACY_NOTICE =
  'Mark & Jennifer AI Marketing Studio runs entirely in your browser. Your API key and your content stay on this device, encrypted where the browser allows it. When you chat, the text goes straight from your browser to your chosen provider using your key — never to any intermediary server. The one third-party request is our two web fonts, loaded from Google Fonts; nothing from your chats or keys is included. Export a backup regularly.';
