// app.js — de logica van de app.
// Opbouw van dit bestand:
//   1. hulpfuncties
//   2. gegevens laden en bewaren
//   3. navigatie tussen de 5 schermen
//   4. scherm Training      (sets loggen, wisselen, opslaan)
//   5. scherm Voortgang     (grafieken + geschiedenis)
//   6. scherm Lichaam       (gewicht en metingen)
//   7. scherm Cardio        (stappen en cardio)
//   8. scherm Schema        (oefeningen aanpassen, backup)
//   9. rusttimer
//  10. opstarten
//
// Een belangrijk idee: de "state" (toestand) staat in gewone JavaScript-variabelen.
// Bij elke wijziging bewaren we die in de database en tekenen we het scherm opnieuw (render).

import * as db from './db.js';
import { DEFAULT_PLAN, DEFAULT_REFS } from './plan.js';
import { lineChart, barChart } from './charts.js';
import * as sync from './sync.js';
import * as lib from './library.js';

/* ---------- 1. hulpfuncties ---------- */
const $ = sel => document.querySelector(sel);
// esc() maakt tekst veilig om in HTML te zetten (zodat bv. een "<" in een notitie geen code wordt).
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = s => parseDate(s).toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtNum = n => (Math.round(n * 10) / 10).toLocaleString('nl-BE');
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const topReps = r => { const m = String(r).match(/(\d+)(?:-(\d+))?/); return m ? Number(m[2] || m[1]) : 0; };
const slug = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const restLabel = s => s >= 120 ? `${(s / 60).toLocaleString('nl-BE')} min` : `${s} sec`;
// maandag van de week waarin een datum valt
const weekStart = s => { const d = parseDate(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); };
const lastWeeks = n => { const out = []; let w = parseDate(weekStart(today())); for (let i = 0; i < n; i++) { out.unshift(isoDate(w)); w.setDate(w.getDate() - 7); } return out; };

// Eigen ja/nee-venster (mooier dan de standaard confirm() van de browser).
function ask(msg, yes = 'Ja') {
  const d = $('#confirm');
  if (!d.showModal) return Promise.resolve(window.confirm(msg));
  $('#cMsg').textContent = msg; $('#cYes').textContent = yes;
  d.showModal();
  return new Promise(res => {
    const done = v => { d.close(); $('#cYes').onclick = $('#cNo').onclick = null; res(v); };
    $('#cYes').onclick = () => done(true);
    $('#cNo').onclick = () => done(false);
  });
}
function flash(msg) { $('#status').textContent = msg; clearTimeout(flash.t); flash.t = setTimeout(setStatus, 4000); }
function setStatus() {
  const st = sync.state, time = t => new Date(t).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
  const where = st.status === 'ok' ? `gesynchroniseerd ${time(st.lastSync)}` : st.status === 'bezig' ? 'synchroniseren…'
    : st.status === 'fout' ? 'synchronisatie mislukt, nieuwe poging volgt' : 'alleen op dit toestel';
  $('#status').textContent = `${db.IS_STAGING ? 'STAGING · ' : ''}${sessions.length} trainingen · ${where}`;
}

/* ---------- 2. gegevens ---------- */
let plan;                 // je schema: { days: [...] }
let sessions = [];        // trainingen, nieuwste eerst
let body = [];            // metingen, oudste eerst
let activity = [];        // stappen en cardio, oudste eerst
let goal = null;          // doelgewicht
let state = { day: null, draft: {}, note: {}, swap: {} }; // wat je nu aan het invullen bent
let view = 'train', planDay = null, openSwap = null, metric = 'e1rm';

async function loadAll() {
  plan = (await db.getKV('plan')) || structuredClone(DEFAULT_PLAN);
  Object.assign(state, (await db.getKV('state')) || {});
  goal = (await db.getKV('goal')) ?? null;
  sessions = (await db.all('sessions')).sort((a, b) => b.savedAt - a.savedAt);
  body = (await db.all('body')).sort((a, b) => a.date.localeCompare(b.date));
  activity = (await db.all('activity')).sort((a, b) => a.date.localeCompare(b.date));
  // Oudere schema's: koppel de standaardoefeningen aan de bibliotheek (voor foto's en uitleg).
  for (const d of plan.days) for (const x of d.x) if (!x.ref && DEFAULT_REFS[x.id]) x.ref = DEFAULT_REFS[x.id];
  if (!dayById(state.day)) state.day = nextDayId();
  if (!dayById(planDay)) planDay = plan.days[0].id;
}
// Bewaren met een kleine vertraging, zodat we niet bij elke toetsaanslag schrijven.
function saveState() { clearTimeout(saveState.t); saveState.t = setTimeout(() => db.setKV('state', state), 300); }
function savePlan() { clearTimeout(savePlan.t); savePlan.t = setTimeout(() => db.setKV('plan', plan), 400); }

