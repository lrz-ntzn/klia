/* Short Play sessions: mixed question types, path unlocks, badges. */
import { awardXp } from './storage.js';
import { playFx, burstConfetti } from './fx.js';
import { hasHangul } from './gloss.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const UNITS = [
  { id: 'hangul', title: 'Hangul reading', blurb: 'See a letter, pick its name' },
  { id: 'basics', title: 'Numbers basics', blurb: 'Digits and the big places' },
  { id: 'pronouns', title: 'Pronouns', blurb: 'Who, and when to drop them' },
  { id: 'verbs', title: 'Verbs', blurb: 'Meanings and endings' },
  { id: 'particles', title: 'Particles', blurb: 'The small words that build a sentence' },
  { id: 'world', title: 'Colors, days, time', blurb: 'Words you use every day' },
  { id: 'builder', title: 'Sentence builder', blurb: 'Put the tiles in Korean order' },
  { id: 'jeju', title: 'Jejueo', blurb: 'Bonus phrases from Jeju', bonus: true },
];

export function ensurePath(state) {
  if (!state.path) state.path = { crowns: {}, chests: {}, lessons: 0, answered: 0, perfect: 0, badges: {} };
  state.path.crowns = state.path.crowns || {};
  state.path.chests = state.path.chests || {};
  state.path.badges = state.path.badges || {};
  return state.path;
}

export function unlocked(state, index) {
  if (index <= 0) return true;
  const prev = UNITS[index - 1];
  return (ensurePath(state).crowns[prev.id] || 0) >= 1;
}

export function crownCount(state, id) {
  return ensurePath(state).crowns[id] || 0;
}

function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function hangulCards(data) {
  const h = data && data.hangul;
  if (!h) return [];
  return [...(h.consonants || []), ...(h.vowels || [])].slice(0, 24).map(item => ({
    id: item.id,
    deckId: 'hangul',
    prompt: item.name,
    answer: item.char,
    speak: item.char,
    note: item.note || '',
  }));
}

function deckCards(deck) {
  return (deck.cards || []).filter(c => c.kind !== 'explain' && c.answer && c.prompt).map(c => ({ ...c, deckId: c.deckId || deck.id }));
}

export function cardsForUnit(unit, data, getDeck) {
  if (unit.id === 'hangul') return hangulCards(data);
  if (unit.id === 'world') {
    return ['colors', 'calendar', 'time'].flatMap(id => deckCards(getDeck(id) || { cards: [] }));
  }
  if (unit.id === 'builder') {
    const deck = getDeck('builder');
    return [];
  }
  const deck = getDeck(unit.id);
  return deck ? deckCards(deck) : [];
}

export function builderCards(drills) {
  return (drills || []).slice(0, 14).map(d => ({
    id: d.id,
    deckId: 'builder',
    prompt: d.en,
    answer: (d.answer || []).join(' '),
    speak: (d.answer || []).join(' '),
    tiles: (d.tiles || []).map(t => t.text),
    build: true,
  }));
}

function dueCards(state, pools) {
  const now = Date.now();
  const out = [];
  for (const card of pools) {
    const saved = state.decks && state.decks[card.deckId];
    const slot = saved && saved.cards && saved.cards[card.id];
    if (slot && slot.lapses && slot.due <= now) out.push(card);
  }
  return out;
}

export function assembleSession(state, data, getDeck, drills, focusId) {
  const focus = UNITS.find(u => u.id === focusId) || UNITS.find((u, i) => unlocked(state, i) && crownCount(state, u.id) < 1) || UNITS[0];
  let fresh = focus.id === 'builder' ? builderCards(drills) : cardsForUnit(focus, data, getDeck);
  fresh = shuffle(fresh);
  const all = UNITS.flatMap(u => u.id === 'builder' ? builderCards(drills) : u.id === 'hangul' ? hangulCards(data) : cardsForUnit(u, data, getDeck));
  const due = shuffle(dueCards(state, all)).slice(0, 6);
  const seen = new Set(due.map(c => c.id));
  const neu = fresh.filter(c => !seen.has(c.id)).slice(0, Math.max(0, 10 - due.length));
  return { unit: focus, cards: due.concat(neu).slice(0, 10) };
}

