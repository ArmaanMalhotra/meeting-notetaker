// The page behind a shared link (shared.html). Nothing is stored until "Save to my notes" is pressed.
import { alreadySaved, asMeeting, dayOf, noteElements, unpackLink } from "./sharelink.js";
import * as store from "./store.js";

const $ = (id) => document.getElementById(id);

async function open() {
  let note = null;
  try { note = await unpackLink(location.hash.replace(/^#/, "")); } catch { /* shown below */ }
  $("shared-save").hidden = $("shared-from").hidden = !note;
  $("shared-body").replaceChildren(...(note ? noteElements(note) : []));
  $("shared-title").textContent = note ? note.title : "This link doesn't hold a note";
  $("shared-day").textContent = note ? dayOf(note) : typeof DecompressionStream === "undefined" ? "This browser is too old to open it. Try a newer one, or ask for the note as a file." : "It may have been cut off when it was sent. Ask for it again, or for the note as a file.";
  document.title = `${note ? note.title : "Shared note"} · Meeting Notetaker`;
  const mine = note && alreadySaved(note, store.loadMeetings());
  $("shared-save").textContent = mine ? "Open my copy" : "Save to my notes"; if (mine) $("shared-day").textContent += " · You already have this";
  $("shared-save").onclick = () => {
    const had = alreadySaved(note, store.loadMeetings()); if (had) { location.href = `./#note=${had.id}`; return; }
    const m = asMeeting(note);
    if (!store.upsertMeeting(m)) { $("shared-day").textContent = "Couldn't save: this browser's storage is full or switched off."; return; }
    location.href = `./#note=${m.id}`;
  };
  document.body.dataset.ready = "1";
}
window.addEventListener("hashchange", open);
open();