const dayById = id => plan.days.find(d => d.id === id);
const exById = id => { for (const d of plan.days) { const x = d.x.find(x => x.id === id); if (x) return x; } return null; };
function nextDayId() {
  const last = sessions[0];
  if (!last) return plan.days[0].id;
  const i = plan.days.findIndex(d => d.id === last.dayId || d.name === last.day);
  return plan.days[(i + 1) % plan.days.length].id;
}
// Met "Wisselen" krijgt een oefening een eigen sleutel, zoals "la3:leg-press".
// Zo heeft elke vervanger zijn eigen geschiedenis.
const swapOf = x => state.swap[state.day]?.[x.id] || null;
const keyOf = x => { const s = swapOf(x); return s ? `${x.id}:${slug(s)}` : x.id; };
function lastFor(key) {
  for (const s of sessions) { const e = s.entries?.[key]; if (e && e.some(v => v[0] != null || v[1] != null)) return { s, e }; }
  return null;
}
function nameOfKey(key, s) {
  const [id] = key.split(':'); const x = exById(id);
  if (key === id) return x ? x.n : id;
  return (s?.names?.[key]) || sessions.find(z => z.names?.[key])?.names[key] || key.split(':')[1];
}

/* ---------- 3. navigatie ---------- */
const TITLES = { train: 'Training', progress: 'Voortgang', body: 'Lichaam', cardio: 'Cardio', plan: 'Schema' };
function show(v) {
  view = v;
  for (const k of Object.keys(TITLES)) $('#v-' + k).hidden = k !== v;
  for (const b of document.querySelectorAll('#tabbar button')) b.setAttribute('aria-pressed', b.dataset.v === v);
  $('#title').textContent = TITLES[v];
  render();
  window.scrollTo({ top: 0 });
}
function render() {
  if (view === 'train') renderTrain();
  if (view === 'progress') renderProgress();
  if (view === 'body') renderBody();
  if (view === 'cardio') renderCardio();
  if (view === 'plan') renderPlan();
}
$('#tabbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });

/* ---------- 4. Training ---------- */
function dayChips(sel, current) {
  $(sel).innerHTML = plan.days.map(d => `<button data-d="${esc(d.id)}" aria-pressed="${d.id === current}">${esc(d.name)}<small>${esc(d.focus || '')}</small></button>`).join('');
}
// Welke oefening uit de bibliotheek hoort bij deze kaart? Bij een vervanger zoeken we op naam.
function refOf(x) {
  const sw = swapOf(x);
  if (!sw) return x.ref && lib.exercise(x.ref) ? x.ref : null;
  return lib.findByName(sw)?.id || null;
}
function prevText(x, key) {
  const p = lastFor(key); if (!p) return '';
  const sets = p.e.filter(v => v[0] != null || v[1] != null).map(v => x.c ? `${v[1] ?? '?'} min` : `${v[0] ?? '–'} kg × ${v[1] ?? '–'}`).join(' · ');
  const hit = !x.c && p.e.length >= x.s && p.e.slice(0, x.s).every(v => v[1] != null && v[1] >= topReps(x.r));
  return `<p class="prev">Vorige keer (${esc(fmtDate(p.s.date))}): <b>${esc(sets)}</b></p>` + (hit ? '<span class="up">Alle sets op max: tijd om zwaarder te gaan</span>' : '');
}
const filledCount = (x, vals) => vals.filter(v => v && (x.c ? v[1] != null : v[0] != null && v[1] != null)).length;

function renderTrain() {
  dayChips('#dayTabs', state.day);
  const day = dayById(state.day), dr = state.draft[state.day] || {};
  $('#exList').innerHTML = day.x.map(x => {
    const key = keyOf(x), sw = swapOf(x), p = lastFor(key), vals = dr[key] || [];
    const attrs = i => `data-x="${esc(key)}" data-e="${esc(x.id)}" data-i="${i}"`;
    const rows = Array.from({ length: x.s }, (_, i) => {
      const v = vals[i] || [], pv = p?.e[i] || [];
      return x.c
        ? `<span class="n">${i + 1}</span><input inputmode="decimal" aria-label="Minuten" placeholder="${esc(pv[1] ?? 'min')}" ${attrs(i)} data-k="1" value="${esc(v[1] ?? '')}" style="grid-column:span 2">`
        : `<span class="n">${i + 1}</span><input inputmode="decimal" aria-label="Set ${i + 1} kg" placeholder="${esc(pv[0] ?? 'kg')}" ${attrs(i)} data-k="0" value="${esc(v[0] ?? '')}"><input inputmode="numeric" aria-label="Set ${i + 1} herhalingen" placeholder="${esc(pv[1] ?? 'reps')}" ${attrs(i)} data-k="1" value="${esc(v[1] ?? '')}">`;
    }).join('');
    const panel = openSwap === x.id ? `<div class="swp">
        ${(x.alts || []).map(a => `<button class="chip${a === sw ? ' on' : ''}" data-pick="${esc(x.id)}" data-name="${esc(a)}">${esc(a)}</button>`).join('')}
        <form class="own" data-own="${esc(x.id)}"><input id="own-${esc(x.id)}" placeholder="Andere oefening…" aria-label="Andere oefening"><button class="chip">Kies</button></form>
        <button class="chip" data-libswap="${esc(x.id)}">Zoek in bibliotheek…</button>
        ${sw ? `<button class="chip" data-pick="${esc(x.id)}" data-name="">Terug naar ${esc(x.n)}</button>` : ''}</div>` : '';
    const ref = refOf(x);
    return `<article class="ex${filledCount(x, vals) >= x.s ? ' done' : ''}" id="ex-${esc(x.id)}">
      <div class="exh"><div><h3>${esc(sw || x.n)}</h3>
        ${sw ? `<div class="alt swapped">in plaats van ${esc(x.n)}</div>` : x.a ? `<div class="alt">${esc(x.a)}</div>` : ''}
        <div class="meta">${x.c ? esc(x.r) : `${x.s} sets × ${esc(x.r)} reps`}${x.rest ? ` · rust ${restLabel(x.rest)}` : ''}</div></div>
        <button class="ghost swb" data-swap="${esc(x.id)}" aria-expanded="${openSwap === x.id}">Wisselen</button></div>
      ${panel}${prevText(x, key)}
      <div class="sets">${x.c ? '<span></span><span class="h" style="grid-column:span 2">Minuten</span>' : '<span></span><span class="h">Kg</span><span class="h">Reps</span>'}${rows}</div>
      <div class="row">${x.rest ? `<button class="rest" data-rest="${x.rest}" data-n="${esc(sw || x.n)}">Rust ${restLabel(x.rest)}</button>` : ''}${p && !x.c ? `<button class="ghost" data-copy="${esc(key)}" data-e="${esc(x.id)}">Vorige overnemen</button>` : ''}${ref ? `<button class="ghost info" data-info="${esc(ref)}">Uitleg</button>` : ''}</div>
      ${x.t ? `<details class="tip"><summary>Tip</summary>${esc(x.t)}</details>` : ''}
    </article>`;
  }).join('');
  $('#note').value = state.note[state.day] || '';
}

$('#dayTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.day = b.dataset.d; openSwap = null; saveState(); renderTrain(); });

// Elke toetsaanslag in een set-vakje komt hier binnen.
$('#v-train').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'note') { state.note[state.day] = t.value; saveState(); return; }
  if (!t.dataset.x) return;
  const dr = state.draft[state.day] ??= {};
  const arr = dr[t.dataset.x] ??= [];
  const i = +t.dataset.i;
  for (let j = 0; j <= i; j++) arr[j] ??= [null, null];
  arr[i][+t.dataset.k] = t.value === '' ? null : num(t.value);
  saveState();
  const x = exById(t.dataset.e);
  $('#ex-' + CSS.escape(x.id)).classList.toggle('done', filledCount(x, arr) >= x.s);
});