function distractors(card, pool, field, n) {
  const correct = card[field];
  const opts = new Set([correct]);
  for (const other of shuffle(pool)) {
    if (opts.size >= n) break;
    if (other[field] && other[field] !== correct) opts.add(other[field]);
  }
  let salt = 1;
  while (opts.size < n) {
    opts.add(field === 'answer' ? correct + salt : correct + ' ' + salt);
    salt += 1;
  }
  return shuffle([...opts]);
}

export function buildItems(cards) {
  const items = [];
  let i = 0;
  while (i < cards.length && items.length < 8) {
    const card = cards[i];
    const words = String(card.answer || '').split(/\s+/).filter(Boolean);
    if (card.build && words.length >= 2 && items.length === 3) {
      items.push({ type: 'build', card });
      i += 1;
      continue;
    }
    if (card.digit && items.length % 4 === 3) {
      items.push({ type: 'type', card });
      i += 1;
      continue;
    }
    if (items.length === 2 && i + 3 < cards.length) {
      items.push({ type: 'match', cards: cards.slice(i, i + 4) });
      i += 4;
      continue;
    }
    if (items.length % 2 === 1) items.push({ type: 'listen', card });
    else items.push({ type: 'choice', card });
    i += 1;
  }
  return items;
}

let run = null;

function recordCard(card, ok) {
  const { state } = run;
  if (!state.decks) state.decks = {};
  const id = card.deckId || 'lesson';
  if (!state.decks[id]) state.decks[id] = { correct: 0, wrong: 0, cards: {}, direction: 'enko', shuffle: true };
  const deck = state.decks[id];
  if (!deck.cards) deck.cards = {};
  const slot = deck.cards[card.id] || { correct: 0, wrong: 0, due: 0, streak: 0, lapses: 0 };
  if (ok) {
    slot.correct += 1;
    slot.streak = (slot.streak || 0) + 1;
    slot.lapses = 0;
    slot.due = Date.now() + Math.min(24, 2 * slot.streak) * 60 * 1000;
    deck.correct += 1;
    run.combo = (run.combo || 0) + 1;
    const gain = 10 * Math.min(run.combo, 4);
    run.xp += gain;
    const before = Math.floor((state.xp || 0) / 80) + 1;
    awardXp(state, gain);
    const after = Math.floor((state.xp || 0) / 80) + 1;
    if (after > before && run.hooks.onLevel) run.hooks.onLevel(after);
    playFx('ok', state.muted);
  } else {
    slot.wrong += 1;
    slot.streak = 0;
    slot.lapses = (slot.lapses || 0) + 1;
    slot.due = Date.now() - 1000;
    deck.wrong += 1;
    run.combo = 0;
    run.hearts = Math.max(0, run.hearts - 1);
    playFx('no', state.muted);
  }
  deck.cards[card.id] = slot;
  run.seen += 1;
  if (ok) run.correct += 1;
  ensurePath(state).answered = (ensurePath(state).answered || 0) + 1;
  run.hooks.persist();
}

function starsFor(correct, seen) {
  if (!seen) return 0;
  const acc = correct / seen;
  if (acc >= 1) return 3;
  if (acc >= 0.8) return 2;
  return 1;
}

function grant(state, unitId, stars) {
  const path = ensurePath(state);
  const prev = path.crowns[unitId] || 0;
  if (stars > prev) path.crowns[unitId] = stars;
  path.lessons = (path.lessons || 0) + 1;
  if (stars === 3) path.perfect = (path.perfect || 0) + 1;
  const idx = UNITS.findIndex(u => u.id === unitId);
  if (idx >= 0 && idx < UNITS.length - 1 && stars >= 1 && !path.chests[unitId]) {
    path.chests[unitId] = true;
    awardXp(state, 20);
    run.chest = true;
  }
  const badges = path.badges;
  if (path.lessons >= 1) badges.first = true;
  if ((state.streak.count || 0) >= 7) badges.streak7 = true;
  if ((path.answered || 0) >= 100) badges.cards100 = true;
  if (stars === 3) badges.perfect = true;
  if ((path.crowns.basics || 0) >= 1) badges.numbers = true;
  if ((path.crowns.hangul || 0) >= 1) badges.hangul = true;
  if ((state.speedBest || 0) >= 8) badges.speed = true;
}

