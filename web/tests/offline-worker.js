// For the test that a worker really can't reach the network after goOffline().
import { goOffline } from "../js/offline.js";
const ways = { fetch: () => fetch("tests.js"), XMLHttpRequest: () => new XMLHttpRequest(), WebSocket: () => new WebSocket("ws://127.0.0.1:9"), WebTransport: () => new WebTransport("https://127.0.0.1:9"), EventSource: () => new EventSource("tests.js"), importScripts: () => importScripts("tests.js"), BroadcastChannel: () => new BroadcastChannel("x"), Worker: () => new Worker("tests.js") };
let before = false, restored = false;
try { before = (await fetch("offline-worker.js")).ok; } catch { /* reported as false */ }
goOffline();
const open = [];
for (const [name, use] of Object.entries(ways)) { if (!(name in self)) continue; try { await use(); open.push(name); } catch (e) { if (!/offline/.test(e.message)) open.push(`${name}: ${e.message}`); } }
try { self.fetch = () => 1; } catch { /* read-only, as it should be */ }
try { Object.defineProperty(self, "fetch", { value: () => 1 }); } catch { /* same */ }
try { restored = fetch() === 1; } catch { /* still off */ }
self.postMessage({ before, open, restored });