$('#exList').addEventListener('click', e => {
  const r = e.target.closest('[data-rest]'); if (r) { startTimer(+r.dataset.rest, r.dataset.n); return; }
  const c = e.target.closest('[data-copy]');
  if (c) { const p = lastFor(c.dataset.copy); if (!p) return; (state.draft[state.day] ??= {})[c.dataset.copy] = p.e.map(v => [...v]); saveState(); renderTrain(); return; }
  const s = e.target.closest('[data-swap]'); if (s) { openSwap = openSwap === s.dataset.swap ? null : s.dataset.swap; renderTrain(); return; }
  const pk = e.target.closest('[data-pick]'); if (pk) { pickSwap(pk.dataset.pick, pk.dataset.name); return; }
  const inf = e.target.closest('[data-info]'); if (inf) { lib.open({ mode: 'browse', detail: inf.dataset.info, title: 'Uitleg' }); return; }
  const ls = e.target.closest('[data-libswap]');
  if (ls) {
    const x = exById(ls.dataset.libswap), base = x.ref && lib.exercise(x.ref);
    lib.open({ mode: 'swap', title: `Vervanger voor ${x.n}`, muscle: base?.primary_muscles[0] || '', similarTo: base?.id, onPick: ex => pickSwap(x.id, ex.name) });
  }
});
$('#exList').addEventListener('submit', e => {
  e.preventDefault(); const f = e.target.closest('[data-own]'); if (!f) return;
  const v = document.getElementById('own-' + f.dataset.own).value.trim().slice(0, 60);
  if (v) pickSwap(f.dataset.own, v);
});
function pickSwap(id, name) {
  const m = state.swap[state.day] ??= {};
  if (name && slug(name)) m[id] = name; else delete m[id];
  openSwap = null; saveState(); renderTrain();
  document.getElementById('ex-' + id)?.scrollIntoView({ block: 'nearest' });
}

$('#saveBtn').addEventListener('click', async () => {
  const day = dayById(state.day), dr = state.draft[state.day] || {}, entries = {}, names = {};
  for (const x of day.x) {
    const k = keyOf(x), e = (dr[k] || []).filter(v => v && (v[0] != null || v[1] != null));
    if (e.length) { entries[k] = e; if (k !== x.id) names[k] = swapOf(x); }
  }
  if (!Object.keys(entries).length) { flash('Vul eerst minstens één set in.'); return; }
  const rec = { id: newId('s'), date: today(), dayId: day.id, day: day.name, savedAt: Date.now(), entries, names, note: (state.note[state.day] || '').trim() };
  try {
    await db.put('sessions', rec);
    sessions.unshift(rec);
    delete state.draft[state.day]; delete state.note[state.day];
    state.day = nextDayId(); openSwap = null;
    await db.setKV('state', state);
    renderTrain(); window.scrollTo({ top: 0 });
    flash(`${day.name} opgeslagen. Volgende keer: ${dayById(state.day).name}.`);
  } catch { flash('Opslaan lukte niet. Je invoer staat er nog.'); }
});

