/* localStorage progress + export/import */
const KEY = 'kian-korean-v1';

const defaultState = () => ({
  version: 1,
  streak: { lastDate: null, count: 0 },
  srs: {},           // id -> {ease, interval, reps, due, lapses}
  hangulSeen: {},    // id -> {correct, wrong, ms[]}
  syntax: { done: 0, correct: 0, byFocus: {} },
  vocab: { seen: {}, mastered: {} },
  speak: { attempts: 0, avgScore: 0 },
  readingSpeed: [],  // {t, cpm, accuracy}
  weak: {},          // id -> fail count
  decks: {},         // deckId -> {correct, wrong, direction, shuffle, cards, categories}
  mixCategories: null,
  xp: 0,
  xpToday: 0,
  xpDay: null,
  muted: false,
  register: 'polite',
  parts: false,
  audioFirst: false,
  mascot: false,
  confetti: true,
  romanize: false,
  gameVersion: 1,
  path: { crowns: {}, chests: {}, lessons: 0, answered: 0, perfect: 0, badges: {} },
  speedBest: 0,
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const data = JSON.parse(raw);
    const merged = { ...defaultState(), ...data, path: { ...defaultState().path, ...(data.path || {}) } };
    if (!data.gameVersion) {
      merged.gameVersion = 1;
      merged.confetti = true;
      if (data.romanize == null) merged.romanize = false;
    }
    return merged;
  } catch {
    return defaultState();
  }
}

export function save(state) {
  state.updatedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function exportJSON(state) {
  return JSON.stringify(state, null, 2);
}

export function importJSON(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object') throw new Error('Invalid file');
  const merged = { ...defaultState(), ...data, version: 1 };
  save(merged);
  return merged;
}

export const DAILY_GOAL = 50;

export function awardXp(state, amount) {
  const today = new Date();
  const key = today.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  if (state.xpDay !== key) {
    state.xpDay = key;
    state.xpToday = 0;
  }
  state.xp = (state.xp || 0) + amount;
  state.xpToday = (state.xpToday || 0) + amount;
  return amount;
}

export function touchStreak(state) {
  const today = new Date();
  const key = today.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  if (state.streak.lastDate === key) return state;
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  const yKey = y.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  if (state.streak.lastDate === yKey) state.streak.count += 1;
  else state.streak.count = 1;
  state.streak.lastDate = key;
  return state;
}

export { KEY, defaultState };
