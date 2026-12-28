// db.js — de opslag van de app.
// We gebruiken IndexedDB: een kleine database die in je browser op je gsm zelf zit.
// Alles blijft dus op je toestel, ook zonder internet. Maak af en toe een backup (Schema > Gegevens).
//
// "Stores" zijn als tabellen:
//   sessions  = je trainingen
//   body      = lichaamsgewicht en metingen (één record per datum)
//   activity  = stappen en cardio
//   kv        = losse instellingen (key -> value), bv. je schema en je half ingevulde training

// Staging (de testversie op /staging/) krijgt een eigen database,
// zodat testen nooit aan je echte trainingen komt. Beide versies draaien namelijk
// op hetzelfde domein, en een browser deelt de opslag per domein.
export const IS_STAGING = location.pathname.includes('/staging/');
const NAME = IS_STAGING ? 'trainingsapp-staging' : 'trainingsapp';
const VERSION = 1;
const STORES = ['sessions', 'body', 'activity'];
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    // Draait alleen de eerste keer (of bij een nieuwe VERSION): hier maken we de tabellen aan.
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Hulpfunctie: voert één actie uit in een "transactie" en geeft het resultaat terug als Promise.
function run(store, mode, action) {
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

// Elke wijziging meldt zich bij de synchronisatie (sync.js), behalve als ze
// zelf van de server komt ({ silent: true }), anders zou ze eindeloos heen en weer gaan.
// Alleen deze instellingen worden gesynchroniseerd; de rest (half ingevulde training, backup-datum) blijft lokaal.
export const SYNCED_KV = ['plan', 'goal'];
let changeListener = null;
export const onChange = fn => { changeListener = fn; };
const changed = (store, id, data) => changeListener?.(store, id, data);

export const all = store => run(store, 'readonly', s => s.getAll());
export const get = (store, id) => run(store, 'readonly', s => s.get(id));
export async function put(store, record, { silent = false } = {}) {
  await run(store, 'readwrite', s => s.put(record));
  if (!silent) changed(store, record.id, record);
}
export async function remove(store, id, { silent = false } = {}) {
  await run(store, 'readwrite', s => s.delete(id));
  if (!silent) changed(store, id, null);
}
export const getKV = key => run('kv', 'readonly', s => s.get(key));
export async function setKV(key, value, { silent = false } = {}) {
  await run('kv', 'readwrite', s => s.put(value, key));
  if (!silent && SYNCED_KV.includes(key)) changed('kv', key, value);
}
export const removeKV = key => run('kv', 'readwrite', s => s.delete(key));

// Vraag de browser om onze gegevens niet zomaar op te ruimen als de gsm weinig plaats heeft.
export async function askPersistent() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}

// Alles in één JSON-object, voor een backup.
export async function exportAll() {
  const out = { app: 'trainingsapp', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  out.plan = await getKV('plan');
  return out;
}

// Een backup terugzetten. Bestaande records met hetzelfde id worden overschreven, de rest blijft.
export async function importAll(data, { withPlan = true } = {}) {
  if (!data || data.app !== 'trainingsapp') throw new Error('Dit is geen backup van de trainingsapp.');
  let count = 0;
  for (const s of STORES) {
    for (const rec of data[s] || []) {
      if (rec && typeof rec.id === 'string') { await put(s, rec); count++; }
    }
  }
  if (withPlan && data.plan && Array.isArray(data.plan.days)) await setKV('plan', data.plan);
  return count;
}