/* ---------- 5. Voortgang ---------- */
// Geschatte max (1RM) met de formule van Epley: gewicht × (1 + reps / 30).
const e1rm = (kg, reps) => kg * (1 + reps / 30);
function exerciseOptions() {
  const opts = new Map();
  for (const d of plan.days) for (const x of d.x) if (!x.c) opts.set(x.id, `${x.n} (${d.name})`);
  for (const s of sessions) for (const k of Object.keys(s.entries || {})) {
    if (!opts.has(k) && !exById(k.split(':')[0])?.c) opts.set(k, `${nameOfKey(k, s)}${k.includes(':') ? ' (vervanger)' : ''}`);
  }
  return [...opts].filter(([k]) => sessions.some(s => s.entries?.[k]));
}
function seriesFor(key) {
  const pts = [];
  for (const s of [...sessions].reverse()) {
    const sets = (s.entries?.[key] || []).filter(v => v[1] != null);
    if (!sets.length) continue;
    const bw = sets.every(v => !v[0]);           // alleen lichaamsgewicht
    let y;
    if (bw) y = Math.max(...sets.map(v => v[1]));
    else if (metric === 'e1rm') y = Math.max(...sets.map(v => e1rm(v[0] || 0, v[1])));
    else if (metric === 'top') y = Math.max(...sets.map(v => v[0] || 0));
    else y = sets.reduce((t, v) => t + (v[0] || 0) * v[1], 0);
    pts.push({ x: s.date, y: Math.round(y * 10) / 10, bw });
  }
  return pts;
}
function renderProgress() {
  const opts = exerciseOptions(), pick = $('#exPick'), cur = pick.value;
  pick.innerHTML = opts.length ? opts.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('') : '<option>Nog geen trainingen</option>';
  if (opts.some(([k]) => k === cur)) pick.value = cur;
  for (const b of document.querySelectorAll('#metric button')) b.setAttribute('aria-pressed', b.dataset.m === metric);
  const pts = opts.length ? seriesFor(pick.value) : [];
  const unit = pts[0]?.bw ? 'reps' : 'kg';
  lineChart($('#exChart'), pts, { unit });
  $('#exHint').textContent = pts.length > 1
    ? `${pts.at(-1).y >= pts[0].y ? '+' : ''}${fmtNum(pts.at(-1).y - pts[0].y)} ${unit} sinds ${fmtDate(pts[0].x)}${pts[0].bw ? ' (lichaamsgewicht: herhalingen)' : ''}. ${metric === 'e1rm' ? 'Geschatte max = wat je ongeveer 1 keer zou kunnen tillen.' : ''}`
    : 'Na twee trainingen met deze oefening zie je hier je vooruitgang.';
  const weeks = lastWeeks(8);
  barChart($('#weekChart'), weeks.map(w => ({ label: parseDate(w).toLocaleDateString('nl-BE', { day: 'numeric', month: 'numeric' }), y: sessions.filter(s => weekStart(s.date) === w).length })), { line: plan.days.length });
  renderHistory();
}
$('#exPick').addEventListener('change', renderProgress);
$('#metric').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { metric = b.dataset.m; renderProgress(); } });

function renderHistory() {
  $('#histList').innerHTML = sessions.length ? sessions.map(s => {
    let vol = 0, sets = 0;
    const li = Object.entries(s.entries || {}).map(([k, e]) => {
      const x = exById(k.split(':')[0]); sets += e.length;
      if (!x?.c) e.forEach(v => vol += (Number(v[0]) || 0) * (Number(v[1]) || 0));
      return `<li>${esc(nameOfKey(k, s))}<br><span>${esc(e.map(v => x?.c ? `${v[1]} min` : `${v[0] ?? '–'}×${v[1] ?? '–'}`).join(' · '))}</span></li>`;
    }).join('');
    return `<div class="item"><h3>${esc(s.day)} · ${esc(fmtDate(s.date))}</h3>
      <div class="k">${sets} sets · ${Math.round(vol).toLocaleString('nl-BE')} kg volume</div>
      ${s.note ? `<p class="hint">${esc(s.note)}</p>` : ''}<ul>${li}</ul>
      <button class="ghost del danger" data-del="sessions" data-id="${esc(s.id)}">Verwijderen</button></div>`;
  }).join('') : '<p class="empty">Nog geen trainingen opgeslagen.</p>';
}

// Eén verwijderknop-handler voor alle lijsten.
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (!(await ask('Dit item verwijderen? Dat kan je niet ongedaan maken.', 'Verwijderen'))) return;
  const store = b.dataset.del, id = b.dataset.id;
  await db.remove(store, id);
  if (store === 'sessions') sessions = sessions.filter(s => s.id !== id);
  if (store === 'body') body = body.filter(s => s.id !== id);
  if (store === 'activity') activity = activity.filter(s => s.id !== id);
  render(); setStatus();
});

