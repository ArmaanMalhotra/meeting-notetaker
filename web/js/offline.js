// Used by the workers that run third-party code on something private: once their model is there, they can't reach anything.
/** Switch off every way this worker could send something. It can't be undone. */
export function goOffline(scope = self) {
  const no = function () { throw new Error("This worker is offline."); };      // a plain function, so `new WebSocket()` says so too
  for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts", "BroadcastChannel", "Worker"]) {
    if (k in scope) Object.defineProperty(scope, k, { value: no, writable: false, configurable: false });
  }
}
