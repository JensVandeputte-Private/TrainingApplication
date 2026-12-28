// app.js — de logica van de app.
// Opbouw van dit bestand:
//   1. hulpfuncties
//   2. gegevens laden en bewaren
//   3. navigatie tussen de 4 schermen
//   4. scherm Vandaag      (volgende training, week, snelle cijfers)
//   5. scherm Training     (één oefening tegelijk, sets afvinken, afronden)
//   6. scherm Voortgang    (kracht, lichaam, cardio)
//   7. scherm Schema       (oefeningen, sjablonen, account, backup)
//   8. onderpaneel         (snel toevoegen, oefening bewerken)
//   9. rusttimer
//  10. opstarten
//
// Het belangrijkste idee: de "state" (toestand) staat in gewone JavaScript-variabelen.
// Bij elke wijziging bewaren we die in de database en tekenen we het scherm opnieuw (render).

import * as db from './db.js';
import { DEFAULT_PLAN, DEFAULT_REFS } from './plan.js';
import { lineChart, barChart } from './charts.js';
import * as sync from './sync.js';
import * as lib from './library.js';
import { isoDate, parseDate, weekStart, slug, e1rm, topReps, isReady, progression, increment, movingAverage, weeklyRate, weeksToGoal, compareText, buildSteps } from './logic.js';

/* ======================= 1. hulpfuncties ======================= */
const $ = sel => document.querySelector(sel);
// esc() maakt tekst veilig om in HTML te zetten (zodat bv. een "<" in een notitie geen code wordt).
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => isoDate(new Date());
const fmtDate = s => parseDate(s).toLocaleDateString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtNum = n => (Math.round(n * 10) / 10).toLocaleString('nl-BE');
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const restLabel = s => s >= 120 ? `${(s / 60).toLocaleString('nl-BE')} min` : `${s} s`;
const lastWeeks = n => { const out = []; const w = parseDate(weekStart(today())); for (let i = 0; i < n; i++) { out.unshift(isoDate(w)); w.setDate(w.getDate() - 7); } return out; };
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };

// Eigen ja/nee-venster.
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
  $('#status').textContent = st.status === 'ok' ? `Gesynchroniseerd om ${time(st.lastSync)}` : st.status === 'bezig' ? 'Synchroniseren…'
    : st.status === 'fout' ? 'Synchronisatie mislukt, nieuwe poging volgt' : 'Alleen op dit toestel bewaard';
}

/* ======================= 2. gegevens ======================= */
let plan, sessions = [], body = [], activity = [], goal = null;
// state = wat je nu aan het doen bent. Wordt lokaal bewaard (niet gesynchroniseerd).
//   day: gekozen dag · draft: ingevulde sets · done: afgevinkte sets · extra: extra sets
//   pos: welke oefening open staat · started: starttijd · note: algemene notitie · exNote: notitie per oefening · swap: vervangers
let state = { day: null, draft: {}, done: {}, extra: {}, pos: {}, started: {}, note: {}, exNote: {}, swap: {} };
let view = 'start', planDay = null, openSwap = null, listOpen = false, metric = 'e1rm', progTab = 'kracht';

async function loadAll() {
  plan = (await db.getKV('plan')) || structuredClone(DEFAULT_PLAN);
  const saved = (await db.getKV('state')) || {};
  for (const k of Object.keys(state)) if (saved[k] != null) state[k] = saved[k];
  goal = (await db.getKV('goal')) ?? null;
  sessions = (await db.all('sessions')).sort((a, b) => b.savedAt - a.savedAt);
  body = (await db.all('body')).sort((a, b) => a.date.localeCompare(b.date));
  activity = (await db.all('activity')).sort((a, b) => a.date.localeCompare(b.date));
  for (const d of plan.days) for (const x of d.x) if (!x.ref && DEFAULT_REFS[x.id]) x.ref = DEFAULT_REFS[x.id];
  // Oudere schema's: twee opeenvolgende oefeningen met "Superset:" in de naam worden een echte superset.
  for (const d of plan.days) d.x.forEach((x, i) => { const nx = d.x[i + 1];
    if (!x.g && nx && !nx.g && /^superset/i.test(x.n) && /^superset/i.test(nx.n)) { x.g = nx.g = 'g-' + x.id; x.n = x.n.replace(/^superset:\s*/i, ''); nx.n = nx.n.replace(/^superset:\s*/i, ''); } });
  if (!dayById(state.day)) state.day = nextDayId();
  if (!dayById(planDay)) planDay = plan.days[0].id;
}
function saveState() { clearTimeout(saveState.t); saveState.t = setTimeout(() => db.setKV('state', state), 250); }
function savePlan() { clearTimeout(savePlan.t); savePlan.t = setTimeout(() => db.setKV('plan', plan), 400); }

const dayById = id => plan.days.find(d => d.id === id);
const exById = id => { for (const d of plan.days) { const x = d.x.find(x => x.id === id); if (x) return x; } return null; };
function nextDayId() {
  const last = sessions[0];
  if (!last) return plan.days[0].id;
  const i = plan.days.findIndex(d => d.id === last.dayId || d.name === last.day);
  return plan.days[(i + 1) % plan.days.length].id;
}
// Een vervanger krijgt een eigen sleutel ("la3:leg-press") en dus een eigen geschiedenis.
const swapOf = x => state.swap[state.day]?.[x.id] || null;
const keyOf = x => { const s = swapOf(x); return s ? `${x.id}:${slug(s)}` : x.id; };
const shownName = x => swapOf(x) || x.n;
function lastFor(key) {
  for (const s of sessions) { const e = s.entries?.[key]; if (e && e.some(v => v[0] != null || v[1] != null)) return { s, e }; }
  return null;
}
function bestFor(key) { let b = 0; for (const s of sessions) for (const v of s.entries?.[key] || []) b = Math.max(b, e1rm(v[0], v[1])); return b; }
function nameOfKey(key, s) {
  const [id] = key.split(':'); const x = exById(id);
  if (key === id) return x ? x.n : (lib.exercise(id)?.name || id);
  return s?.names?.[key] || sessions.find(z => z.names?.[key])?.names[key] || key.split(':')[1];
}
function refOf(x) {
  const sw = swapOf(x);
  if (!sw) return x.ref && lib.exercise(x.ref) ? x.ref : null;
  return lib.findByName(sw)?.id || null;
}
const draftOf = () => state.draft[state.day] ??= {};
const doneOf = () => state.done[state.day] ??= {};
const setCount = x => x.s + (state.extra[state.day]?.[keyOf(x)] || 0);
const isFull = x => { const d = doneOf()[keyOf(x)] || []; return d.filter(Boolean).length >= setCount(x); };
const inProgress = id => Object.values(state.done[id] || {}).some(a => a.some(Boolean)) || Object.values(state.draft[id] || {}).some(a => a.some(v => v && (v[0] != null || v[1] != null)));

