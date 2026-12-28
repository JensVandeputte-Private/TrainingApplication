// library.js — de oefeningenbibliotheek en de schema-sjablonen.
//
// De gegevens komen uit Supabase (tabellen "exercises" en "program_templates") en worden
// in de lokale database bewaard, zodat de bibliotheek ook offline werkt. Eén keer per week
// (of als je op "Vernieuwen" tikt) halen we een verse kopie op.
//
// Bron van de oefeningen: free-exercise-db (https://github.com/yuhonas/free-exercise-db), Unlicense.
// Namen en uitleg zijn in het Engels; spiergroepen en materiaal vertalen we hieronder naar het Nederlands.

import * as db from './db.js';
import { getClient, currentUser } from './sync.js';

const IMG_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const WEEK = 7 * 24 * 3600 * 1000;

export const MUSCLES = {
  chest: 'Borst', lats: 'Brede rugspier', 'middle back': 'Middenrug', 'lower back': 'Onderrug', traps: 'Trapezius',
  shoulders: 'Schouders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Onderarmen', abdominals: 'Buikspieren',
  quadriceps: 'Quadriceps', hamstrings: 'Hamstrings', glutes: 'Bilspieren', calves: 'Kuiten',
  abductors: 'Abductoren', adductors: 'Adductoren', neck: 'Nek',
};
export const EQUIPMENT = {
  machine: 'Machine', cable: 'Kabel', dumbbell: 'Dumbbell', barbell: 'Halter', 'e-z curl bar': 'EZ-stang',
  'body only': 'Lichaamsgewicht', kettlebells: 'Kettlebell', bands: 'Elastiek', 'medicine ball': 'Medicine ball',
  'exercise ball': 'Fitnessbal', 'foam roll': 'Foamroller', other: 'Overig',
};
const LEVELS = { beginner: 'Beginner', intermediate: 'Gemiddeld', expert: 'Gevorderd' };
const CATEGORIES = { strength: 'Kracht', stretching: 'Stretching', plyometrics: 'Plyometrie', powerlifting: 'Powerlifting', cardio: 'Cardio', 'olympic weightlifting': 'Olympisch gewichtheffen', strongman: 'Strongman' };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (map, v) => map[v] || v || '';
export const imgUrl = path => /^https:\/\//.test(path) ? path : IMG_BASE + path.split('/').map(encodeURIComponent).join('/');

/* ---------- gegevens ---------- */
let catalog = [], byId = new Map(), templates = [];

function index() { byId = new Map(catalog.map(e => [e.id, e])); }
export const exercise = id => byId.get(id) || null;
export const findByName = name => catalog.find(e => e.name.toLowerCase() === String(name).toLowerCase()) || null;
export const allTemplates = () => templates;

