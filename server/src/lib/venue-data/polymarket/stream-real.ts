/**
 * Task 012 (D-164) — the stream client's production dependencies: Node
 * 22's built-in WebSocket (no new dependency) and real timers.
 */

import type { SocketLike, StreamDeps } from "./stream.ts";

/**
 * Production dependencies: Node 22's global WebSocket and real timers.
 */
export const realStreamDeps = (): StreamDeps => ({
  connect(url) {
    const ws = new WebSocket(url);
    const s: SocketLike = {
      send: (d) => {
        ws.send(d);
      },
      close: () => {
        ws.close();
      },
      onopen: null,
      onmessage: null,
      onclose: null,
    };
    ws.onopen = () => s.onopen?.();
    ws.onmessage = (ev) => s.onmessage?.(typeof ev.data === "string" ? ev.data : "");
    ws.onclose = (ev) => s.onclose?.(ev.reason || `code ${String(ev.code)}`);
    ws.onerror = () => {
      ws.close();
    };
    return s;
  },
  now: () => Date.now(),
  random: () => Math.random(),
  setTimer: (fn, ms, repeat) => Number(repeat ? setInterval(fn, ms) : setTimeout(fn, ms)),
  clearTimer: (h) => {
    clearTimeout(h);
    clearInterval(h);
  },
});