/* ---------- 6. Lichaam ---------- */
function renderBody() {
  if (!$('#bDate').value) $('#bDate').value = today();
  $('#bGoal').value = goal ?? '';
  const w = body.filter(b => b.weight != null).map(b => ({ x: b.date, y: b.weight }));
  lineChart($('#wChart'), w, { unit: 'kg', goal });
  const st = [];
  if (w.length) st.push(['Nu', `${fmtNum(w.at(-1).y)} kg`]);
  if (w.length > 1) st.push(['Sinds start', `${w.at(-1).y - w[0].y > 0 ? '+' : ''}${fmtNum(w.at(-1).y - w[0].y)} kg`]);
  if (w.length && goal != null) st.push(['Nog te gaan', `${fmtNum(Math.max(0, w.at(-1).y - goal))} kg`]);
  $('#wStats').innerHTML = st.map(([l, v]) => `<div>${l}<b>${esc(v)}</b></div>`).join('');
  lineChart($('#waistChart'), body.filter(b => b.waist != null).map(b => ({ x: b.date, y: b.waist })), { unit: 'cm' });
  $('#bodyList').innerHTML = [...body].reverse().map(b => `<div class="item itemrow"><div><h3>${esc(fmtDate(b.date))}</h3>
    <div class="k">${[b.weight != null && `${fmtNum(b.weight)} kg`, b.waist != null && `taille ${fmtNum(b.waist)} cm`, b.chest != null && `borst ${fmtNum(b.chest)} cm`, b.arm != null && `arm ${fmtNum(b.arm)} cm`].filter(Boolean).map(esc).join(' · ')}</div></div>
    <button class="ghost del danger" data-del="body" data-id="${esc(b.id)}">×</button></div>`).join('') || '<p class="empty">Nog geen metingen.</p>';
}
$('#bodyForm').addEventListener('submit', async e => {
  e.preventDefault();
  const date = $('#bDate').value;
  const g = num($('#bGoal').value);
  if (g !== goal) { goal = g; await db.setKV('goal', goal); }
  const fields = { weight: num($('#bWeight').value), waist: num($('#bWaist').value), chest: num($('#bChest').value), arm: num($('#bArm').value) };
  if (Object.values(fields).every(v => v == null)) { renderBody(); flash(g != null ? 'Doelgewicht bewaard.' : 'Vul minstens één meting in.'); return; }
  // Bestaat er al een meting op die datum? Dan vullen we die aan.
  const old = body.find(b => b.date === date) || { id: 'b-' + date, date };
  const rec = { ...old }; for (const [k, v] of Object.entries(fields)) if (v != null) rec[k] = v;
  await db.put('body', rec);
  body = body.filter(b => b.id !== rec.id).concat(rec).sort((a, b) => a.date.localeCompare(b.date));
  for (const id of ['#bWeight', '#bWaist', '#bChest', '#bArm']) $(id).value = '';
  renderBody(); flash('Meting opgeslagen.');
});

/* ---------- 7. Cardio ---------- */
function cardioMinutesInWeek(w) {
  let m = activity.filter(a => a.kind === 'cardio' && weekStart(a.date) === w).reduce((t, a) => t + (a.min || 0), 0);
  for (const s of sessions) if (weekStart(s.date) === w) for (const [k, e] of Object.entries(s.entries || {})) {
    if (exById(k.split(':')[0])?.c) m += e.reduce((t, v) => t + (Number(v[1]) || 0), 0);
  }
  return m;
}
function renderCardio() {
  for (const id of ['#sDate', '#cDate']) if (!$(id).value) $(id).value = today();
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(isoDate(d)); }
  barChart($('#stepChart'), days.map(d => ({ label: String(parseDate(d).getDate()), y: activity.find(a => a.id === 'steps-' + d)?.steps || 0 })), { line: 8000 });
  barChart($('#cardioChart'), lastWeeks(8).map(w => ({ label: parseDate(w).toLocaleDateString('nl-BE', { day: 'numeric', month: 'numeric' }), y: cardioMinutesInWeek(w) })), { line: 60 });
  $('#actList').innerHTML = [...activity].reverse().slice(0, 40).map(a => `<div class="item itemrow"><div><h3>${esc(fmtDate(a.date))}</h3>
    <div class="k">${a.kind === 'steps' ? `${Number(a.steps).toLocaleString('nl-BE')} stappen` : `${esc(a.type)} · ${a.min} min${a.km ? ` · ${fmtNum(a.km)} km` : ''}`}</div></div>
    <button class="ghost del danger" data-del="activity" data-id="${esc(a.id)}">×</button></div>`).join('') || '<p class="empty">Nog niets ingevuld.</p>';
}
$('#stepForm').addEventListener('submit', async e => {
  e.preventDefault();
  const date = $('#sDate').value, steps = Math.round(num($('#sSteps').value) || 0);
  if (!steps) return;
  const rec = { id: 'steps-' + date, date, kind: 'steps', steps };
  await db.put('activity', rec);
  activity = activity.filter(a => a.id !== rec.id).concat(rec).sort((a, b) => a.date.localeCompare(b.date));
  $('#sSteps').value = ''; renderCardio(); flash('Stappen opgeslagen.');
});
$('#cardioForm').addEventListener('submit', async e => {
  e.preventDefault();
  const min = num($('#cMin').value); if (!min) return;
  const rec = { id: newId('c'), date: $('#cDate').value, kind: 'cardio', type: $('#cType').value, min, km: num($('#cKm').value) };
  await db.put('activity', rec);
  activity = activity.concat(rec).sort((a, b) => a.date.localeCompare(b.date));
  $('#cMin').value = ''; $('#cKm').value = ''; renderCardio(); flash('Cardio opgeslagen.');
});