export function openLesson(root, pack, state, hooks) {
  const items = buildItems(pack.cards);
  run = {
    root, state, hooks,
    unit: pack.unit,
    items,
    index: 0,
    combo: 0,
    hearts: 5,
    xp: 0,
    seen: 0,
    correct: 0,
    started: Date.now(),
    chest: false,
    locked: false,
  };
  paintItem();
}

function hud() {
  const pct = run.items.length ? Math.round(run.index / run.items.length * 100) : 0;
  const hearts = Array.from({ length: 5 }, (_, i) => `<i class="${i < run.hearts ? 'on' : ''}"></i>`).join('');
  return `<div class="session-hud">
    <div class="session-bar"><i style="width:${pct}%"></i></div>
    <div class="hud-row"><span class="hearts">${hearts}</span><span class="combo">${run.combo > 1 ? run.combo + 'x' : ''}</span></div>
  </div>`;
}

function paintItem() {
  const item = run.items[run.index];
  if (!item) return finishLesson();
  const root = run.root;
  root.innerHTML = `
    <button type="button" id="lesson-quit" class="ghost">Home</button>
    ${hud()}
    <div id="q-body"></div>
    <div id="q-sheet"></div>`;
  $('#lesson-quit', root).onclick = () => run.hooks.exit();
  if (item.type === 'choice') paintChoice(item);
  else if (item.type === 'listen') paintListen(item);
  else if (item.type === 'match') paintMatch(item);
  else if (item.type === 'build') paintBuild(item);
  else paintType(item);
}

function pool() {
  return run.items.flatMap(item => item.cards || (item.card ? [item.card] : []));
}

function sheet(ok, answer, extra) {
  run.locked = true;
  const host = $('#q-sheet', run.root);
  host.innerHTML = `
    <div class="fb-banner ${ok ? 'ok' : 'no'}">
      <div class="fb-title">${ok ? 'Correct' : 'Not quite'}</div>
      <div class="fb-char">${esc(answer)}</div>
      ${extra ? `<p class="fb-tip">${esc(extra)}</p>` : ''}
      <p class="fb-pause">${ok ? 'Good. This card waits longer before it returns.' : 'Again. This card comes back in a few cards.'}</p>
      <button type="button" id="study-next" class="drill-next">Continue</button>
    </div>`;
  $('#study-next', host).onclick = () => {
    run.index += 1;
    run.locked = false;
    paintItem();
  };
}

function paintChoice(item) {
  const card = item.card;
  const options = distractors(card, pool(), 'answer', 4);
  $('#q-body', run.root).innerHTML = `
    <p class="q-kicker">Tap the match</p>
    <div class="prompt">${esc(card.prompt)}</div>
    <div class="choice-grid" id="q-choices">
      ${options.map(opt => `<button type="button" data-opt="${esc(opt)}">${esc(opt)}</button>`).join('')}
    </div>`;
  $$('#q-body button', run.root).forEach(btn => {
    btn.onclick = () => {
      if (run.locked) return;
      const ok = btn.dataset.opt === card.answer;
      $$('#q-body button', run.root).forEach(b => {
        b.disabled = true;
        if (b.dataset.opt === card.answer) b.classList.add('correct');
        else if (b === btn) b.classList.add('wrong');
      });
      recordCard(card, ok);
      sheet(ok, card.answer, card.prompt);
    };
  });
}

function paintListen(item) {
  const card = item.card;
  const heard = card.speak || card.answer;
  const options = distractors(card, pool(), 'prompt', 4);
  $('#q-body', run.root).innerHTML = `
    <p class="q-kicker">Listen and pick</p>
    <button type="button" id="q-hear" class="primary">Play</button>
    <div class="choice-grid" id="q-choices">
      ${options.map(opt => `<button type="button" data-opt="${esc(opt)}">${esc(opt)}</button>`).join('')}
    </div>`;
  const play = () => { if (hasHangul(heard)) run.hooks.speak(heard); };
  $('#q-hear', run.root).onclick = play;
  play();
  $$('#q-choices button', run.root).forEach(btn => {
    btn.onclick = () => {
      if (run.locked) return;
      const ok = btn.dataset.opt === card.prompt;
      $$('#q-choices button', run.root).forEach(b => {
        b.disabled = true;
        if (b.dataset.opt === card.prompt) b.classList.add('correct');
        else if (b === btn) b.classList.add('wrong');
      });
      recordCard(card, ok);
      sheet(ok, card.answer, card.prompt);
    };
  });
}

