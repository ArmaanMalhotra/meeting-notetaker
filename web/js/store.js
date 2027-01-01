// Local-only storage: meetings in localStorage, audio blobs in IndexedDB, settings + keys in
// localStorage (keys only if "remember" is on, otherwise sessionStorage). Nothing leaves the browser.

const MEETINGS = "mn.meetings.v1";
const SETTINGS = "mn.settings.v1";
const KEYS = "mn.keys.v1";

export function loadMeetings() {
  try { return JSON.parse(localStorage.getItem(MEETINGS) || "[]"); } catch { return []; }
}

export function saveMeetings(list) {
  try { localStorage.setItem(MEETINGS, JSON.stringify(list)); return true; }
  catch { return false; } // quota: caller shows a warning
}

export function upsertMeeting(m) {
  const list = loadMeetings().filter((x) => x.id !== m.id);
  list.unshift({ ...m, updatedAt: Date.now() });
  return saveMeetings(list);
}

/** Change a saved meeting in place (keeps its position in the list). False if it's gone or storage is full. */
export function patchMeeting(id, fn) {
  const list = loadMeetings();
  const m = list.find((x) => x.id === id);
  if (!m) return false;
  fn(m); m.updatedAt = Date.now();
  return saveMeetings(list);
}

/**
 * Notes live only in this browser, so nudge for a backup when at least 3 saved meetings changed since the last
 * one and it's been a week (or there has never been one).
 */
export function backupStatus(meetings, lastBackupAt, now = Date.now()) {
  const changed = meetings.filter((m) => (m.updatedAt || m.createdAt || 0) > (lastBackupAt || 0)).length;
  const days = lastBackupAt ? Math.floor((now - lastBackupAt) / 864e5) : null;
  return { changed, days, due: changed >= 3 && (days == null || days >= 7) };
}

/** Deletes a note and its audio. Returns a function that puts both back where they were (until the page closes). */
export function deleteMeeting(id) {
  const list = loadMeetings(), at = list.findIndex((x) => x.id === id), m = list[at];
  saveMeetings(list.filter((x) => x.id !== id));
  const sound = loadAudio(id).catch(() => null).then(async (a) => { await deleteAudio(id).catch(() => {}); return a; });
  return async () => {
    if (!m) return false;
    const now = loadMeetings().filter((x) => x.id !== id);
    now.splice(Math.min(at, now.length), 0, m);
    if (!saveMeetings(now)) return false;
    const a = await sound;
    if (a) await saveAudio(id, a);
    return true;
  };
}

// The user's own saved prompts ("recipes"), shown next to the built-in ones in Ask.
const RECIPES = "mn.recipes.v1";
export function loadRecipes() {
  try { const r = JSON.parse(localStorage.getItem(RECIPES) || "[]"); return Array.isArray(r) ? r.filter((x) => x && x.id && x.label && x.prompt) : []; } catch { return []; }
}
export function saveRecipes(list) { try { localStorage.setItem(RECIPES, JSON.stringify(list)); return true; } catch { return false; } }

// Chat for "Ask → All meetings" (not tied to one meeting).
const GLOBAL_CHAT = "mn.allchat.v1";
export function loadGlobalChat() { try { return JSON.parse(localStorage.getItem(GLOBAL_CHAT) || "[]"); } catch { return []; } }
export function saveGlobalChat(chat) { try { localStorage.setItem(GLOBAL_CHAT, JSON.stringify(chat.slice(-40))); } catch { /* quota: chat is optional */ } }

export const DEFAULT_SETTINGS = {
  v: 2, provider: "device", model: "instant", engine: "browser", language: "",
  template: "auto", rememberKeys: false, role: "", company: "", openaiSttModel: "gpt-4o-transcribe",
};

export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS) || "{}");
    // Before v2 the no-key choice was canned demo output. Notes are now really made on the device.
    if (!(s.v >= 2)) { if (s.provider === "mock") { delete s.provider; delete s.model; } s.v = 2; }
    return { ...DEFAULT_SETTINGS, ...s };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(s) { localStorage.setItem(SETTINGS, JSON.stringify(s)); }

/** Keys live in sessionStorage (gone when the tab closes) unless the user ticks "remember on this device". */
export function loadKeys() {
  try { return JSON.parse(localStorage.getItem(KEYS) || sessionStorage.getItem(KEYS) || "{}"); } catch { return {}; }
}

export function saveKeys(keys, remember) {
  const v = JSON.stringify(keys);
  if (remember) { localStorage.setItem(KEYS, v); sessionStorage.removeItem(KEYS); }
  else { sessionStorage.setItem(KEYS, v); localStorage.removeItem(KEYS); }
}

export function forgetKeys() { localStorage.removeItem(KEYS); sessionStorage.removeItem(KEYS); }

// ---------- audio (IndexedDB) ----------

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("Browser storage isn't responding.")), ms));

// Some browsers/modes never answer (or block storage); give up instead of hanging the app.
function db() {
  const p = openDb();
  // If the open finishes after we gave up, close it so it can't block later opens.
  return Promise.race([p, timeout(4000)]).catch((e) => { p.then((d) => d.close(), () => {}); throw e; });
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("mn-audio", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("audio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("Storage is busy in another tab."));
  });
}

async function tx(mode, fn) {
  const d = await db();
  const op = new Promise((resolve, reject) => {
    const t = d.transaction("audio", mode);
    const r = fn(t.objectStore("audio"));
    t.oncomplete = () => { d.close(); resolve(r?.result); };
    // An aborted transaction (e.g. storage full) fires onabort, not onerror; without this the promise never settles.
    t.onerror = t.onabort = () => { d.close(); reject(t.error || r?.error || new Error("Storage error")); };
  });
  // Writes of long recordings can be slow on phones. On timeout, close (it closes once pending work ends).
  return Promise.race([op, timeout(mode === "readwrite" ? 60000 : 10000)]).catch((e) => { try { d.close(); } catch { /* already closed */ } throw e; });
}

export const saveAudio = (id, blob) => tx("readwrite", (s) => s.put(blob, id));
export const loadAudio = (id) => tx("readonly", (s) => s.get(id));
export const deleteAudio = (id) => tx("readwrite", (s) => s.delete(id));