/* ======================= 3. navigatie ======================= */
const TITLES = { start: 'Vandaag', train: 'Training', progress: 'Voortgang', plan: 'Schema' };
function show(v) {
  view = v;
  for (const k of Object.keys(TITLES)) $('#v-' + k).hidden = k !== v;
  for (const b of document.querySelectorAll('#tabbar button')) b.setAttribute('aria-pressed', b.dataset.v === v);
  $('#title').textContent = v === 'train' ? dayById(state.day).name : TITLES[v];
  $('#fab').hidden = !['start', 'progress'].includes(v);
  render();
  window.scrollTo({ top: 0 });
}
function render() {
  if (view === 'start') renderStart();
  if (view === 'train') renderTrain();
  if (view === 'progress') renderProgress();
  if (view === 'plan') renderPlan();
}
$('#tabbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.v); });

/* ======================= 4. Vandaag ======================= */
function renderStart() {
  const d = dayById(state.day), busy = inProgress(d.id);
  const last = sessions.find(s => s.dayId === d.id || s.day === d.name);
  const mins = Math.round(d.x.reduce((t, x) => t + (x.c ? (topReps(x.r) || 10) : x.s * (1 + (x.rest || 60) / 60)), 0) / 5) * 5;
  $('#startNext').innerHTML = `<div class="next">
      <div class="lab">${busy ? 'Bezig' : 'Volgende training'}</div>
      <h2>${esc(d.name)}</h2>
      <div class="meta">${esc(d.focus || '')}${d.focus ? ' · ' : ''}${d.x.length} oefeningen · ±${mins} min${last ? ` · vorige keer ${esc(fmtDate(last.date))}` : ''}</div>
      <ul>${d.x.slice(0, 5).map(x => `<li>${esc(shownName(x))} <span>${x.c ? esc(x.r) : `${x.s}×${esc(x.r)}`}</span></li>`).join('')}${d.x.length > 5 ? `<li><span>+ ${d.x.length - 5} meer</span></li>` : ''}</ul>
      <button class="go" id="goTrain">${busy ? 'Verder trainen' : 'Start training'}</button>
    </div>
    <div class="chips" id="startDays">${plan.days.map(z => `<button data-d="${esc(z.id)}" aria-pressed="${z.id === d.id}">${esc(z.name)}<small>${esc(z.focus || '')}</small></button>`).join('')}</div>`;

  // week: maandag tot zondag
  const ws = parseDate(weekStart(today())), names = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
  const done = new Set(sessions.map(s => s.date));
  let count = 0;
  $('#weekStrip').innerHTML = names.map((n, i) => {
    const dt = new Date(ws); dt.setDate(ws.getDate() + i); const iso = isoDate(dt), did = done.has(iso); if (did) count++;
    return `<div>${n}<i class="${did ? 'done' : ''} ${iso === today() ? 'today' : ''}">${did ? '✓' : dt.getDate()}</i></div>`;
  }).join('');
  $('#weekCount').textContent = `${count} van ${plan.days.length} trainingen`;

  // tegels: gewicht, stappen vandaag, cardio deze week
  const wi = weightInfo();
  const steps = activity.find(a => a.id === 'steps-' + today())?.steps;
  const cardio = cardioMinutesInWeek(weekStart(today()));
  $('#tiles').innerHTML = `
    <button class="tile" data-quick="weight"><small>Gewicht (gem.)</small><b>${wi.cur != null ? fmtNum(wi.cur) : '–'}</b>${wi.rate != null ? `<em class="${wi.rate < 0 ? 'good' : ''}">${wi.rate > 0 ? '+' : ''}${fmtNum(wi.rate)} kg/week</em>` : `<span class="add">+ ${wi.cur != null ? 'meting' : 'invullen'}</span>`}</button>
    <button class="tile" data-quick="steps"><small>Stappen vandaag</small><b>${steps ? (steps / 1000).toLocaleString('nl-BE', { maximumFractionDigits: 1 }) + 'k' : '–'}</b>${steps ? `<em class="${steps >= 8000 ? 'good' : ''}">doel 8k</em>` : `<span class="add">+ invullen</span>`}</button>
    <button class="tile" data-quick="cardio"><small>Cardio week</small><b>${cardio}<span style="font-size:16px"> min</span></b><em class="${cardio >= 60 ? 'good' : ''}">doel 60 min</em></button>`;

  // klaar om zwaarder te gaan
  const ready = [];
  for (const day of plan.days) for (const x of day.x) {
    if (x.c) continue; const p = lastFor(x.id);
    if (p && isReady(x, p.e)) ready.push({ x, kg: Math.max(...p.e.map(v => v[0] || 0)) });
  }
  $('#readyUp').innerHTML = ready.length ? `<div class="card ready"><h2>Klaar om zwaarder te gaan</h2><ul>${ready.slice(0, 5).map(r => `<li>${esc(r.x.n)}<span>${r.kg ? `${fmtNum(r.kg)} → ${fmtNum(r.kg + increment(r.kg))} kg` : 'meer reps'}</span></li>`).join('')}</ul></div>` : '';

  $('#recent').innerHTML = sessions.length ? `<h2 class="sec">Recent</h2>` + sessions.slice(0, 3).map(s => {
    const sets = Object.values(s.entries || {}).reduce((t, e) => t + e.length, 0);
    return `<div class="item itemrow"><div><b>${esc(s.day)}</b><div class="k">${esc(fmtDate(s.date))} · ${sets} sets${s.minutes ? ` · ${s.minutes} min` : ''}</div></div></div>`;
  }).join('') : '';
}
$('#v-start').addEventListener('click', e => {
  if (e.target.closest('#goTrain')) { show('train'); return; }
  const d = e.target.closest('#startDays [data-d]'); if (d) { state.day = d.dataset.d; saveState(); renderStart(); return; }
});

/* ======================= 5. Training ======================= */
// De laatste notitie die je bij deze oefening schreef (ook als je die keer niets invulde).
function lastNote(key) { for (const s of sessions) if (s.notes?.[key]) return { s, text: s.notes[key] }; return null; }
function prevLine(x, key) {
  const n = lastNote(key);
  const noteHtml = n ? `<p class="prevnote"><b>Notitie:</b> ${esc(n.text)} <span>(${esc(fmtDate(n.s.date))})</span></p>` : '';
  const p = lastFor(key); if (!p) return noteHtml;
  const sets = p.e.filter(v => v[0] != null || v[1] != null).map(v => x.c ? `${v[1] ?? '?'} min` : `${v[0] ?? '–'}×${v[1] ?? '–'}`).join(' · ');
  const up = isReady(x, p.e) && progression(x, p.e, 0);
  return `<p class="prev">Vorige keer (${esc(fmtDate(p.s.date))}): <b>${esc(sets)}</b></p>` + noteHtml
    + (up ? `<span class="up">Zwaarder: vandaag ${fmtNum(up[0])} kg × ${up[1]} (+${fmtNum(increment(p.e[0][0] || 0))} kg)</span>` : '');
}
// Wat staat er (grijs) in een leeg vakje? De vorige set van vandaag, anders dezelfde set van vorige keer.
function suggestion(x, key, i, k) {
  const cur = draftOf()[key] || [];
  for (let j = i - 1; j >= 0; j--) if (cur[j]?.[k] != null) return cur[j][k];
  // Geen eerdere set vandaag: neem vorige keer, of zwaarder als je toen alle sets op max haalde.
  const sug = progression(x, lastFor(key)?.e, i);
  return sug ? sug[k] : null;
}
// Een "stap" is één oefening, of een superset (2+ oefeningen die je afwisselt).
const stepsOf = d => buildSteps(d.x);
const curStep = () => { const d = dayById(state.day), steps = stepsOf(d); return { d, steps, pos: Math.min(state.pos[d.id] || 0, steps.length - 1) }; };
const stepName = (d, st) => st.map(i => shownName(d.x[i])).join(' + ');
const statOf = x => { const n = setCount(x), k = (doneOf()[keyOf(x)] || []).filter(Boolean).length; return { n, k, full: k >= n, part: k > 0 && k < n }; };
const stepStat = (d, st) => { const ss = st.map(i => statOf(d.x[i])); const n = ss.reduce((t, s) => t + s.n, 0), k = ss.reduce((t, s) => t + s.k, 0); return { n, k, full: ss.every(s => s.full), part: k > 0 && !ss.every(s => s.full) }; };

// De kaart van één oefening (in een superset staan er meerdere onder elkaar).
function exCard(x, label) {
  const key = keyOf(x), sw = swapOf(x), vals = draftOf()[key] || [], dn = doneOf()[key] || [];
  const n = setCount(x), firstOpen = Array.from({ length: n }, (_, i) => i).find(i => !dn[i]);
  const step = (i, k, unit) => {
    const v = vals[i]?.[k], sug = suggestion(x, key, i, k);
    return `<div class="step"><button data-st="-1" data-i="${i}" data-k="${k}" aria-label="min">−</button>
      <input inputmode="decimal" data-i="${i}" data-k="${k}" value="${esc(v ?? '')}" placeholder="${esc(sug ?? unit)}" aria-label="Set ${i + 1} ${unit}">
      <button data-st="1" data-i="${i}" data-k="${k}" aria-label="plus">+</button></div>`;
  };
  const rows = Array.from({ length: n }, (_, i) => `<div class="set ${dn[i] ? 'done' : ''} ${i === firstOpen ? 'cur' : ''}">
      <span class="sn">${i + 1}</span>${x.c ? step(i, 1, 'min') : step(i, 0, 'kg') + step(i, 1, 'reps')}
      <button class="chk" data-chk="${i}" aria-label="Set ${i + 1} klaar">✓</button></div>`).join('');
  const ref = refOf(x), swapOpen = openSwap === x.id;
  return `<div class="focus ${x.c ? 'cardio' : ''}" data-ex="${esc(x.id)}">
      ${label ? `<div class="sslabel">${label}</div>` : ''}
      <h2>${esc(shownName(x))}</h2>
      ${sw ? `<div class="alt swapped">in plaats van ${esc(x.n)}</div>` : x.a ? `<div class="alt">${esc(x.a)}</div>` : ''}
      <div class="target"><span>${x.c ? esc(x.r) : `${x.s} × ${esc(x.r)}`}</span>${x.rest ? `<span>rust ${restLabel(x.rest)}</span>` : ''}</div>
      ${prevLine(x, key)}
      <div class="tools">${ref ? `<button class="ghost" data-info="${esc(ref)}">Uitleg</button>` : ''}<button class="ghost" data-swapbtn aria-expanded="${swapOpen}">Wisselen</button></div>
      ${swapOpen ? `<div class="swp">${(x.alts || []).map(a => `<button class="chip${a === sw ? ' on' : ''}" data-pick="${esc(a)}">${esc(a)}</button>`).join('')}
        <button class="chip" data-libswap>Zoek in bibliotheek…</button>
        ${sw ? `<button class="chip" data-pick="">Terug naar ${esc(x.n)}</button>` : ''}</div>` : ''}
      ${x.c ? '<div class="sethead" style="grid-template-columns:26px 1fr 48px"><span></span><span>minuten</span><span></span></div>' : '<div class="sethead"><span></span><span>kg</span><span>reps</span><span></span></div>'}
      ${rows}
      <button class="addset" data-addset>+ Set toevoegen</button>
      <label class="exnote">Notitie bij deze oefening
        <input data-exnote class="field" maxlength="300" placeholder="bv. stoel op stand 4, linkerschouder voelde stijf" value="${esc(state.exNote[state.day]?.[key] || '')}"></label>
      ${x.t ? `<details class="tip"><summary>Tip</summary>${esc(x.t)}</details>` : ''}
    </div>`;
}

function renderTrain() {
  const { d, steps, pos } = curStep();
  $('#title').textContent = d.name;
  if (!d.x.length) { $('#exNav').innerHTML = ''; $('#exFocus').innerHTML = '<p class="empty">Deze dag heeft nog geen oefeningen. Voeg ze toe bij Schema.</p>'; return; }
  const done = steps.filter(st => stepStat(d, st).full).length;
  $('#exNav').innerHTML = `
    <div class="segbar" role="group" aria-label="Voortgang: ${done} van ${steps.length} klaar">${steps.map((st, i) => { const s = stepStat(d, st);
      return `<button data-go="${i}" class="${s.full ? 'full' : s.part ? 'part' : ''} ${i === pos ? 'cur' : ''}" aria-label="${i + 1}. ${esc(stepName(d, st))}"></button>`; }).join('')}</div>
    <button class="exsel" id="exSel" aria-expanded="${listOpen}"><span><small>${steps[pos].length > 1 ? 'Superset' : 'Oefening'} ${pos + 1} van ${steps.length} · ${done} klaar</small>${esc(stepName(d, steps[pos]))}</span><i>${listOpen ? '▴' : '▾'}</i></button>
    ${listOpen ? `<div class="exlist">${steps.map((st, i) => { const s = stepStat(d, st), x = d.x[st[0]];
      return `<button data-go="${i}" class="${i === pos ? 'cur' : ''}"><span class="n">${i + 1}</span><span class="nm">${esc(stepName(d, st))}<small>${st.length > 1 ? `Superset · ${x.s} rondes` : x.c ? esc(x.r) : `${x.s} × ${esc(x.r)}`}</small></span>
        <span class="st ${s.full ? 'full' : ''}">${s.full ? '✓' : `${s.k}/${s.n}`}</span></button>`; }).join('')}</div>` : ''}`;

  const st = steps[pos], group = st.length > 1, last = pos === steps.length - 1;
  $('#exFocus').innerHTML = (group ? `<p class="sshint">Superset: wissel af tussen deze ${st.length} oefeningen. De rusttimer start pas na de laatste.</p>` : '')
    + st.map((i, j) => exCard(d.x[i], group ? `Superset · ${j + 1} van ${st.length}` : '')).join('')
    + `<div class="navbtns">
      <button class="ghost" id="prevEx" ${pos === 0 ? 'disabled' : ''}>← Vorige</button>
      ${last ? '<button class="finish" id="finishBtn">Training afronden</button>' : '<button class="nextbtn" id="nextEx">Volgende →</button>'}
    </div>
    ${!last ? '<button class="ghost wide" id="finishBtn2">Training nu afronden</button>' : ''}`;
}
function goEx(i) { const { d, steps } = curStep(); state.pos[d.id] = Math.max(0, Math.min(i, steps.length - 1)); openSwap = null; listOpen = false; saveState(); renderTrain(); window.scrollTo({ top: 0 }); }
// Op welke oefening werd getikt? Elke kaart draagt de id van haar oefening.
const exOf = el => { const c = el.closest('[data-ex]'); return c ? exById(c.dataset.ex) : null; };
function setVal(key, i, k, v) {
  const arr = draftOf()[key] ??= [];
  for (let j = 0; j <= i; j++) arr[j] ??= [null, null];
  arr[i][k] = v;
}

$('#v-train').addEventListener('input', e => {
  const t = e.target, x = exOf(t); if (!x) return;
  if (t.matches('[data-exnote]')) { (state.exNote[state.day] ??= {})[keyOf(x)] = t.value; saveState(); return; }
  if (t.dataset.i == null) return;
  setVal(keyOf(x), +t.dataset.i, +t.dataset.k, t.value === '' ? null : num(t.value));
  saveState();
});
$('#v-train').addEventListener('click', e => {
  if (e.target.closest('#exSel')) { listOpen = !listOpen; renderTrain(); return; }
  const go = e.target.closest('[data-go]'); if (go) { goEx(+go.dataset.go); return; }
  if (e.target.closest('#prevEx')) { goEx(curStep().pos - 1); return; }
  if (e.target.closest('#nextEx')) { goEx(curStep().pos + 1); return; }
  if (e.target.closest('#finishBtn, #finishBtn2')) { finishSheet(); return; }
  const x = exOf(e.target); if (!x) return;
  const key = keyOf(x), card = e.target.closest('[data-ex]');
  // +/− knoppen: starten bij de grijze suggestie als het vakje leeg is
  const st = e.target.closest('[data-st]');
  if (st) {
    const i = +st.dataset.i, k = +st.dataset.k, cur = draftOf()[key]?.[i]?.[k] ?? suggestion(x, key, i, k) ?? 0;
    const stepSize = k === 0 ? increment(cur) : 1;
    setVal(key, i, k, Math.max(0, Math.round((cur + stepSize * +st.dataset.st) * 10) / 10));
    saveState();
    const inp = card.querySelector(`input[data-i="${i}"][data-k="${k}"]`); if (inp) inp.value = draftOf()[key][i][k];
    return;
  }
  // vinkje: lege vakjes krijgen de suggestie; de rusttimer start vanzelf (bij een superset pas na de laatste oefening)
  const ck = e.target.closest('[data-chk]');
  if (ck) {
    const i = +ck.dataset.chk, dn = doneOf()[key] ??= [];
    if (dn[i]) { dn[i] = false; saveState(); renderTrain(); return; }
    for (const k of x.c ? [1] : [0, 1]) if (draftOf()[key]?.[i]?.[k] == null) { const s = suggestion(x, key, i, k); if (s != null) setVal(key, i, k, s); }
    const v = draftOf()[key]?.[i];
    if (!v || v[1] == null || (!x.c && v[0] == null)) { flash('Vul eerst kilo en herhalingen in.'); return; }
    dn[i] = true; state.started[state.day] ??= Date.now();
    saveState(); renderTrain();
    const { d, steps, pos } = curStep(), group = steps[pos], at = group.indexOf(d.x.indexOf(x));
    if (group.length > 1 && at < group.length - 1) {
      const nx = d.x[group[at + 1]];
      flash(`Nu: ${shownName(nx)}`);
      document.querySelector(`#exFocus [data-ex="${CSS.escape(nx.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (x.rest) startTimer(x.rest, group.length > 1 ? 'superset' : shownName(x));
    if (group.every(j => isFull(d.x[j]))) flash(`${group.length > 1 ? 'Superset' : 'Oefening'} klaar. Tik op Volgende.`);
    else if (group.length > 1) document.querySelector(`#exFocus [data-ex="${CSS.escape(d.x[group[0]].id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (e.target.closest('[data-addset]')) { const ex = state.extra[state.day] ??= {}; ex[key] = (ex[key] || 0) + 1; saveState(); renderTrain(); return; }
  if (e.target.closest('[data-swapbtn]')) { openSwap = openSwap === x.id ? null : x.id; renderTrain(); return; }
  const pk = e.target.closest('[data-pick]'); if (pk) { pickSwap(x.id, pk.dataset.pick); return; }
  const inf = e.target.closest('[data-info]'); if (inf) { lib.open({ mode: 'browse', detail: inf.dataset.info, title: 'Uitleg' }); return; }
  if (e.target.closest('[data-libswap]')) {
    const base = x.ref && lib.exercise(x.ref);
    lib.open({ mode: 'swap', title: `Vervanger voor ${x.n}`, muscle: base?.primary_muscles[0] || '', similarTo: base?.id, onPick: ex => pickSwap(x.id, ex.name) });
  }
});
function pickSwap(id, name) {
  const m = state.swap[state.day] ??= {};
  if (name && slug(name)) m[id] = name; else delete m[id];
  openSwap = null; saveState(); renderTrain();
}

// Afronden: samenvatting met records, dan opslaan.
function collect() {
  const d = dayById(state.day), entries = {}, names = {}, notes = {};
  for (const x of d.x) {
    const k = keyOf(x), e = (draftOf()[k] || []).filter(v => v && (v[0] != null || v[1] != null));
    const nt = (state.exNote[state.day]?.[k] || '').trim();
    if (e.length) entries[k] = e;
    if (nt) notes[k] = nt;
    if ((e.length || nt) && k !== x.id) names[k] = swapOf(x);
  }
  return { d, entries, names, notes };
}
function finishSheet() {
  const { d, entries } = collect();
  const sets = Object.values(entries).reduce((t, e) => t + e.length, 0);
  if (!sets) { flash('Je hebt nog geen sets ingevuld.'); return; }
  const exNotes = Object.entries(collect().notes);
  let vol = 0; const prs = [];
  for (const [k, e] of Object.entries(entries)) {
    const x = exById(k.split(':')[0]); if (x?.c) continue;
    e.forEach(v => vol += (v[0] || 0) * (v[1] || 0));
    const best = Math.max(...e.map(v => e1rm(v[0], v[1]))), before = bestFor(k);
    if (before && best > before + 0.1) prs.push(`${nameOfKey(k)}: <b>${fmtNum(best)} kg</b> geschatte max (was ${fmtNum(before)})`);
  }
  const mins = state.started[state.day] ? Math.max(1, Math.round((Date.now() - state.started[state.day]) / 60000)) : null;
  const prevS = sessions.find(s => s.dayId === d.id || s.day === d.name);
  let prevVol = 0;
  if (prevS) for (const [k, e] of Object.entries(prevS.entries || {})) if (!exById(k.split(':')[0])?.c) e.forEach(v => prevVol += (v[0] || 0) * (v[1] || 0));
  const stats = { d, vol, sets, mins, prs, prevVol };
  openSheet(`${d.name} afronden`, `
    <div class="sum"><div><b>${sets}</b>sets</div><div><b>${Math.round(vol).toLocaleString('nl-BE')}</b>kg volume</div><div><b>${mins ?? '–'}</b>minuten</div></div>
    ${prs.length ? `<h3 style="margin-top:14px">Nieuwe records</h3><ul class="prs">${prs.map(p => `<li>${p}</li>`).join('')}</ul>` : ''}
    ${exNotes.length ? `<h3 style="margin-top:14px">Notities</h3><ul class="prs">${exNotes.map(([k, t]) => `<li><b style="color:var(--ink)">${esc(nameOfKey(k))}:</b> ${esc(t)}</li>`).join('')}</ul>` : ''}
    <label style="margin-top:14px">Algemene notitie (optioneel)<input id="finNote" class="field" value="${esc(state.note[state.day] || '')}" placeholder="Hoe voelde de training?"></label>
    <button class="primary" id="finSave">Training opslaan</button>`);
  $('#finSave').onclick = () => saveSession(mins, stats);
}
async function saveSession(mins, stats) {
  const { d, entries, names, notes } = collect();
  const rec = { id: newId('s'), date: today(), dayId: d.id, day: d.name, savedAt: Date.now(), entries, names, notes, note: ($('#finNote')?.value || '').trim(), minutes: mins };
  try {
    await db.put('sessions', rec);
    sessions.unshift(rec);
    for (const k of ['draft', 'done', 'extra', 'pos', 'started', 'note', 'exNote']) delete state[k][d.id];
    state.day = nextDayId(); openSwap = null;
    await db.setKV('state', state);
    closeSheet(); show('start');
    flash(`Volgende keer: ${dayById(state.day).name}.`);
    const wk = weekStart(today());
    showDone({ ...stats, weekCount: sessions.filter(s => weekStart(s.date) === wk).length });
  } catch { flash('Opslaan lukte niet. Je invoer staat er nog.'); }
}

function showDone(stats) {
  const { d, vol, sets, mins, prs, prevVol, weekCount } = stats;
  const diff = prevVol ? Math.round(((vol - prevVol) / prevVol) * 100) : null;
  $('#doneView').innerHTML = `<div class="donein">
    <p class="dlab" id="doneTitle">${esc(d.name)} afgerond</p>
    <div class="dnum"><b id="doneKg">0</b><span>kg</span></div>
    <p class="dsub">vandaag getild${compareText(vol) ? `. ${esc(compareText(vol))}` : ''}</p>
    <div class="sum">
      <div><b>${sets}</b>sets</div>
      <div><b>${mins ?? '–'}</b>${mins === 1 ? 'minuut' : 'minuten'}</div>
      <div><b>${weekCount}</b>${weekCount === 1 ? 'training' : 'trainingen'} deze week</div>
    </div>
    ${diff != null ? `<p class="dcomp ${diff >= 0 ? 'up' : ''}">${diff >= 0 ? '+' : ''}${diff}% volume vergeleken met je vorige ${esc(d.name)}</p>` : ''}
    ${prs.length ? `<div class="dprs"><h3>Nieuwe records</h3><ul class="prs">${prs.map(p => `<li>${p}</li>`).join('')}</ul></div>` : ''}
    <button class="primary" id="doneOk">Klaar</button></div>`;
  $('#doneView').hidden = false; document.body.classList.add('noscroll');
  // het getal telt even op (niet als je minder beweging wil)
  const el = $('#doneKg'), fmt = v => Math.round(v).toLocaleString('nl-BE');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) el.textContent = fmt(vol);
  else { const t0 = performance.now(), dur = 900; const step = t => { const k = Math.min(1, (t - t0) / dur); el.textContent = fmt(vol * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
  $('#doneOk').onclick = () => { $('#doneView').hidden = true; document.body.classList.remove('noscroll'); };
}

/* ======================= 6. Voortgang ======================= */
$('#progSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { progTab = b.dataset.p; renderProgress(); } });
function renderProgress() {
  for (const b of document.querySelectorAll('#progSeg button')) b.setAttribute('aria-pressed', b.dataset.p === progTab);
  for (const t of ['kracht', 'lichaam', 'cardio']) $('#p-' + t).hidden = t !== progTab;
  if (progTab === 'kracht') renderStrength();
  if (progTab === 'lichaam') renderBody();
  if (progTab === 'cardio') renderCardio();
}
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
    const bw = sets.every(v => !v[0]);
    let y;
    if (bw) y = Math.max(...sets.map(v => v[1]));
    else if (metric === 'e1rm') y = Math.max(...sets.map(v => e1rm(v[0], v[1])));
    else if (metric === 'top') y = Math.max(...sets.map(v => v[0] || 0));
    else y = sets.reduce((t, v) => t + (v[0] || 0) * v[1], 0);
    pts.push({ x: s.date, y: Math.round(y * 10) / 10, bw });
  }
  return pts;
}
function renderStrength() {
  const opts = exerciseOptions(), pick = $('#exPick'), cur = pick.value;
  pick.innerHTML = opts.length ? opts.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('') : '<option>Nog geen trainingen</option>';
  if (opts.some(([k]) => k === cur)) pick.value = cur;
  for (const b of document.querySelectorAll('#metric button')) b.setAttribute('aria-pressed', b.dataset.m === metric);
  const pts = opts.length ? seriesFor(pick.value) : [];
  const unit = pts[0]?.bw ? 'reps' : 'kg';
  lineChart($('#exChart'), pts, { unit });
  $('#exHint').textContent = pts.length > 1
    ? `${pts.at(-1).y >= pts[0].y ? '+' : ''}${fmtNum(pts.at(-1).y - pts[0].y)} ${unit} sinds ${fmtDate(pts[0].x)}. ${metric === 'e1rm' ? 'Geschatte max = wat je ongeveer 1 keer zou kunnen tillen.' : ''}`
    : 'Na twee trainingen met deze oefening zie je hier je vooruitgang.';
  barChart($('#weekChart'), lastWeeks(8).map(w => ({ label: parseDate(w).toLocaleDateString('nl-BE', { day: 'numeric', month: 'numeric' }), y: sessions.filter(s => weekStart(s.date) === w).length })), { line: plan.days.length });
  $('#histList').innerHTML = sessions.length ? sessions.map(s => {
    let vol = 0, sets = 0;
    const keys = [...new Set([...Object.keys(s.entries || {}), ...Object.keys(s.notes || {})])];
    const li = keys.map(k => {
      const e = s.entries?.[k] || [], x = exById(k.split(':')[0]); sets += e.length;
      if (!x?.c) e.forEach(v => vol += (Number(v[0]) || 0) * (Number(v[1]) || 0));
      return `<li>${esc(nameOfKey(k, s))}${e.length ? `<br><span>${esc(e.map(v => x?.c ? `${v[1]} min` : `${v[0] ?? '–'}×${v[1] ?? '–'}`).join(' · '))}</span>` : ''}${s.notes?.[k] ? `<br><em class="hnote">Notitie: ${esc(s.notes[k])}</em>` : ''}</li>`;
    }).join('');
    return `<details class="item"><summary><b>${esc(s.day)}</b> · ${esc(fmtDate(s.date))}<div class="k">${sets} sets · ${Math.round(vol).toLocaleString('nl-BE')} kg${s.minutes ? ` · ${s.minutes} min` : ''}</div></summary>
      ${s.note ? `<p class="hint">${esc(s.note)}</p>` : ''}<ul>${li}</ul>
      <button class="del" data-del="sessions" data-id="${esc(s.id)}">Verwijderen</button></details>`;
  }).join('') : '<p class="empty">Nog geen trainingen opgeslagen.</p>';
}
$('#exPick').addEventListener('change', renderStrength);
$('#metric').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { metric = b.dataset.m; renderStrength(); } });

// Gewicht: lopend gemiddelde over 7 dagen (dagelijkse schommelingen vallen weg) en je tempo per week.
function weightInfo() {
  const raw = body.filter(b => b.weight != null).map(b => ({ x: b.date, y: b.weight }));
  const avg = movingAverage(raw), rate = weeklyRate(avg), cur = avg.at(-1)?.y ?? null;
  const weeks = weeksToGoal(cur, goal, rate);
  let eta = null;
  if (weeks) { const d = new Date(); d.setDate(d.getDate() + weeks * 7); eta = d.toLocaleDateString('nl-BE', { month: 'long', year: 'numeric' }); }
  return { raw, avg, rate, cur, weeks, eta };
}
function renderBody() {
  const { raw, avg, rate, cur, eta } = weightInfo();
  lineChart($('#wChart'), raw, { unit: 'kg', goal, avg: raw.length > 1 ? avg : null });
  const st = [];
  if (cur != null) st.push(['Gemiddeld (7 d)', `${fmtNum(cur)} kg`]);
  if (rate != null) st.push(['Tempo', `${rate > 0 ? '+' : ''}${fmtNum(rate)} kg/week`]);
  if (raw.length > 1) st.push(['Sinds start', `${avg.at(-1).y - raw[0].y > 0 ? '+' : ''}${fmtNum(avg.at(-1).y - raw[0].y)} kg`]);
  if (cur != null && goal != null) st.push(['Nog te gaan', `${fmtNum(Math.max(0, cur - goal))} kg`]);
  if (eta) st.push(['Doel bereikt', `± ${eta}`]);
  $('#wStats').innerHTML = st.map(([l, v]) => `<div>${l}<b>${esc(v)}</b></div>`).join('')
    + (raw.length > 1 ? '<p class="hint" style="width:100%;margin:0">De lijn is het gemiddelde van 7 dagen, de bolletjes zijn je metingen. Weeg je liefst elke ochtend, na het toilet.</p>' : '');
  lineChart($('#waistChart'), body.filter(b => b.waist != null).map(b => ({ x: b.date, y: b.waist })), { unit: 'cm' });
  $('#bodyList').innerHTML = [...body].reverse().map(b => `<div class="item itemrow"><div><b>${esc(fmtDate(b.date))}</b>
    <div class="k">${[b.weight != null && `${fmtNum(b.weight)} kg`, b.waist != null && `taille ${fmtNum(b.waist)} cm`, b.chest != null && `borst ${fmtNum(b.chest)} cm`, b.arm != null && `arm ${fmtNum(b.arm)} cm`].filter(Boolean).map(esc).join(' · ')}</div></div>
    <button class="del" data-del="body" data-id="${esc(b.id)}" aria-label="Verwijderen">✕</button></div>`).join('') || '<p class="empty">Nog geen metingen.</p>';
}
function cardioMinutesInWeek(w) {
  let m = activity.filter(a => a.kind === 'cardio' && weekStart(a.date) === w).reduce((t, a) => t + (a.min || 0), 0);
  for (const s of sessions) if (weekStart(s.date) === w) for (const [k, e] of Object.entries(s.entries || {})) {
    if (exById(k.split(':')[0])?.c) m += e.reduce((t, v) => t + (Number(v[1]) || 0), 0);
  }
  return m;
}
function renderCardio() {
  const days = []; for (let i = 13; i >= 0; i--) days.push(daysAgo(i));
  barChart($('#stepChart'), days.map(d => ({ label: String(parseDate(d).getDate()), y: activity.find(a => a.id === 'steps-' + d)?.steps || 0 })), { line: 8000 });
  barChart($('#cardioChart'), lastWeeks(8).map(w => ({ label: parseDate(w).toLocaleDateString('nl-BE', { day: 'numeric', month: 'numeric' }), y: cardioMinutesInWeek(w) })), { line: 60 });
  $('#actList').innerHTML = [...activity].reverse().slice(0, 40).map(a => `<div class="item itemrow"><div><b>${esc(fmtDate(a.date))}</b>
    <div class="k">${a.kind === 'steps' ? `${Number(a.steps).toLocaleString('nl-BE')} stappen` : `${esc(a.type)} · ${a.min} min${a.km ? ` · ${fmtNum(a.km)} km` : ''}`}</div></div>
    <button class="del" data-del="activity" data-id="${esc(a.id)}" aria-label="Verwijderen">✕</button></div>`).join('') || '<p class="empty">Nog niets ingevuld.</p>';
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
  render();
});

/* ======================= 7. Schema ======================= */
function renderPlan() {
  $('#planTabs').innerHTML = plan.days.map(d => `<button data-d="${esc(d.id)}" aria-pressed="${d.id === planDay}">${esc(d.name)}<small>${d.x.length} oefeningen</small></button>`).join('')
    + '<button data-newday>+ Dag<small>toevoegen</small></button>';
  const d = dayById(planDay);
  $('#dayEdit').innerHTML = `<label>Naam<input class="field" data-day="name" value="${esc(d.name)}"></label>
    <label>Focus<input class="field" data-day="focus" value="${esc(d.focus || '')}" placeholder="bv. Borst & rug"></label>
    <button class="mini danger" id="delDay" style="min-height:46px">Verwijder dag</button>`;
  $('#planList').innerHTML = d.x.map((x, i) => { const inG = x.g && (d.x[i - 1]?.g === x.g || d.x[i + 1]?.g === x.g);
    return `<button class="prow ${inG ? 'ss' : ''} ${inG && d.x[i + 1]?.g === x.g ? 'ssfirst' : ''}" data-edit="${i}">
      <span class="pn">${i + 1}</span><span><b>${esc(x.n)}</b><small>${inG ? 'Superset · ' : ''}${x.c ? esc(x.r) : `${x.s} × ${esc(x.r)}`}${x.rest ? ` · rust ${restLabel(x.rest)}` : ''}</small></span><span class="chev">›</span></button>`; }).join('')
    || '<p class="empty">Nog geen oefeningen op deze dag.</p>';
  renderAccount();
  db.getKV('lastBackup').then(t => {
    $('#backupInfo').textContent = (t ? `Laatste backup: ${new Date(t).toLocaleDateString('nl-BE')}. ` : '') + (sync.currentUser() ? 'Je gegevens staan ook veilig online.' : 'Je gegevens staan alleen op dit toestel: maak geregeld een backup.');
  });
}
$('#planTabs').addEventListener('click', e => {
  if (e.target.closest('[data-newday]')) { const d = { id: newId('d'), name: `Dag ${plan.days.length + 1}`, focus: '', x: [] }; plan.days.push(d); planDay = d.id; savePlan(); renderPlan(); return; }
  const b = e.target.closest('[data-d]'); if (b) { planDay = b.dataset.d; renderPlan(); }
});
$('#dayEdit').addEventListener('input', e => { const f = e.target.dataset.day; if (!f) return; dayById(planDay)[f] = e.target.value; savePlan(); });
$('#dayEdit').addEventListener('click', async e => {
  if (!e.target.closest('#delDay')) return;
  if (plan.days.length < 2) { flash('Je schema heeft minstens één dag nodig.'); return; }
  const d = dayById(planDay);
  if (!(await ask(`"${d.name}" verwijderen uit je schema? Je geschiedenis blijft bewaard.`, 'Verwijderen'))) return;
  plan.days = plan.days.filter(z => z.id !== d.id); planDay = plan.days[0].id;
  if (state.day === d.id) state.day = plan.days[0].id;
  savePlan(); saveState(); renderPlan();
});
$('#planList').addEventListener('click', e => { const r = e.target.closest('[data-edit]'); if (r) editSheet(+r.dataset.edit); });

function addToPlan(x) { dayById(planDay).x.push(x); savePlan(); renderPlan(); document.querySelector('#planList .prow:last-of-type')?.scrollIntoView({ block: 'center' }); }
$('#addEx').addEventListener('click', () => lib.open({
  mode: 'add', title: `Toevoegen aan ${dayById(planDay).name}`,
  onPick: e => addToPlan({ id: newId('x'), ref: e.id, n: e.name, ...lib.defaultsFor(e), t: '', alts: lib.suggestAlternatives(e) }),
  onBlank: () => { addToPlan({ id: newId('x'), n: 'Nieuwe oefening', s: 3, r: '8-12', rest: 90, t: '', alts: [] }); editSheet(dayById(planDay).x.length - 1); },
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

// Backup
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
    await loadAll(); render(); flash(`${count} items teruggezet.`);
  } catch (err) { flash(err.message || 'Dit bestand kon niet gelezen worden.'); }
});
$('#resetPlan').addEventListener('click', async () => {
  if (!(await ask('Je eigen aanpassingen aan het schema gaan verloren. Je trainingen blijven bewaard.', 'Terugzetten'))) return;
  plan = structuredClone(DEFAULT_PLAN); planDay = plan.days[0].id; state.day = nextDayId();
  await db.setKV('plan', plan); saveState(); renderPlan(); flash('Standaardschema teruggezet.');
});

// Account en synchronisatie
const LOGIN_KEY = 'trainingsapp-login-email';
const pendingEmail = () => { try { return localStorage.getItem(LOGIN_KEY); } catch { return null; } };
const setPending = v => { try { v ? localStorage.setItem(LOGIN_KEY, v) : localStorage.removeItem(LOGIN_KEY); } catch {} };
function renderAccount() {
  const u = sync.currentUser(), pend = !u && pendingEmail();
  $('#loginForm').hidden = !!u || !!pend; $('#codeForm').hidden = !pend; $('#accIn').hidden = !u;
  $('#accChip').textContent = u ? 'Account' : 'Inloggen'; $('#accChip').classList.toggle('on', !!u);
  if (pend) $('#codeInfo').innerHTML = `We stuurden een mail naar <b>${esc(pend)}</b>. Tik op de link in die mail om in te loggen (kijk ook bij spam).`;
  if (!u) return;
  setPending(null);
  $('#accWho').textContent = `Ingelogd als ${u.email}`;
  const st = sync.state;
  $('#accSync').textContent = st.status === 'fout' ? `Laatste poging mislukt: ${st.error}` :
    st.lastSync ? `Laatst gesynchroniseerd: ${new Date(st.lastSync).toLocaleString('nl-BE')}` : 'Bezig met synchroniseren…';
}
function accMsg(text, isError = false) { const m = $('#accMsg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('err', isError); }
async function busy(btn, fn) { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } }
let cdTimer = null;
function startCooldown() {
  let left = 60; clearInterval(cdTimer);
  const tick = () => { const b = $('#resendBtn'); b.disabled = left > 0; b.textContent = left > 0 ? `Opnieuw sturen (${left})` : 'Opnieuw sturen'; if (left-- <= 0) clearInterval(cdTimer); };
  tick(); cdTimer = setInterval(tick, 1000);
}
async function sendLink(email) {
  accMsg('Mail versturen…');
  try { await sync.sendLoginEmail(email); setPending(email); accMsg(''); startCooldown(); renderAccount(); }
  catch (err) { accMsg(err.message, true); }
}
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
  const email = $('#accEmail').value.trim(); if (!email) return;
  if (!usePassword) { busy($('#sendBtn'), () => sendLink(email)); return; }
  busy($('#sendBtn'), async () => {
    accMsg('Inloggen…');
    try { await sync.loginWithPassword(email, $('#accPass').value); $('#accPass').value = ''; accMsg(''); renderAccount(); flash('Ingelogd.'); }
    catch (err) { accMsg(err.message, true); }
  });
});
$('#codeForm').addEventListener('submit', e => e.preventDefault());
$('#resendBtn').addEventListener('click', () => busy($('#resendBtn'), () => sendLink(pendingEmail())));
$('#otherEmail').addEventListener('click', () => { setPending(null); accMsg(''); renderAccount(); $('#accEmail').focus(); });
$('#pwForm').addEventListener('submit', e => {
  e.preventDefault();
  const pw = $('#newPass').value;
  if (pw.length < 6) { accMsg('Kies een wachtwoord van minstens 6 tekens.', true); return; }
  busy($('#pwSave'), async () => {
    try { await sync.setPassword(pw); $('#newPass').value = ''; accMsg('Wachtwoord bewaard. Op een ander toestel kies je "Inloggen met wachtwoord".'); }
    catch (err) { accMsg(err.message, true); }
  });
});
$('#syncBtn').addEventListener('click', () => sync.sync());
$('#logoutBtn').addEventListener('click', async () => {
  if (!(await ask('Uitloggen? Je gegevens blijven op dit toestel, maar worden niet meer gesynchroniseerd.', 'Uitloggen'))) return;
  await sync.logout(); renderAccount();
});
$('#accChip').addEventListener('click', () => { show('plan'); setTimeout(() => $('#account').scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); });

/* ======================= 8. onderpaneel (sheet) ======================= */
function openSheet(title, html) {
  $('#sheetTitle').textContent = title; $('#sheetBody').innerHTML = html;
  $('#sheet').hidden = false; document.body.classList.add('noscroll');
  setTimeout(() => $('#sheetBody').querySelector('[autofocus]')?.focus(), 80);
}
function closeSheet() { $('#sheet').hidden = true; document.body.classList.remove('noscroll'); }
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

// Snel toevoegen: menu en de drie formulieren
const quickMenu = () => openSheet('Snel toevoegen', `<div class="qgrid">
    <button data-quick="weight">Gewicht<small>en metingen</small></button>
    <button data-quick="steps">Stappen<small>van vandaag</small></button>
    <button data-quick="cardio">Cardio<small>fiets, lopen, …</small></button>
    <button data-quick="train">Training<small>start ${esc(dayById(state.day).name)}</small></button></div>`);
$('#fab').addEventListener('click', quickMenu);
function quick(kind) {
  if (kind === 'train') { closeSheet(); show('train'); return; }
  const date = `<label style="margin-top:12px">Datum<input type="date" id="qDate" class="field" value="${today()}" max="${today()}"></label>`;
  if (kind === 'weight') {
    const last = body.filter(b => b.weight != null).at(-1);
    openSheet('Gewicht', `<input id="qW" class="bignum" inputmode="decimal" placeholder="${last ? fmtNum(last.weight) : '0,0'}" aria-label="Gewicht in kg" autofocus>
      <p class="hint" style="text-align:center">kilogram${last ? ` · vorige keer ${fmtNum(last.weight)} kg` : ''}</p>
      <details style="margin-top:10px"><summary class="hint">Ook metingen en doel invullen</summary>
        <div class="grid2"><label>Taille (cm)<input id="qWaist" inputmode="decimal" class="field"></label><label>Borst (cm)<input id="qChest" inputmode="decimal" class="field"></label>
        <label>Arm (cm)<input id="qArm" inputmode="decimal" class="field"></label><label>Doelgewicht (kg)<input id="qGoal" inputmode="decimal" class="field" value="${goal ?? ''}"></label></div></details>
      ${date}<button class="primary" id="qSave">Opslaan</button>`);
  }
  if (kind === 'steps') {
    openSheet('Stappen', `<input id="qS" class="bignum" inputmode="numeric" placeholder="8000" aria-label="Aantal stappen" autofocus>
      <div class="pills">${[5000, 8000, 10000, 12000].map(n => `<button class="chip" data-fill="${n}">${n.toLocaleString('nl-BE')}</button>`).join('')}</div>${date}
      <button class="primary" id="qSave">Opslaan</button>`);
  }
  if (kind === 'cardio') {
    const types = ['Fiets', 'Incline walk', 'Wandelen', 'Lopen', 'Roeier', 'Crosstrainer', 'Zwemmen', 'Andere'];
    openSheet('Cardio', `<div class="pills" id="qTypes">${types.map((t, i) => `<button class="chip${i ? '' : ' on'}" data-type="${t}">${t}</button>`).join('')}</div>
      <div class="grid2"><label>Minuten<input id="qMin" class="bignum" style="font-size:34px" inputmode="numeric" placeholder="30" autofocus></label>
      <label>Kilometer<input id="qKm" class="bignum" style="font-size:34px" inputmode="decimal" placeholder="–"></label></div>${date}
      <button class="primary" id="qSave">Opslaan</button>`);
  }
  $('#qSave').onclick = () => saveQuick(kind);
}
document.addEventListener('click', e => { const q = e.target.closest('[data-quick]'); if (q) quick(q.dataset.quick); });
$('#sheetBody').addEventListener('click', e => {
  const f = e.target.closest('[data-fill]'); if (f) { $('#qS').value = f.dataset.fill; return; }
  const t = e.target.closest('[data-type]'); if (t) { for (const b of document.querySelectorAll('#qTypes .chip')) b.classList.toggle('on', b === t); }
});
async function saveQuick(kind) {
  const date = $('#qDate').value || today();
  if (kind === 'weight') {
    const g = num($('#qGoal')?.value);
    if (g !== goal && $('#qGoal')?.value !== undefined) { goal = g; await db.setKV('goal', goal); }
    const fields = { weight: num($('#qW').value), waist: num($('#qWaist').value), chest: num($('#qChest').value), arm: num($('#qArm').value) };
    if (Object.values(fields).every(v => v == null)) { if (g != null) { closeSheet(); render(); flash('Doelgewicht bewaard.'); } else $('#qW').focus(); return; }
    const old = body.find(b => b.date === date) || { id: 'b-' + date, date };
    const rec = { ...old }; for (const [k, v] of Object.entries(fields)) if (v != null) rec[k] = v;
    await db.put('body', rec);
    body = body.filter(b => b.id !== rec.id).concat(rec).sort((a, b) => a.date.localeCompare(b.date));
    flash('Meting opgeslagen.');
  }
  if (kind === 'steps') {
    const steps = Math.round(num($('#qS').value) || 0); if (!steps) { $('#qS').focus(); return; }
    const rec = { id: 'steps-' + date, date, kind: 'steps', steps };
    await db.put('activity', rec);
    activity = activity.filter(a => a.id !== rec.id).concat(rec).sort((a, b) => a.date.localeCompare(b.date));
    flash('Stappen opgeslagen.');
  }
  if (kind === 'cardio') {
    const min = num($('#qMin').value); if (!min) { $('#qMin').focus(); return; }
    const rec = { id: newId('c'), date, kind: 'cardio', type: document.querySelector('#qTypes .chip.on')?.dataset.type || 'Andere', min, km: num($('#qKm').value) };
    await db.put('activity', rec);
    activity = activity.concat(rec).sort((a, b) => a.date.localeCompare(b.date));
    flash('Cardio opgeslagen.');
  }
  closeSheet(); render();
}

// Een oefening uit het schema bewerken
function editSheet(i) {
  const list = dayById(planDay).x, x = list[i]; if (!x) return;
  openSheet('Oefening bewerken', `
    <label>Naam<input class="field" id="eN" value="${esc(x.n)}"></label>
    <div class="grid3"><label>Sets<input class="field" id="eS" inputmode="numeric" value="${x.s}"></label><label>Reps<input class="field" id="eR" value="${esc(x.r)}"></label><label>Rust (s)<input class="field" id="eRest" inputmode="numeric" value="${x.rest}"></label></div>
    <label style="margin-top:10px">Toevoeging<input class="field" id="eA" value="${esc(x.a || '')}" placeholder="bv. of machine"></label>
    <label style="margin-top:10px">Tip<input class="field" id="eT" value="${esc(x.t || '')}"></label>
    <label style="margin-top:10px">Vervangers (scheiden met komma)<input class="field" id="eAlts" value="${esc((x.alts || []).join(', '))}"></label>
    <label class="check"><input type="checkbox" id="eC" ${x.c ? 'checked' : ''}> Cardio (minuten i.p.v. kg en reps)</label>
    ${i < list.length - 1 ? `<label class="check"><input type="checkbox" id="eG" ${x.g && list[i + 1].g === x.g ? 'checked' : ''}> Superset met de volgende oefening (${esc(list[i + 1].n)})</label>` : ''}
    <button class="ghost wide" id="eRef">${x.ref ? 'Andere oefening uit de bibliotheek kiezen' : 'Koppel aan de bibliotheek (foto\'s en uitleg)'}</button>
    <div class="row"><button class="ghost" id="eUp" ${i === 0 ? 'disabled' : ''}>↑ Omhoog</button><button class="ghost" id="eDown" ${i === list.length - 1 ? 'disabled' : ''}>↓ Omlaag</button><button class="ghost danger" id="eDel">Verwijderen</button></div>
    <button class="primary" id="eSave">Klaar</button>`);
  const apply = () => {
    x.n = $('#eN').value.trim() || x.n; x.s = Math.max(1, Math.min(10, Math.round(num($('#eS').value) || 1)));
    x.r = $('#eR').value.trim() || x.r; x.rest = Math.max(0, Math.round(num($('#eRest').value) || 0));
    x.a = $('#eA').value.trim(); x.t = $('#eT').value.trim(); x.c = $('#eC').checked;
    x.alts = $('#eAlts').value.split(',').map(s => s.trim()).filter(Boolean);
    const g = $('#eG'), nx = list[i + 1];
    if (g && nx) {
      if (g.checked) { const id = x.g || nx.g || newId('g'); x.g = nx.g = id; }
      else if (x.g && nx.g === x.g) { if (list[i + 2]?.g === nx.g) x.g = undefined; else nx.g = undefined; if (list[i - 1]?.g !== x.g) x.g = undefined; }
    }
    savePlan();
  };
  $('#eSave').onclick = () => { apply(); closeSheet(); renderPlan(); };
  $('#eUp').onclick = () => { apply(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; savePlan(); renderPlan(); editSheet(i - 1); };
  $('#eDown').onclick = () => { apply(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; savePlan(); renderPlan(); editSheet(i + 1); };
  $('#eDel').onclick = async () => { if (await ask(`"${x.n}" uit het schema halen? Je geschiedenis blijft bewaard.`, 'Verwijderen')) { list.splice(i, 1); savePlan(); closeSheet(); renderPlan(); } };
  $('#eRef').onclick = () => { apply(); const base = x.ref && lib.exercise(x.ref);
    lib.open({ mode: 'swap', title: 'Oefening kiezen', muscle: base?.primary_muscles[0] || '', similarTo: base?.id,
      onPick: e => { x.ref = e.id; x.n = e.name; x.alts = lib.suggestAlternatives(e); savePlan(); renderPlan(); editSheet(i); } }); };
}

/* ======================= 9. rusttimer ======================= */
let tEnd = 0, tTotal = 0, tInt = null;
function startTimer(sec, name) {
  tTotal = sec; tEnd = Date.now() + sec * 1000; $('#tLbl').textContent = 'Rust na ' + name;
  $('#timer').classList.add('on'); $('#timer').classList.remove('end');
  clearInterval(tInt); tick(); tInt = setInterval(tick, 250);
}
function tick() {
  const left = Math.max(0, Math.ceil((tEnd - Date.now()) / 1000));
  $('#tLeft').textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
  $('#tFill').style.width = `${tTotal ? 100 - (left / tTotal) * 100 : 100}%`;
  if (!left) { clearInterval(tInt); $('#timer').classList.add('end'); $('#tLbl').textContent = 'Volgende set!'; try { navigator.vibrate?.([300, 120, 300]); } catch {} }
}
const nudge = s => { tEnd = Math.max(Date.now(), tEnd + s * 1000); tTotal = Math.max(tTotal, Math.ceil((tEnd - Date.now()) / 1000)); $('#timer').classList.remove('end'); clearInterval(tInt); tInt = setInterval(tick, 250); tick(); };
$('#tAdd').addEventListener('click', () => nudge(15));
$('#tMin').addEventListener('click', () => nudge(-15));
$('#tStop').addEventListener('click', () => { clearInterval(tInt); $('#timer').classList.remove('on'); });

/* ======================= 10. opstarten ======================= */
addEventListener('resize', () => { clearTimeout(render.t); render.t = setTimeout(() => { if (view === 'progress' || view === 'start') render(); }, 200); });

(async () => {
  if (db.IS_STAGING) { $('#envPill').hidden = false; }
  await loadAll();
  lib.init();
  show('start'); setStatus(); renderAccount();
  db.askPersistent();
  lib.load().then(() => { if (view === 'train') renderTrain(); }).catch(() => {});
  sync.start({
    onStatus: () => { setStatus(); renderAccount(); },
    onData: async () => {
      await loadAll(); setStatus();
      const typing = document.activeElement?.matches?.('input, select');
      if (!typing && $('#sheet').hidden) render();
    },
  });
  // Service worker: maakt de app offline beschikbaar en installeerbaar.
  // Staat er een nieuwe versie online, dan neemt die het over en herladen we één keer, zodat je meteen de nieuwe app ziet.
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      // niet herladen terwijl je iets aan het invullen bent: dan pas bij de volgende keer openen
      if (document.activeElement?.matches?.('input, textarea') || !$('#sheet').hidden) return;
      reloaded = true; location.reload();
    });
    navigator.serviceWorker.register('sw.js').then(reg => {
      // bij het terug openen van de app even kijken of er een update is
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  }
})();
