// logic.js — de "rekenkern" van de app.
// Hier staan alleen pure functies: ze krijgen gegevens binnen en geven een resultaat terug,
// zonder iets op het scherm te tekenen of in de database te schrijven.
// Daardoor kunnen we ze automatisch testen (zie tests/unit.test.mjs).

/* ---------- datums ---------- */
const pad = n => String(n).padStart(2, '0');
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
// maandag van de week waarin een datum valt
export const weekStart = s => { const d = parseDate(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); };
const dayNumber = s => Math.round(parseDate(s).getTime() / 86400000);

/* ---------- tekst ---------- */
// accenten eerst weghalen (é → e), dan alles wat geen letter of cijfer is vervangen door een streepje
export const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- kracht ---------- */
// Geschatte max (1RM) met de formule van Epley: gewicht × (1 + reps / 30).
export const e1rm = (kg, reps) => (kg || 0) * (1 + (reps || 0) / 30);
// "8-12" → bovenkant 12 en onderkant 8. "10 per been" → 10 en 10.
export const topReps = r => { const m = String(r).match(/(\d+)(?:-(\d+))?/); return m ? Number(m[2] || m[1]) : 0; };
export const lowReps = r => { const m = String(r).match(/(\d+)/); return m ? Number(m[1]) : 0; };
// Hoeveel zwaarder: 2,5 kg vanaf 20 kg (schijven), anders 1 kg (kleine dumbbells, machines).
export const increment = kg => (kg >= 20 ? 2.5 : 1);
const round1 = v => Math.round(v * 10) / 10;

// Klaar om zwaarder te gaan? Alleen als je vorige keer in alle geplande sets de bovenkant van de reps haalde.
export function isReady(x, entries) {
  if (!x || x.c || !entries || entries.length < x.s) return false;
  const top = topReps(x.r);
  return top > 0 && entries.slice(0, x.s).every(v => v && v[1] != null && v[1] >= top);
}
// Voorstel voor set i: hetzelfde als vorige keer, of zwaarder (en terug naar de onderkant van de reps) als je klaar bent.
// Geeft [kg, reps, verhoogd?] terug, of null als er geen vorige keer is.
export function progression(x, entries, i) {
  if (!entries || !entries.length) return null;
  const prev = entries[i] || entries[entries.length - 1];
  if (!prev) return null;
  if (isReady(x, entries) && prev[0] != null && prev[0] > 0) {
    return [round1(prev[0] + increment(prev[0])), lowReps(x.r) || prev[1], true];
  }
  return [prev[0], prev[1], false];
}

/* ---------- gewicht ---------- */
// Lopend gemiddelde: voor elke meting het gemiddelde van alle metingen in de 7 dagen ervoor (incl. die dag).
export function movingAverage(points, days = 7) {
  return points.map(p => {
    const end = dayNumber(p.x);
    const win = points.filter(q => { const d = dayNumber(q.x); return d <= end && d > end - days; });
    return { x: p.x, y: round1(win.reduce((t, q) => t + q.y, 0) / win.length) };
  });
}
// Tempo in kg per week: de helling van een rechte lijn door de metingen van de laatste 4 weken
// ("lineaire regressie"). null als er te weinig gegevens zijn.
export function weeklyRate(points, days = 28) {
  if (points.length < 3) return null;
  const last = dayNumber(points[points.length - 1].x);
  const pts = points.filter(p => dayNumber(p.x) > last - days).map(p => [dayNumber(p.x), p.y]);
  if (pts.length < 3 || pts[pts.length - 1][0] - pts[0][0] < 7) return null;
  const n = pts.length, mx = pts.reduce((t, p) => t + p[0], 0) / n, my = pts.reduce((t, p) => t + p[1], 0) / n;
  const num = pts.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0), den = pts.reduce((t, p) => t + (p[0] - mx) ** 2, 0);
  return den ? round1((num / den) * 7 * 10) / 10 : null;
}
// Hoeveel weken nog tot je doel, aan het huidige tempo? null als je niet de goede kant op gaat.
export function weeksToGoal(current, goal, rate) {
  if (current == null || goal == null || !rate) return null;
  const left = current - goal;
  if (left <= 0) return 0;
  if (rate >= 0) return null;
  return Math.ceil(left / -rate);
}

/* ---------- afsluitscherm ---------- */
const COMPARE = [[60, 'een wasmachine', 'wasmachines'], [250, 'een piano', "piano's"], [500, 'een paard', 'paarden'],
  [1200, 'een auto', "auto's"], [1500, 'een nijlpaard', 'nijlpaarden'], [5000, 'een olifant', 'olifanten']];
export function compareText(kg) {
  const fit = [...COMPARE].reverse().find(([w]) => kg >= w * 0.9);
  if (!fit) return '';
  const n = Math.round((kg / fit[0]) * 10) / 10;
  return n < 1.15 ? `Ongeveer evenveel als ${fit[1]}.` : `Zoveel als ${n.toLocaleString('nl-BE')} ${fit[2]}.`;
}

/* ---------- supersets ---------- */
// Oefeningen met dezelfde groep (g) die na elkaar staan, vormen samen één stap in de training.
// [a, b(g=1), c(g=1), d] → [[0], [1, 2], [3]]
export function buildSteps(exercises) {
  const steps = [];
  exercises.forEach((x, i) => {
    const prev = steps[steps.length - 1];
    if (x.g && prev && exercises[prev[prev.length - 1]].g === x.g) prev.push(i);
    else steps.push([i]);
  });
  return steps;
}