// Supabase geeft maximaal 1000 rijen per keer: daarom halen we in stukken op ("paginering").
async function fetchAll(table, columns, order) {
  const sb = getClient(); if (!sb) throw new Error('Geen verbinding met de database.');
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(columns).order(order).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export async function load({ force = false } = {}) {
  const cached = await db.getKV('library');
  if (cached) { catalog = cached.exercises || []; templates = cached.templates || []; index(); }
  const stale = !cached || force || Date.now() - cached.at > WEEK;
  if (stale && navigator.onLine) {
    try {
      const exercises = await fetchAll('exercises', 'id,name,force,level,mechanic,equipment,category,primary_muscles,secondary_muscles,instructions,images,owner', 'name');
      const tpl = await fetchAll('program_templates', 'id,name,description,days_per_week,level,source,days,sort', 'sort');
      catalog = exercises; templates = tpl; index();
      await db.setKV('library', { at: Date.now(), exercises, templates: tpl });
    } catch (err) { if (!cached) throw err; }
  }
  return catalog.length;
}

/* ---------- slimme keuzes ---------- */
// Standaard sets/reps/rust: basisoefeningen zwaarder, isolatie lichter.
export function defaultsFor(e) {
  if (e.category === 'cardio') return { s: 1, r: '10 min', rest: 0, c: true };
  if (e.category === 'stretching') return { s: 2, r: '30 sec', rest: 30 };
  return e.mechanic === 'compound' ? { s: 3, r: '8-12', rest: 120 } : { s: 3, r: '10-15', rest: 60 };
}
// Vervangers: zelfde hoofdspier en soort oefening, bij voorkeur op een machine, kabel of met dumbbells.
const PREF = ['machine', 'cable', 'dumbbell', 'body only', 'barbell', 'e-z curl bar'];
export function suggestAlternatives(e, n = 4) {
  if (!e) return [];
  const m = e.primary_muscles[0];
  return catalog
    .filter(o => o.id !== e.id && o.primary_muscles[0] === m && o.category === e.category && o.mechanic === e.mechanic && o.force === e.force)
    .sort((a, b) => (PREF.indexOf(a.equipment) + 9) % 9 - (PREF.indexOf(b.equipment) + 9) % 9 || (a.level === 'beginner' ? -1 : 1))
    .slice(0, n).map(o => o.name);
}
// Een sjabloon omzetten naar een schema voor de app.
export function templateToPlan(t, newId) {
  return {
    days: t.days.map(d => {
      const xs = d.x.map(x => {
        const e = exercise(x.ref);
        return { id: newId('x'), ref: x.ref, n: e?.name || x.ref, s: x.s, r: x.r, rest: x.rest, t: x.t || '', c: !!x.c, alts: x.alts || suggestAlternatives(e) };
      });
      // "Superset met …" in de tip: koppel aan de volgende oefening
      xs.forEach((x, i) => { if (/^superset/i.test(x.t) && xs[i + 1]) { const g = x.g || newId('g'); x.g = xs[i + 1].g = g; } });
      return { id: newId('d'), name: d.name, focus: d.focus || '', x: xs };
    }),
  };
}

/* ---------- het venster (sheet) ---------- */
const sheet = () => document.getElementById('lib');
let opts = {}, query = '', fMuscle = '', fEquip = '', shown = 60, frameTimer = null;

export function open(options = {}) {
  opts = options; query = ''; fMuscle = options.muscle || ''; fEquip = ''; shown = 60;
  const s = sheet();
  s.querySelector('#libTitle').textContent = options.title || 'Oefeningen';
  s.querySelector('#libSearch').value = '';
  s.querySelector('#libMuscle').value = fMuscle;
  s.querySelector('#libEquip').value = '';
  s.querySelector('#libBlank').hidden = options.mode !== 'add';
  s.hidden = false; document.body.classList.add('noscroll');
  if (options.detail) showDetail(options.detail); else showList();
  if (!catalog.length) {
    s.querySelector('#libList').innerHTML = '<p class="empty">Bibliotheek laden…</p>';
    load().then(showList).catch(() => { s.querySelector('#libList').innerHTML = '<p class="empty">De bibliotheek kon niet geladen worden. Controleer je internet.</p>'; });
  }
}
export function close() {
  clearInterval(frameTimer);
  sheet().hidden = true; document.body.classList.remove('noscroll');
}

function matches(e) {
  if (fMuscle && !e.primary_muscles.includes(fMuscle)) return false;
  if (fEquip && e.equipment !== fEquip) return false;
  if (!query) return true;
  const hay = `${e.name} ${e.primary_muscles.map(m => nl(MUSCLES, m)).join(' ')} ${nl(EQUIPMENT, e.equipment)}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every(w => hay.includes(w));
}
function showList() {
  clearInterval(frameTimer);
  const s = sheet();
  s.querySelector('#libListView').hidden = false; s.querySelector('#libDetail').hidden = true;
  // Bij wisselen: eerst wat het meest lijkt op de oefening die je vervangt (zelfde spier, beweging en soort).
  // Anders: eigen oefeningen eerst, dan kracht, dan de rest.
  const like = opts.similarTo && exercise(opts.similarTo);
  const score = e => like ? -((e.primary_muscles[0] === like.primary_muscles[0]) * 4 + (e.force === like.force) * 2 + (e.mechanic === like.mechanic) + (e.category === like.category) * 2) : 0;
  const rank = e => score(e) * 10 + (e.owner ? 0 : e.category === 'strength' ? 1 : 2);
  const list = catalog.filter(matches).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  s.querySelector('#libCount').textContent = `${list.length} oefeningen`;
  s.querySelector('#libList').innerHTML = list.slice(0, shown).map(e => `
    <button class="lrow" data-ex="${esc(e.id)}">
      ${e.images[0] ? `<img loading="lazy" alt="" src="${esc(imgUrl(e.images[0]))}">` : '<span class="noimg">eigen</span>'}
      <span><b>${esc(e.name)}</b><small>${esc(e.primary_muscles.map(m => nl(MUSCLES, m)).join(', '))} · ${esc(nl(EQUIPMENT, e.equipment))}</small></span>
    </button>`).join('') + (list.length > shown ? `<button class="ghost wide" id="libMore">Toon meer (${list.length - shown})</button>` : '')
    + (!list.length ? '<p class="empty">Niets gevonden. Probeer een ander woord of minder filters.</p>' : '');
}
function showDetail(id) {
  const e = exercise(id); if (!e) return;
  const s = sheet();
  s.querySelector('#libListView').hidden = true; s.querySelector('#libDetail').hidden = false;
  const action = opts.mode === 'add' ? 'Toevoegen aan schema' : opts.mode === 'swap' ? 'Kies als vervanger' : '';
  s.querySelector('#libDetail').innerHTML = `
    <button class="ghost" id="libBack">← Terug</button>
    ${e.images.length ? `<div class="frames"><img id="libFrame" alt="${esc(e.name)}" src="${esc(imgUrl(e.images[0]))}"></div>` : ''}
    <h2 style="margin-top:12px">${esc(e.name)}</h2>
    <div class="tags">${e.primary_muscles.map(m => `<span class="tag main">${esc(nl(MUSCLES, m))}</span>`).join('')}
      ${e.secondary_muscles.map(m => `<span class="tag">${esc(nl(MUSCLES, m))}</span>`).join('')}</div>
    <p class="hint">${[nl(EQUIPMENT, e.equipment), nl(CATEGORIES, e.category), nl(LEVELS, e.level), e.mechanic === 'compound' ? 'basisoefening' : e.mechanic === 'isolation' ? 'isolatie' : ''].filter(Boolean).map(esc).join(' · ')}</p>
    ${e.instructions.length ? `<h3 style="margin-top:14px;font-size:17px">Uitvoering <small class="hint">(Engels)</small></h3><ol class="steps">${e.instructions.map(i => `<li>${esc(i)}</li>`).join('')}</ol>` : ''}
    ${action ? `<button class="primary" id="libPick" data-ex="${esc(e.id)}">${action}</button>` : ''}
    ${e.owner && currentUser() ? `<button class="ghost danger wide" id="libDelete" data-ex="${esc(e.id)}">Eigen oefening verwijderen</button>` : ''}`;
  // de twee foto's afwisselen: zo zie je begin- en eindpositie
  clearInterval(frameTimer);
  if (e.images.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let i = 0; frameTimer = setInterval(() => { const img = document.getElementById('libFrame'); if (!img) return clearInterval(frameTimer); i = (i + 1) % e.images.length; img.src = imgUrl(e.images[i]); }, 1100);
  }
  s.querySelector('.libbody').scrollTop = 0;
}

/* ---------- eigen oefening ---------- */
async function saveOwn(form) {
  const name = form.ownName.value.trim(); if (!name) return;
  const sb = getClient(), u = currentUser();
  if (!sb || !u) { form.querySelector('.hint').textContent = 'Log eerst in (Schema → Account) om eigen oefeningen te bewaren.'; return; }
  const rec = { id: 'own-' + crypto.randomUUID(), name, equipment: form.ownEquip.value, category: 'strength', mechanic: form.ownMech.value,
    primary_muscles: [form.ownMuscle.value], secondary_muscles: [], instructions: form.ownNote.value.trim() ? [form.ownNote.value.trim()] : [], images: [], level: 'beginner', force: null };
  const { data, error } = await sb.from('exercises').insert(rec).select().single();
  if (error) { form.querySelector('.hint').textContent = 'Opslaan lukte niet: ' + error.message; return; }
  catalog.push(data); index();
  const cached = await db.getKV('library'); if (cached) { cached.exercises.push(data); await db.setKV('library', cached); }
  form.reset(); form.hidden = true; showDetail(data.id);
}

/* ---------- koppelen aan de HTML ---------- */
export function init() {
  const s = sheet();
  const opt = (map) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  s.querySelector('#libMuscle').innerHTML = '<option value="">Alle spiergroepen</option>' + opt(MUSCLES);
  s.querySelector('#libEquip').innerHTML = '<option value="">Alle materiaal</option>' + opt(EQUIPMENT);
  s.querySelector('#ownMuscle').innerHTML = opt(MUSCLES);
  s.querySelector('#ownEquip').innerHTML = opt(EQUIPMENT);
  let t;
  s.querySelector('#libSearch').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { query = e.target.value.trim(); shown = 60; showList(); }, 150); });
  s.querySelector('#libMuscle').addEventListener('change', e => { fMuscle = e.target.value; shown = 60; showList(); });
  s.querySelector('#libEquip').addEventListener('change', e => { fEquip = e.target.value; shown = 60; showList(); });
  s.querySelector('#libClose').addEventListener('click', close);
  s.querySelector('#libBlank').addEventListener('click', () => { const fn = opts.onBlank; close(); fn?.(); });
  s.querySelector('#libOwnBtn').addEventListener('click', () => { const f = s.querySelector('#ownForm'); f.hidden = !f.hidden; if (!f.hidden) f.ownName.focus(); });
  s.querySelector('#ownForm').addEventListener('submit', e => { e.preventDefault(); saveOwn(e.target); });
  s.addEventListener('click', async e => {
    const more = e.target.closest('#libMore'); if (more) { shown += 60; showList(); return; }
    if (e.target.closest('#libBack')) { showList(); return; }
    const pick = e.target.closest('#libPick');
    if (pick) { const ex = exercise(pick.dataset.ex), fn = opts.onPick; close(); fn?.(ex); return; }
    const del = e.target.closest('#libDelete');
    if (del) {
      const { error } = await getClient().from('exercises').delete().eq('id', del.dataset.ex);
      if (!error) { catalog = catalog.filter(x => x.id !== del.dataset.ex); index(); const c = await db.getKV('library'); if (c) { c.exercises = catalog; await db.setKV('library', c); } showList(); }
      return;
    }
    const row = e.target.closest('.lrow'); if (row) showDetail(row.dataset.ex);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !s.hidden) close(); });
}
