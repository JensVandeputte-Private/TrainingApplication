// sync.js — synchronisatie met Supabase, zodat je gsm en pc dezelfde gegevens tonen.
//
// Het idee ("offline first"):
//   1. De app werkt altijd eerst met de lokale database (db.js). Zo blijft alles snel en werkt het zonder internet.
//   2. Elke lokale wijziging komt in een "outbox" (wachtrij).
//   3. Bij een sync:  PUSH = de outbox naar de server sturen,
//                     PULL = alles ophalen wat sinds de vorige sync op de server veranderd is (bv. door je pc).
//   4. Wie het laatst wijzigt, wint ("last write wins"). Voor één gebruiker is dat ruim genoeg.
//
// De server-tabel heet "records" en heeft één rij per record: (gebruiker, env, store, id) -> data.
// "env" scheidt staging van de echte app. Row Level Security op de server zorgt dat je alleen je eigen rijen ziet.

import * as db from './db.js';

// Deze twee waarden mogen publiek zijn: de beveiliging zit in de Row Level Security op de server.
const SUPABASE_URL = 'https://wdrzzkavghxbpennhouf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_UPIdjrS-nA9Cen7iZ0A28w_RNaIJWnz';
const ENV = db.IS_STAGING ? 'staging' : 'prod';
const STORES = ['sessions', 'body', 'activity'];
const BATCH = 200;

let client = null, user = null, busy = false, timer = null;
let listeners = { status: () => {}, data: () => {} };
export let state = { status: 'uit', lastSync: null, error: null };

function setStatus(status, error = null) {
  state = { ...state, status, error };
  listeners.status(state);
}

// De Supabase-bibliotheek staat in js/vendor/supabase.js en zet een globale "supabase" klaar.
export function getClient() {
  if (client) return client;
  if (!window.supabase?.createClient) return null;
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    // implicit: de inloglink werkt ook als je hem op een ander toestel opent dan waar je hem aanvroeg.
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: 'trainingsapp-auth' },
  });
  return client;
}

/* ---------- outbox ---------- */
async function outbox() { return (await db.getKV('outbox')) || {}; }
async function queue(store, id, data) {
  if (!user) return;                            // niet ingelogd: niets te synchroniseren
  const box = await outbox();
  box[`${store}/${id}`] = { store, id, data, deleted: data == null, ts: Date.now() };
  await db.setKV('outbox', box);
  clearTimeout(timer); timer = setTimeout(sync, 2000);   // kort wachten, dan in één keer versturen
}
// Bij de eerste keer inloggen op een toestel: alles wat lokaal staat naar de outbox.
async function queueEverything() {
  const box = await outbox(), ts = Date.now();
  for (const s of STORES) for (const r of await db.all(s)) box[`${s}/${r.id}`] = { store: s, id: r.id, data: r, deleted: false, ts };
  for (const k of db.SYNCED_KV) { const v = await db.getKV(k); if (v != null) box[`kv/${k}`] = { store: 'kv', id: k, data: v, deleted: false, ts }; }
  await db.setKV('outbox', box);
}

/* ---------- de sync zelf ---------- */
export async function sync() {
  if (busy || !user || !navigator.onLine) return;
  busy = true; setStatus('bezig');
  try {
    const sb = getClient();
    // PUSH
    let box = await outbox();
    const items = Object.entries(box);
    for (let i = 0; i < items.length; i += BATCH) {
      const part = items.slice(i, i + BATCH);
      const rows = part.map(([, v]) => ({ user_id: user.id, env: ENV, store: v.store, id: v.id, data: v.deleted ? null : v.data, deleted: v.deleted, client_ts: v.ts }));
      const { error } = await sb.from('records').upsert(rows, { onConflict: 'user_id,env,store,id' });
      if (error) throw error;
      // Alleen weghalen wat intussen niet opnieuw gewijzigd is.
      box = await outbox();
      for (const [k, v] of part) if (box[k]?.ts === v.ts) delete box[k];
      await db.setKV('outbox', box);
    }
    // PULL
    let cursor = (await db.getKV('syncCursor')) || '1970-01-01T00:00:00Z';
    let changes = 0;
    for (;;) {
      const { data, error } = await sb.from('records').select('store,id,data,deleted,client_ts,server_at')
        .eq('env', ENV).gt('server_at', cursor).order('server_at').limit(1000);
      if (error) throw error;
      const pending = await outbox();
      for (const r of data) {
        if (pending[`${r.store}/${r.id}`]?.ts > r.client_ts) continue;   // lokaal is nieuwer
        if (r.store === 'kv') {
          if (!db.SYNCED_KV.includes(r.id)) continue;
          if (r.deleted) await db.removeKV(r.id); else await db.setKV(r.id, r.data, { silent: true });
        } else if (STORES.includes(r.store)) {
          if (r.deleted) await db.remove(r.store, r.id, { silent: true });
          else if (r.data && typeof r.data === 'object') await db.put(r.store, { ...r.data, id: r.id }, { silent: true });
        }
        changes++;
        cursor = r.server_at;
      }
      await db.setKV('syncCursor', cursor);
      if (data.length < 1000) break;
    }
    state.lastSync = Date.now();
    await db.setKV('lastSync', state.lastSync);
    setStatus('ok');
    if (changes) listeners.data();
  } catch (err) {
    setStatus('fout', err.message || String(err));
  } finally {
    busy = false;
  }
}

