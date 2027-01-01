// Local-only storage: meetings in localStorage, audio blobs in IndexedDB, settings + keys in
// localStorage (keys only if "remember" is on, otherwise sessionStorage). Nothing leaves the browser.

import { mergeMeetings, repairMeeting } from "./keep.js";

export const MEETINGS = "mn.meetings.v1";
const DAMAGED = "mn.meetings.damaged";                       // the stored text as it was, before anything damaged in it was mended
const SETTINGS = "mn.settings.v1";
const KEYS = "mn.keys.v1";

/** Every saved note. One that is damaged is mended or left out; it never stops the others from showing. */
export function loadMeetings() {
  let raw, list;
  try { raw = localStorage.getItem(MEETINGS); list = JSON.parse(raw || "[]"); } catch { list = null; }
  if (!Array.isArray(list)) { setAside(raw); return []; }
  const read = list.map((m) => repairMeeting(m));
  if (read.some((r) => r.mended)) setAside(raw);
  return read.map((r) => r.meeting).filter(Boolean);
}
let asideAlready = null;
/** Keep the stored text as it was: saving is about to replace it with the mended notes. */
function setAside(raw) {
  if (!raw || raw === asideAlready) return;
  asideAlready = raw;
  try { if (!(localStorage.getItem(DAMAGED) || "").includes(raw)) localStorage.setItem(DAMAGED, `${localStorage.getItem(DAMAGED) || ""}${raw}\n`); } catch { /* no room for a copy */ }
}
/** What was set aside, for the backup file. */
export function damagedText() { try { return localStorage.getItem(DAMAGED) || ""; } catch { return ""; } }

/** Part of a note was deleted for good: its old text leaves the copy that was set aside too. Returns what was there before, for Undo. */
export function forgetInDamaged(id, texts) {
  const before = damagedText(); if (!before) return before;
  const after = before.split("\n").filter(Boolean).map((raw) => {
    try { const list = JSON.parse(raw); if (Array.isArray(list)) { const rest = list.filter((m) => m?.id !== id); return rest.length ? JSON.stringify(rest) : ""; } } catch { /* not readable: take the words out of it */ }
    return texts.filter((t) => t.trim().length > 1).sort((a, b) => b.length - a.length).reduce((s, t) => s.split(JSON.stringify(t).slice(1, -1)).join("[deleted]").split(t).join("[deleted]"), raw);
  }).filter(Boolean);
  asideAlready = null;
  putDamaged(after.length ? `${after.join("\n")}\n` : "");
  return before;
}
/** Lines deleted from My notes leave the copy that was set aside as well; the rest of it stays. */
export function forgetLinesInDamaged(id, gone) {
  const before = damagedText(), lost = new Set(gone.map((l) => l.trim()).filter(Boolean)); if (!before || !lost.size) return;
  const long = [...lost].filter((l) => l.length > 7).sort((a, b) => b.length - a.length), clean = (v) => (typeof v === "string" ? long.reduce((s, l) => s.split(l).join(""), v.split("\n").filter((l) => !lost.has(l.trim())).join("\n")) : Array.isArray(v) ? v.map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "from" || !v.lines).map(([k, x]) => [k, clean(x)])) : v);
  const after = before.split("\n").filter(Boolean).map((raw) => {
    try { const list = JSON.parse(raw); if (Array.isArray(list)) return JSON.stringify(list.map((m) => (m?.id === id ? clean(m) : m))); } catch { /* not readable: take the words out of it */ }
    return long.reduce((s, l) => s.split(JSON.stringify(l).slice(1, -1)).join("").split(l).join(""), raw);
  }).join("\n") + "\n";
  if (after !== before) { asideAlready = null; putDamaged(after); }
}
export function putDamaged(text) { try { if (text) localStorage.setItem(DAMAGED, text); else localStorage.removeItem(DAMAGED); } catch { /* no room */ } }

export function saveMeetings(list) {
  try { localStorage.setItem(MEETINGS, JSON.stringify(list)); return true; }
  catch { return false; } // quota: caller shows a warning
}

/** Is there room for a few more notes? */
export function hasRoom(chars = 200000) { try { localStorage.setItem("mn.room", "x".repeat(chars)); return true; } catch { return false; } finally { localStorage.removeItem("mn.room"); } }

export function upsertMeeting(m) {
  const list = loadMeetings().filter((x) => x.id !== m.id);
  list.unshift({ ...m, updatedAt: Date.now() });
  return saveMeetings(list);
}

// Each note as this tab last read or wrote it, so a save can tell what was changed here from what another tab changed.
/** Notes written by earlier versions are cleaned as they're read (keep.js); this writes them back that way, once. */
export function cleanOld() { if (/"from":"\d+\|(?!~[0-9a-z]+")/.test(localStorage.getItem(MEETINGS) || "")) saveMeetings(loadMeetings()); }

const lastSeen = new Map();
/** Remember the stored state of a note that was just opened. */
export function opened(m) { lastSeen.set(m.id, JSON.stringify(m)); }
/** Was this note saved or opened here before, and is it gone now? */
export const forgotten = (id) => lastSeen.has(id) && !isSaved(id);
export const isSaved = (id) => loadMeetings().some((m) => m.id === id);

/** Put another tab's changes into this note (in place). Returns true when something in it changed. */
export function catchUpWith(m, stored = loadMeetings().find((x) => x.id === m.id)) {
  if (!stored) return false;
  const seen = lastSeen.get(m.id);
  if (seen === JSON.stringify(stored)) return false;
  const base = seen ? JSON.parse(seen) : null;
  const next = mergeMeetings(base, m, stored), before = JSON.stringify({ ...m, updatedAt: 0 });
  for (const k of Object.keys(m)) if (!(k in next)) delete m[k];
  Object.assign(m, next);
  opened(stored);
  return JSON.stringify({ ...m, updatedAt: 0 }) !== before;
}

/** Save an open note without undoing what another tab saved in it. `as` makes what is stored from what is open. Returns {ok, changed}: changed = it picked something up. */
export function saveOpen(m, as = (x) => x) {
  const list = loadMeetings(), changed = catchUpWith(m, list.find((x) => x.id === m.id));
  const mine = { ...as(m), updatedAt: Date.now() };
  if (!saveMeetings([mine, ...list.filter((x) => x.id !== m.id)])) return { ok: false, changed };
  m.updatedAt = mine.updatedAt; opened(mine);
  return { ok: true, changed };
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
 * Notes live only in this browser, so nudge for a backup once there are 3 notes and never was one, or when a week after
 * the last one any note has changed. The made-up examples don't count.
 */
export function backupStatus(meetings, lastBackupAt, now = Date.now()) {
  const changed = meetings.filter((m) => m.engine !== "sample" && (m.updatedAt || m.createdAt || 0) > (lastBackupAt || 0)).length;
  const days = lastBackupAt ? Math.floor((now - lastBackupAt) / 864e5) : null;
  return { changed, days, due: days == null ? changed >= 3 : changed >= 1 && days >= 7 };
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
export const GLOBAL_CHAT = "mn.allchat.v1";
export function loadGlobalChat() { try { const c = JSON.parse(localStorage.getItem(GLOBAL_CHAT) || "[]"); return Array.isArray(c) ? c.filter((x) => x && typeof x.text === "string") : []; } catch { return []; } }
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