function paintMatch(item) {
  const cards = item.cards;
  const kos = shuffle(cards.map(c => c.answer));
  const ens = shuffle(cards.map(c => c.prompt));
  $('#q-body', run.root).innerHTML = `
    <p class="q-kicker">Match the pairs</p>
    <div class="match-grid">
      <div id="match-ko">${kos.map(k => `<button type="button" data-side="ko" data-val="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <div id="match-en">${ens.map(k => `<button type="button" data-side="en" data-val="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    </div>`;
  let pick = null;
  const left = new Map(cards.map(c => [c.answer, c]));
  $$('#q-body button', run.root).forEach(btn => {
    btn.onclick = () => {
      if (run.locked || btn.disabled) return;
      if (!pick) {
        pick = btn;
        btn.classList.add('selected');
        return;
      }
      if (pick === btn) return;
      if (pick.dataset.side === btn.dataset.side) {
        pick.classList.remove('selected');
        pick = btn;
        btn.classList.add('selected');
        return;
      }
      const koBtn = pick.dataset.side === 'ko' ? pick : btn;
      const enBtn = pick.dataset.side === 'en' ? pick : btn;
      const card = left.get(koBtn.dataset.val);
      const ok = card && card.prompt === enBtn.dataset.val;
      pick.classList.remove('selected');
      pick = null;
      if (ok) {
        koBtn.disabled = true;
        enBtn.disabled = true;
        koBtn.classList.add('correct');
        enBtn.classList.add('correct');
        recordCard(card, true);
        const remain = run.root.querySelector('#q-body button:not(:disabled)');
        if (!remain) sheet(true, 'All four pairs', '');
      } else {
        koBtn.classList.add('wrong');
        enBtn.classList.add('wrong');
        recordCard(card || cards[0], false);
        setTimeout(() => {
          koBtn.classList.remove('wrong');
          enBtn.classList.remove('wrong');
        }, 350);
      }
    };
  });
}

function paintBuild(item) {
  const card = item.card;
  const tiles = shuffle((card.tiles && card.tiles.length ? card.tiles : String(card.answer).split(/\s+/)).filter(Boolean));
  $('#q-body', run.root).innerHTML = `
    <p class="q-kicker">Build the sentence</p>
    <div class="prompt">${esc(card.prompt)}</div>
    <div class="drop-row" id="build-drop"></div>
    <div class="bank-row" id="build-bank">
      ${tiles.map((t, i) => `<button type="button" class="tile" data-i="${i}" data-role="verb">${esc(t)}</button>`).join('')}
    </div>
    <button type="button" id="build-check" class="primary">Check</button>`;
  const placed = [];
  const bank = $('#build-bank', run.root);
  const drop = $('#build-drop', run.root);
  $$('#build-bank button', run.root).forEach(btn => {
    btn.onclick = () => {
      if (run.locked) return;
      placed.push(btn.textContent);
      drop.appendChild(btn);
    };
  });
  $('#build-check', run.root).onclick = () => {
    if (run.locked) return;
    const target = (card.tiles && card.tiles.length ? card.tiles : String(card.answer).split(/\s+/)).join(' ');
    const ok = placed.join(' ') === target || placed.join('') === String(card.answer).replace(/\s+/g, '');
    recordCard(card, ok);
    sheet(ok, card.answer, card.prompt);
  };
}

function paintType(item) {
  const card = item.card;
  $('#q-body', run.root).innerHTML = `
    <p class="q-kicker">Type the number</p>
    <div class="prompt hangul-xl">${esc(card.answer)}</div>
    <input id="study-type" class="search" inputmode="numeric" autocomplete="off" placeholder="Type the digit">
    <button type="button" id="study-check" class="primary">Check</button>`;
  const grade = () => {
    if (run.locked) return;
    const got = ($('#study-type', run.root).value || '').replace(/[\s,]/g, '');
    const want = String(card.digit || '').replace(/[\s,]/g, '');
    const ok = got === want;
    recordCard(card, ok);
    sheet(ok, card.digit || card.answer, card.answer);
  };
  $('#study-check', run.root).onclick = grade;
}

function finishLesson() {
  const acc = run.seen ? Math.round(run.correct / run.seen * 100) : 0;
  const secs = Math.max(1, Math.round((Date.now() - run.started) / 1000));
  const stars = starsFor(run.correct, run.seen);
  if (run.unit) grant(run.state, run.unit.id, stars);
  run.hooks.persist();
  if (run.state.confetti !== false && stars >= 2) burstConfetti(run.root);
  playFx('win', run.state.muted);
  const starText = stars === 1 ? '1 star' : stars + ' stars';
  run.root.innerHTML = `
    <div class="celebrate" id="lesson-done">
      <p class="q-kicker">Lesson complete</p>
      <h2>${esc(run.unit ? run.unit.title : 'Play')}</h2>
      <p class="stars" aria-label="${stars} stars">${[1, 2, 3].map(n => `<i class="${n <= stars ? 'on' : ''}">★</i>`).join('')}</p>
      <div class="stat-grid">
        <div class="stat"><div class="n">+${run.xp}</div><div class="l">XP</div></div>
        <div class="stat"><div class="n">${acc}%</div><div class="l">accuracy</div></div>
        <div class="stat"><div class="n">${secs}s</div><div class="l">time</div></div>
      </div>
      ${run.chest ? '<p class="chest">Chest opened. +20 XP</p>' : ''}
      <p class="muted">${starText || 'Finished'}. ${run.correct} of ${run.seen} correct.</p>
      <button type="button" id="lesson-home" class="primary">Continue</button>
    </div>`;
  $('#lesson-home', run.root).onclick = () => run.hooks.exit();
}

export function openSpeed(root, cards, state, hooks) {
  const pool = shuffle(cards).slice(0, 30);
  let index = 0;
  let score = 0;
  let left = 60;
  let timer = null;
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const end = () => {
    stop();
    if (score > (state.speedBest || 0)) state.speedBest = score;
    ensurePath(state);
    if (score >= 8) state.path.badges.speed = true;
    hooks.persist();
    root.innerHTML = `
      <div class="celebrate">
        <h2>Speed round</h2>
        <div class="stat"><div class="n">${score}</div><div class="l">score</div></div>
        <p class="muted">Best ${state.speedBest}</p>
        <button type="button" id="lesson-home" class="primary">Continue</button>
      </div>`;
    $('#lesson-home', root).onclick = () => hooks.exit();
  };
  const ask = () => {
    if (index >= pool.length) return end();
    const card = pool[index];
    const options = distractors(card, pool, 'answer', 4);
    root.innerHTML = `
      <button type="button" id="lesson-quit" class="ghost">Stop</button>
      <p class="q-kicker">Speed round <span id="speed-time">${left}</span>s</p>
      <div class="prompt">${esc(card.prompt)}</div>
      <div class="choice-grid">
        ${options.map(opt => `<button type="button" data-opt="${esc(opt)}">${esc(opt)}</button>`).join('')}
      </div>
      <p class="muted">Score ${score}</p>`;
    $('#lesson-quit', root).onclick = end;
    $$('[data-opt]', root).forEach(btn => {
      btn.onclick = () => {
        if (btn.dataset.opt === card.answer) score += 1;
        index += 1;
        ask();
      };
    });
  };
  timer = setInterval(() => {
    left -= 1;
    const el = $('#speed-time', root);
    if (el) el.textContent = String(left);
    if (left <= 0) end();
  }, 1000);
  ask();
}

export function badgeList(state) {
  const path = ensurePath(state);
  const all = [
    ['first', 'First lesson'],
    ['streak7', '7 day streak'],
    ['cards100', '100 cards'],
    ['perfect', 'Perfect lesson'],
    ['numbers', 'Number master'],
    ['hangul', 'Hangul start'],
    ['speed', 'Speed round'],
  ];
  return all.map(([id, label]) => ({ id, label, on: !!path.badges[id] }));
}