/* ---------- inloggen ---------- */
// Foutmeldingen van Supabase in begrijpelijk Nederlands.
function nlError(error) {
  const code = error.code || '', msg = error.message || '';
  if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) return 'Je e-mailadres is nog niet bevestigd. Klik eerst op de link in de mail van Supabase (kijk ook bij spam) en log daarna in.';
  if (code === 'invalid_credentials' || /Invalid login credentials/i.test(msg)) return 'E-mail of wachtwoord klopt niet.';
  if (/rate limit exceeded/i.test(msg)) return 'Supabase verstuurt maar enkele mails per uur en die limiet is bereikt. Log in met je wachtwoord, of probeer het over een uur opnieuw.';
  if (code === 'over_email_send_rate_limit' || error.status === 429) return 'Even geduld: er is net al een mail verstuurd. Probeer het binnen een minuut opnieuw, of kijk eerst in je mailbox.';
  if (code === 'user_already_exists' || /already registered/i.test(msg)) return 'Er bestaat al een account met dit e-mailadres. Tik op Inloggen.';
  if (code === 'weak_password' || /password/i.test(msg)) return 'Kies een sterker wachtwoord (minstens 6 tekens).';
  if (/fetch|network/i.test(msg)) return 'Geen verbinding met de server. Controleer je internet.';
  return msg;
}
async function afterLogin(u) {
  user = u;
  setStatus('bezig');
  // Ander account dan vorige keer op dit toestel (of eerste keer)? Dan alles opnieuw uitwisselen.
  if ((await db.getKV('syncUser')) !== u.id) {
    await db.setKV('syncUser', u.id);
    await db.setKV('syncCursor', null);
    await queueEverything();
  }
  await sync();
}

// Inloggen zonder wachtwoord: Supabase mailt een inloglink.
// Bestaat er nog geen account voor dit e-mailadres, dan wordt het meteen aangemaakt.
export async function sendLoginEmail(email) {
  const sb = getClient(); if (!sb) throw new Error('Synchronisatie is niet beschikbaar (bibliotheek niet geladen).');
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } });
  if (error) throw new Error(nlError(error));
}
// Inloggen met e-mail en wachtwoord (geen mail nodig).
export async function loginWithPassword(email, password) {
  const sb = getClient(); if (!sb) throw new Error('Synchronisatie is niet beschikbaar.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(nlError(error));
  await afterLogin(data.user);
}
// Wachtwoord instellen of wijzigen terwijl je ingelogd bent (ook geen mail nodig).
export async function setPassword(password) {
  const { error } = await getClient().auth.updateUser({ password });
  if (error) throw new Error(/different from the old/i.test(error.message) ? 'Dit is al je wachtwoord.' : nlError(error));
}

export async function logout() {
  await getClient()?.auth.signOut();
  user = null;
  setStatus('uit');
}

export const currentUser = () => user;

// Opstarten: luisteraars koppelen en een bestaande sessie hervatten.
export async function start({ onStatus, onData }) {
  listeners = { status: onStatus || (() => {}), data: onData || (() => {}) };
  db.onChange((store, id, data) => queue(store, id, data));
  state.lastSync = await db.getKV('lastSync');
  const sb = getClient();
  if (!sb) { setStatus('uit'); return; }
  // Ingelogd via de link in de mail (ook in een ander tabblad)? Dan meteen starten.
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' && session?.user && user?.id !== session.user.id) setTimeout(() => afterLogin(session.user), 0);
  });
  const { data } = await sb.auth.getSession();
  if (data.session?.user) { if (user?.id !== data.session.user.id) await afterLogin(data.session.user); }
  else setStatus('uit');
  // Opnieuw synchroniseren als het internet terugkomt, als je de app opnieuw opent, en elke minuut.
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);
}
