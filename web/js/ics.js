// Read calendar invites (.ics files from Google Calendar, Outlook, Apple Calendar) without any library.
// We only keep what helps notes: title, time, place, attendee *names* (never emails), and an agenda
// pulled from the description with video-call boilerplate stripped out.

/** Undo RFC 5545 line folding: a line starting with a space or tab continues the previous one. */
function unfold(text) {
  return text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "");
}

/** Decode TEXT escapes: \n, \, , \; and \\. */
const unescapeText = (v) => v.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));

/** Split "NAME;P1=a;P2="b;c":value" into {name, params, value}. Quoted params may contain ; and :. */
function parseLine(line) {
  let i = 0, inQ = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ":" && !inQ) break;
  }
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]|"[^"]*")+/g) || [""];
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: parts[0].toUpperCase(), params, value };
}

// Outlook writes Windows' own names for time zones.
const WINDOWS_ZONES = new Map(Object.entries({
  "Eastern": "America/New_York", "Central": "America/Chicago", "Mountain": "America/Denver", "US Mountain": "America/Phoenix", "Pacific": "America/Los_Angeles", "Alaskan": "America/Anchorage", "Hawaiian": "Pacific/Honolulu", "Atlantic": "America/Halifax", "Newfoundland": "America/St_Johns",
  "E. South America": "America/Sao_Paulo", "Argentina": "America/Argentina/Buenos_Aires", "SA Pacific": "America/Bogota", "Central (Mexico)": "America/Mexico_City", "GMT": "Europe/London", "Greenwich": "Atlantic/Reykjavik", "W. Europe": "Europe/Berlin", "Romance": "Europe/Paris", "Central Europe": "Europe/Budapest", "Central European": "Europe/Warsaw",
  "E. Europe": "Europe/Chisinau", "FLE": "Europe/Kyiv", "GTB": "Europe/Bucharest", "Turkey": "Europe/Istanbul", "Israel": "Asia/Jerusalem", "Russian": "Europe/Moscow", "South Africa": "Africa/Johannesburg", "Egypt": "Africa/Cairo", "W. Central Africa": "Africa/Lagos", "E. Africa": "Africa/Nairobi",
  "Arab": "Asia/Riyadh", "Arabian": "Asia/Dubai", "Iran": "Asia/Tehran", "Pakistan": "Asia/Karachi", "India": "Asia/Kolkata", "Sri Lanka": "Asia/Colombo", "Nepal": "Asia/Kathmandu", "Bangladesh": "Asia/Dhaka", "SE Asia": "Asia/Bangkok", "China": "Asia/Shanghai", "Singapore": "Asia/Singapore", "Taipei": "Asia/Taipei", "Tokyo": "Asia/Tokyo", "Korea": "Asia/Seoul",
  "W. Australia": "Australia/Perth", "Cen. Australia": "Australia/Adelaide", "AUS Central": "Australia/Darwin", "E. Australia": "Australia/Brisbane", "AUS Eastern": "Australia/Sydney", "Tasmania": "Australia/Hobart", "New Zealand": "Pacific/Auckland",
}));
/** A TZID as a zone name the browser knows, or null. Some programs put a path in front: "/example.org/Europe/Paris". */
export function zoneName(tzid) {
  const id = (tzid || "").trim();
  if (!id) return null;
  for (const name of [WINDOWS_ZONES.get(id.replace(/ Standard Time( \(Mexico\))?$/, "$1")), id === "UTC" ? "UTC" : id.match(/(?:[A-Za-z_]+\/){1,2}[A-Za-z0-9_+-]+$/)?.[0]]) {
    if (!name) continue;
    try { new Intl.DateTimeFormat("en", { timeZone: name }); return name; } catch { /* not one it knows */ }
  }
  return null;
}
/** The moment when the clocks in `zone` show this wall-clock time (given as if it were UTC). */
function fromZone(wall, zone) {
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const offset = (t) => { const p = Object.fromEntries(clock.formatToParts(t).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t; };
  const first = wall - offset(wall);
  return wall - offset(first);                               // once more, for the days around a clock change
}

/**
 * "20261222T150000Z" → UTC; "20261222T100000" → that time in `zone` (a TZID), or local time when there's none;
 * "20261222" (VALUE=DATE) → local midnight. Returns epoch ms, or null if unreadable.
 */
export function parseIcsDate(v, zone = "") {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec((v || "").trim());
  if (!m) return null;
  const [, y, mo, d, hh = "0", mi = "0", ss = "0", z] = m;
  const args = [+y, +mo - 1, +d, +hh, +mi, +ss];
  const known = !z && hh !== undefined && v.includes("T") ? zoneName(zone) : null;
  const t = z ? Date.UTC(...args) : known ? fromZone(Date.UTC(...args), known) : new Date(...args).getTime();
  return Number.isFinite(t) ? t : null;
}

const titleCase = (s) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** A readable name for an ATTENDEE/ORGANIZER: the CN if given, else the email's local part ("priya.sharma" → "Priya Sharma"). */
export function personName(params, value) {
  const cn = (params.CN || "").trim();
  if (cn && !cn.includes("@")) return cn;
  const email = (cn || value.replace(/^mailto:/i, "")).trim();
  const local = email.split("@")[0] || "";
  const name = titleCase(local.replace(/[._+-]+/g, " ").replace(/\d+/g, "").trim());
  return name || null;
}

// Lines in invite descriptions that are joining instructions, not agenda.
const BOILERPLATE = [
  /https?:\/\/|www\./i, /\bmeeting id\b/i, /\bpass ?code\b/i, /\bpassword\b/i, /\bdial[- ]?in\b|\bdial by\b|\bone tap mobile\b/i,
  /\bjoin (zoom|with|by|the|microsoft|google|on)\b/i, /^join\b.*\bmeeting\b/i, /microsoft teams/i, /google meet/i, /\bzoom\b.*\bmeeting\b/i,
  /^\+?[\d\s().,#*-]{7,}$/, /^[-_=~:.*·•─━\s]+$/, /\bconference id\b/i, /\bpin:?\s*\d/i, /invitation from google calendar/i,
  /\bforwarding this invitation\b/i, /\blearn more\b/i, /\bmeeting options\b/i, /^(reply|rsvp)\b/i, /do not edit this section/i,
  /^<[^>]+>$/,
];

/** Turn a free-text description into a short agenda (at most 12 bullets), or [] if it's only boilerplate. */
export function agendaFrom(description) {
  if (!description) return [];
  const text = description.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]+>/g, "");
  const out = [];
  for (let line of text.split("\n")) {
    line = line.replace(/^\s*(?:[-*•·▪◦]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim();
    if (!line || line.length > 200 || BOILERPLATE.some((re) => re.test(line))) continue;
    if (/^agenda:?$/i.test(line)) continue;
    if (!out.includes(line)) out.push(line);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Parse .ics text into events: [{uid, title, start, end, allDay, location, attendees, organizer, agenda, repeats}].
 * Cancelled events, declined attendees, and rooms/resources are left out. Sorted by start time.
 */
export function parseIcs(text) {
  const events = [];
  let ev = null, depth = 0;
  for (const raw of unfold(String(text || "")).split("\n")) {
    if (!raw.trim()) continue;
    const { name, params, value } = parseLine(raw);
    if (name === "BEGIN" && value.toUpperCase() === "VEVENT") { ev = { attendees: [], description: "" }; depth = 0; continue; }
    if (!ev) continue;
    if (name === "BEGIN") { depth++; continue; }           // VALARM etc. inside the event
    if (name === "END" && value.toUpperCase() !== "VEVENT") { depth--; continue; }
    if (name === "END") { events.push(ev); ev = null; continue; }
    if (depth > 0) continue;
    switch (name) {
      case "UID": ev.uid = value.trim(); break;
      case "SUMMARY": ev.title = unescapeText(value).trim(); break;
      case "DESCRIPTION": ev.description = unescapeText(value); break;
      case "LOCATION": ev.location = unescapeText(value).trim(); break;
      case "DTSTART": ev.start = parseIcsDate(value, params.TZID); ev.zone = params.TZID && !/Z$/.test(value.trim()) && !zoneName(params.TZID) ? params.TZID : ""; ev.allDay = params.VALUE === "DATE" || /^\d{8}$/.test(value.trim()); break;
      case "DTEND": ev.end = parseIcsDate(value, params.TZID); break;
      case "STATUS": ev.cancelled = /CANCELLED/i.test(value); break;
      case "RRULE": ev.repeats = true; break;
      case "RECURRENCE-ID": ev.recurrenceId = value.trim(); break;
      case "ORGANIZER": ev.organizer = personName(params, value); break;
      case "ATTENDEE": {
        if (/^(ROOM|RESOURCE)$/i.test(params.CUTYPE || "") || /DECLINED/i.test(params.PARTSTAT || "") || /NON-PARTICIPANT/i.test(params.ROLE || "")) break;
        const n = personName(params, value);
        if (n) ev.attendees.push(n);
        break;
      }
    }
  }
  return events
    .filter((e) => !e.cancelled && (e.title || e.start))
    .map((e) => {
      const names = e.organizer ? [e.organizer, ...e.attendees] : [...e.attendees];   // organizer first
      const seen = new Set();
      const attendees = names.filter((n) => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      return { uid: e.uid || "", title: (e.title || "Untitled event").slice(0, 120), start: e.start ?? null, end: e.end ?? null, allDay: !!e.allDay, ...(e.zone && !e.allDay ? { zone: e.zone.slice(0, 60) } : {}),      // a time zone we don't know: shown next to the time
        location: e.location || "", attendees, organizer: e.organizer || "", agenda: agendaFrom(e.description), repeats: !!e.repeats };
    })
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));
}

/** Events in the order you'd most likely want them: today and the coming days first, then the most recent past. */
export function rankEvents(events, now = Date.now()) {
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const upcoming = events.filter((e) => e.start != null && e.start >= dayStart.getTime()).sort((a, b) => a.start - b.start);
  const past = events.filter((e) => e.start != null && e.start < dayStart.getTime()).sort((a, b) => b.start - a.start);
  return [...upcoming, ...past, ...events.filter((e) => e.start == null)];
}

/** The notes to start with: the agenda as a "## Agenda" list (the AI reports what was covered and what wasn't). */
export function agendaNotes(ev) {
  return ev.agenda.length ? ["## Agenda", ...ev.agenda.map((a) => `- ${a}`), ""].join("\n") : "";
}