/* ---------- 8. Schema ---------- */
function renderPlan() {
  dayChips('#planTabs', planDay);
  const d = dayById(planDay);
  $('#dayEdit').innerHTML = `<div class="grid2" style="margin:0"><label>Naam van de dag<input class="field" data-day="name" value="${esc(d.name)}"></label><label>Focus<input class="field" data-day="focus" value="${esc(d.focus || '')}"></label></div>`;
  $('#planList').innerHTML = d.x.map((x, i) => `<div class="pe" data-i="${i}">
    <label>Oefening<input class="field" data-f="n" value="${esc(x.n)}"></label>
    <label style="margin-top:8px">Toevoeging<input class="field" data-f="a" value="${esc(x.a || '')}" placeholder="bv. of machine"></label>
    <div class="grid3"><label>Sets<input class="field" data-f="s" inputmode="numeric" value="${x.s}"></label><label>Reps<input class="field" data-f="r" value="${esc(x.r)}"></label><label>Rust (sec)<input class="field" data-f="rest" inputmode="numeric" value="${x.rest}"></label></div>
    <label style="margin-top:8px">Tip<input class="field" data-f="t" value="${esc(x.t || '')}"></label>
    <label style="margin-top:8px">Vervangers (scheiden met komma)<input class="field" data-f="alts" value="${esc((x.alts || []).join(', '))}"></label>
    <label class="check"><input type="checkbox" data-f="c" ${x.c ? 'checked' : ''}> Cardio (minuten i.p.v. kg en reps)</label>
    <div class="tools"><button class="ghost" data-mv="-1" ${i === 0 ? 'disabled' : ''}>↑ Omhoog</button><button class="ghost" data-mv="1" ${i === d.x.length - 1 ? 'disabled' : ''}>↓ Omlaag</button><button class="ghost danger" data-rm>Verwijderen</button></div>
  </div>`).join('');
  renderAccount();
  db.getKV('lastBackup').then(t => {
    $('#backupInfo').textContent = (t ? `Laatste backup: ${new Date(t).toLocaleDateString('nl-BE')}. ` : 'Nog geen backup gemaakt. ') + 'Je gegevens staan alleen op dit toestel: maak geregeld een backup.';
  });
}
$('#planTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { planDay = b.dataset.d; renderPlan(); } });
$('#dayEdit').addEventListener('input', e => { const f = e.target.dataset.day; if (!f) return; dayById(planDay)[f] = e.target.value; savePlan(); });
$('#planList').addEventListener('input', e => {
  const card = e.target.closest('.pe'), f = e.target.dataset.f; if (!card || !f) return;
  const x = dayById(planDay).x[+card.dataset.i], v = e.target.value;
  if (f === 's') x.s = Math.max(1, Math.min(10, Math.round(num(v) || 1)));
  else if (f === 'rest') x.rest = Math.max(0, Math.round(num(v) || 0));
  else if (f === 'c') x.c = e.target.checked;
  else if (f === 'alts') x.alts = v.split(',').map(s => s.trim()).filter(Boolean);
  else x[f] = v;
  savePlan();
});
$('#planList').addEventListener('click', async e => {
  const card = e.target.closest('.pe'); if (!card) return;
  const list = dayById(planDay).x, i = +card.dataset.i;
  const mv = e.target.closest('[data-mv]');
  if (mv) { const j = i + +mv.dataset.mv; [list[i], list[j]] = [list[j], list[i]]; savePlan(); renderPlan(); return; }
  if (e.target.closest('[data-rm]') && await ask(`"${list[i].n}" uit het schema halen? Je geschiedenis blijft bewaard.`, 'Verwijderen')) { list.splice(i, 1); savePlan(); renderPlan(); }
});
function addToPlan(x) {
  dayById(planDay).x.push(x);
  savePlan(); renderPlan(); document.querySelector('#planList .pe:last-child')?.scrollIntoView({ block: 'center' });
}
$('#addEx').addEventListener('click', () => lib.open({
  mode: 'add', title: `Oefening toevoegen aan ${dayById(planDay).name}`,
  onPick: e => addToPlan({ id: newId('x'), ref: e.id, n: e.name, ...lib.defaultsFor(e), t: '', alts: lib.suggestAlternatives(e) }),
  onBlank: () => addToPlan({ id: newId('x'), n: 'Nieuwe oefening', s: 3, r: '8-12', rest: 90, t: '', alts: [] }),
}));
$('#libBtn').addEventListener('click', () => lib.open({ mode: 'browse', title: 'Oefeningenbibliotheek' }));

// Kant-en-klare schema's
function renderTemplates() {
  const list = lib.allTemplates();
  $('#tplList').innerHTML = list.length ? list.map(t => `<div class="tpl">
      <h3>${esc(t.name)}</h3><div class="k">${esc(t.level)} · ${t.days_per_week} dagen per week</div>
      <p class="hint" style="color:var(--ink)">${esc(t.description)}</p>
      <details><summary>Bekijk de oefeningen</summary>${t.days.map(d => `<b>${esc(d.name)}</b> <span class="hint">${esc(d.focus || '')}</span>
        <ul>${d.x.map(x => `<li>${esc(lib.exercise(x.ref)?.name || x.ref)} · ${x.c ? esc(x.r) : `${x.s}×${esc(x.r)}`}</li>`).join('')}</ul>`).join('')}</details>
      <p class="hint">${esc(t.source || '')}</p>
      <button class="primary" data-tpl="${esc(t.id)}">Dit schema gebruiken</button></div>`).join('')
    : '<p class="empty">Schema\'s laden… (internet nodig de eerste keer)</p>';
}
$('#tplBtn').addEventListener('click', async () => {
  const open = $('#tplList').hidden;
  $('#tplList').hidden = !open; $('#tplBtn').setAttribute('aria-expanded', open);
  if (open) { renderTemplates(); if (!lib.allTemplates().length) { try { await lib.load(); } catch {} renderTemplates(); } }
});
$('#tplList').addEventListener('click', async e => {
  const b = e.target.closest('[data-tpl]'); if (!b) return;
  const t = lib.allTemplates().find(z => z.id === b.dataset.tpl);
  if (!(await ask(`"${t.name}" gebruiken? Je huidige schema wordt vervangen. Je trainingen blijven bewaard, maar nieuwe oefeningen beginnen zonder "vorige keer". Tip: maak eerst een backup.`, 'Gebruiken'))) return;
  plan = lib.templateToPlan(t, newId); planDay = plan.days[0].id; state.day = plan.days[0].id; state.swap = {};
  await db.setKV('plan', plan); saveState();
  $('#tplList').hidden = true; $('#tplBtn').setAttribute('aria-expanded', false);
  renderPlan(); window.scrollTo({ top: 0 }); flash(`Schema "${t.name}" ingeladen.`);
});
$('#addDay').addEventListener('click', () => {
  const d = { id: newId('d'), name: 'Nieuwe dag', focus: '', x: [] };
  plan.days.push(d); planDay = d.id; savePlan(); renderPlan();
});
$('#delDay').addEventListener('click', async () => {
  if (plan.days.length < 2) { flash('Je schema heeft minstens één dag nodig.'); return; }
  const d = dayById(planDay);
  if (!(await ask(`"${d.name}" verwijderen uit je schema? Je geschiedenis blijft bewaard.`, 'Verwijderen'))) return;
  plan.days = plan.days.filter(z => z.id !== d.id); planDay = plan.days[0].id;
  if (state.day === d.id) state.day = plan.days[0].id;
  savePlan(); saveState(); renderPlan();
});
$('#resetPlan').addEventListener('click', async () => {
  if (!(await ask('Je eigen aanpassingen aan het schema gaan verloren. Je trainingen blijven bewaard.', 'Terugzetten'))) return;
  plan = structuredClone(DEFAULT_PLAN); planDay = plan.days[0].id; state.day = nextDayId();
  await db.setKV('plan', plan); saveState(); renderPlan(); flash('Standaardschema teruggezet.');
});

// Backup: alles als JSON-bestand downloaden.
$('#exportBtn').addEventListener('click', async () => {
  const data = await db.exportAll();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `trainingslog-backup-${today()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  await db.setKV('lastBackup', Date.now()); renderPlan();
});
$('#importFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const n = (data.sessions?.length || 0) + (data.body?.length || 0) + (data.activity?.length || 0);
    const withPlan = !!data.plan && await ask('Wil je ook het schema uit deze backup overnemen? Kies Annuleren om je huidige schema te houden.', 'Schema overnemen');
    if (!(await ask(`${n} items uit "${file.name}" toevoegen? Bestaande items met dezelfde code worden overschreven.`, 'Toevoegen'))) return;
    const count = await db.importAll(data, { withPlan });
    await loadAll(); render(); setStatus(); flash(`${count} items teruggezet.`);
  } catch (err) { flash(err.message || 'Dit bestand kon niet gelezen worden.'); }
});

/* ---------- account en synchronisatie ---------- */
const LOGIN_KEY = 'trainingsapp-login-email';   // e-mail waarnaar we een link stuurden (overleeft herladen)
const pendingEmail = () => { try { return localStorage.getItem(LOGIN_KEY); } catch { return null; } };
const setPending = v => { try { v ? localStorage.setItem(LOGIN_KEY, v) : localStorage.removeItem(LOGIN_KEY); } catch {} };

function renderAccount() {
  const u = sync.currentUser(), pend = !u && pendingEmail();
  $('#loginForm').hidden = !!u || !!pend; $('#codeForm').hidden = !pend; $('#accIn').hidden = !u;
  // knop rechtsboven
  const chip = $('#accChip'); chip.hidden = false;
  chip.textContent = u ? 'Account' : 'Inloggen'; chip.classList.toggle('on', !!u);
  if (pend) $('#codeInfo').innerHTML = `We stuurden een mail naar <b>${esc(pend)}</b>. Tik op de link in die mail om in te loggen (kijk ook bij spam). Open de mail best op dit toestel.`;
  if (!u) return;
  setPending(null);
  $('#accWho').textContent = `Ingelogd als ${u.email}`;
  const st = sync.state;
  $('#accSync').textContent = st.status === 'fout' ? `Laatste poging mislukt: ${st.error}` :
    st.lastSync ? `Laatst gesynchroniseerd: ${new Date(st.lastSync).toLocaleString('nl-BE')}` : 'Bezig met synchroniseren…';
}
// Melding in de accountkaart zelf, zodat je ze ziet waar je tikt.
function accMsg(text, isError = false) {
  const m = $('#accMsg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('err', isError);
}
// Knop uitschakelen zolang een aanvraag loopt.
async function busy(btn, fn) { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } }
// "Opnieuw sturen" pas na 60 seconden (zo wil Supabase het).
let cooldown = 0, cdTimer = null;
function startCooldown() {
  cooldown = 60; clearInterval(cdTimer);
  const tick = () => { const b = $('#resendBtn'); b.disabled = cooldown > 0; b.textContent = cooldown > 0 ? `Opnieuw sturen (${cooldown})` : 'Opnieuw sturen'; if (cooldown-- <= 0) clearInterval(cdTimer); };
  tick(); cdTimer = setInterval(tick, 1000);
}
async function sendLink(email) {
  accMsg('Mail versturen…');
  try { await sync.sendLoginEmail(email); setPending(email); accMsg(''); startCooldown(); renderAccount(); }
  catch (err) { accMsg(err.message, true); }
}
// Twee manieren om in te loggen: met een link per mail (standaard) of met een wachtwoord.
let usePassword = false;
$('#pwToggle').addEventListener('click', () => {
  usePassword = !usePassword;
  $('#pwWrap').hidden = !usePassword; $('#accPass').required = usePassword;
  $('#sendBtn').textContent = usePassword ? 'Inloggen' : 'Stuur inloglink';
  $('#pwToggle').textContent = usePassword ? 'Liever een inloglink per mail' : 'Inloggen met wachtwoord';
  accMsg(''); if (usePassword) $('#accPass').focus();
});
$('#loginForm').addEventListener('submit', e => {
  e.preventDefault();
  const email = $('#accEmail').value.trim();
  if (!email) return;
  if (!usePassword) { busy($('#sendBtn'), () => sendLink(email)); return; }
  busy($('#sendBtn'), async () => {
    accMsg('Inloggen…');
    try { await sync.loginWithPassword(email, $('#accPass').value); $('#accPass').value = ''; accMsg(''); renderAccount(); flash('Ingelogd. Je gegevens worden gesynchroniseerd.'); }
    catch (err) { accMsg(err.message, true); }
  });
});
$('#pwForm').addEventListener('submit', e => {
  e.preventDefault();
  const pw = $('#newPass').value;
  if (pw.length < 6) { accMsg('Kies een wachtwoord van minstens 6 tekens.', true); return; }
  busy($('#pwSave'), async () => {
    try { await sync.setPassword(pw); $('#newPass').value = ''; accMsg('Wachtwoord bewaard. Op een ander toestel kies je "Inloggen met wachtwoord".'); }
    catch (err) { accMsg(err.message, true); }
  });
});
$('#codeForm').addEventListener('submit', e => e.preventDefault());
$('#resendBtn').addEventListener('click', () => busy($('#resendBtn'), () => sendLink(pendingEmail())));
$('#otherEmail').addEventListener('click', () => { setPending(null); accMsg(''); renderAccount(); $('#accEmail').focus(); });
$('#accChip').addEventListener('click', () => { show('plan'); setTimeout(() => $('#account').scrollIntoView({ block: 'start', behavior: 'smooth' }), 50); });
$('#syncBtn').addEventListener('click', () => sync.sync());
$('#logoutBtn').addEventListener('click', async () => {
  if (!(await ask('Uitloggen? Je gegevens blijven op dit toestel, maar worden niet meer gesynchroniseerd.', 'Uitloggen'))) return;
  await sync.logout(); renderAccount();
});

/* ---------- 9. rusttimer ---------- */
let tEnd = 0, tInt = null;
function startTimer(sec, name) {
  tEnd = Date.now() + sec * 1000; $('#tLbl').textContent = 'Rust na ' + name;
  $('#timer').classList.add('on'); $('#timer').classList.remove('end');
  clearInterval(tInt); tick(); tInt = setInterval(tick, 250);
}
function tick() {
  const left = Math.max(0, Math.ceil((tEnd - Date.now()) / 1000));
  $('#tLeft').textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
  if (!left) { clearInterval(tInt); $('#timer').classList.add('end'); $('#tLbl').textContent = 'Volgende set!'; try { navigator.vibrate?.([300, 120, 300]); } catch {} }
}
$('#tAdd').addEventListener('click', () => { tEnd = Math.max(tEnd, Date.now()) + 30000; $('#timer').classList.remove('end'); clearInterval(tInt); tInt = setInterval(tick, 250); tick(); });
$('#tStop').addEventListener('click', () => { clearInterval(tInt); $('#timer').classList.remove('on'); });

/* ---------- 10. opstarten ---------- */
// Grafieken opnieuw tekenen als het scherm draait of van grootte verandert.
addEventListener('resize', () => { clearTimeout(render.t); render.t = setTimeout(() => { if (view !== 'train' && view !== 'plan') render(); }, 200); });

(async () => {
  if (db.IS_STAGING) {               // testversie: oranje balk, zodat je ze niet verwart
    document.body.classList.add('staging');
    document.querySelector('meta[name=theme-color]').content = '#ff6a1f';
  }
  await loadAll();
  lib.init();
  show('train'); setStatus(); renderAccount();
  // Bibliotheek op de achtergrond laden (uit de cache, of van de server als die ouder is dan een week).
  lib.load().then(() => { if (view === 'train') renderTrain(); }).catch(() => {});
  db.askPersistent();
  // Synchronisatie starten: bij nieuwe gegevens van de server alles opnieuw laden en tekenen.
  sync.start({
    onStatus: () => { setStatus(); renderAccount(); },
    onData: async () => {
      await loadAll(); setStatus();
      const typing = document.activeElement?.matches?.('input, select') ;
      if (view !== 'plan' && !typing) render();
    },
  });
  // De service worker zorgt dat de app offline werkt en installeerbaar is.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
