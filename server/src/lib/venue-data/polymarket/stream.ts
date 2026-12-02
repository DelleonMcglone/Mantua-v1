/**
 * Task 012 (D-164) — the Polymarket market-channel websocket client.
 * `wss://ws-subscriptions-clob.polymarket.com/ws/market`, public, no auth.
 *
 *  - On open: subscribe to the tokens with `custom_feature_enabled` (adds
 *    `best_bid_ask` and `market_resolved`), and send `PING` every 10 s as
 *    the venue requires.
 *  - Silence for 30 s (no frame, not even `PONG`) means a half-open
 *    connection: the socket is closed, which triggers a reconnect.
 *  - On any close: a `disconnected` notice (the caller marks every book for
 *    resync), then a reconnect after 1 s, 2 s, 4 s … capped at 30 s, with
 *    jitter; a successful open resets the backoff.
 * Uses Node 22's built-in WebSocket in production: no new dependency.
 */

import type { StreamHandle, StreamNotice, VenueEvent } from "../adapter.ts";
import { parseMarketFrame } from "./ws-frame.ts";

export const MARKET_WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
export const PING_MS = 10_000;
export const SILENCE_MS = 30_000;
export const MAX_RECONNECT_MS = 30_000;

/** The slice of a websocket the client uses. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((data: string) => void) | null;
  onclose: ((reason: string) => void) | null;
}

export interface StreamDeps {
  connect(url: string): SocketLike;
  now(): number;
  /** [0, 1): jitter source. */
  random(): number;
  setTimer(fn: () => void, ms: number, repeat: boolean): number;
  clearTimer(handle: number): void;
}

/**
 * Follow these tokens until closed.
 * @param deps socket factory, clock, timers (injected; tests use fakes)
 * @param contractIds CLOB token ids
 * @param onEvent every normalized event
 * @param onNotice connected / disconnected / malformed
 * @returns a handle whose close() stops the stream for good
 */
export function polymarketStream(
  deps: StreamDeps,
  contractIds: readonly string[],
  onEvent: (e: VenueEvent) => void,
  onNotice: (n: StreamNotice) => void,
): StreamHandle {
  let stopped = false;
  let attempt = 0;
  let socket: SocketLike | null = null;
  const timers: { ping: number | null; silence: number | null; retry: number | null } = {
    ping: null,
    silence: null,
    retry: null,
  };
  const clear = (k: keyof typeof timers) => {
    const h = timers[k];
    if (h !== null) deps.clearTimer(h);
    timers[k] = null;
  };
  const armSilence = (s: SocketLike) => {
    clear("silence");
    timers.silence = deps.setTimer(
      () => {
        s.close();
      },
      SILENCE_MS,
      false,
    );
  };
  const open = () => {
    const s = deps.connect(MARKET_WS_URL);
    socket = s;
    armSilence(s);
    s.onopen = () => {
      attempt = 0;
      onNotice({ type: "connected", at: deps.now() });
      s.send(
        JSON.stringify({ assets_ids: contractIds, type: "market", custom_feature_enabled: true }),
      );
      clear("ping");
      timers.ping = deps.setTimer(
        () => {
          s.send("PING");
        },
        PING_MS,
        true,
      );
      armSilence(s);
    };
    s.onmessage = (data) => {
      armSilence(s);
      const f = parseMarketFrame(data, deps.now());
      for (const d of f.malformed) onNotice({ type: "malformed", at: deps.now(), detail: d });
      for (const e of f.events) onEvent(e);
    };
    s.onclose = (reason) => {
      clear("ping");
      clear("silence");
      if (socket !== s) return;
      socket = null;
      onNotice({ type: "disconnected", at: deps.now(), reason });
      if (stopped) return;
      const wait = Math.min(1000 * 2 ** attempt, MAX_RECONNECT_MS) * (0.5 + deps.random() / 2);
      attempt += 1;
      timers.retry = deps.setTimer(open, wait, false);
    };
  };
  open();
  return {
    close() {
      stopped = true;
      clear("retry");
      socket?.close();
    },
  };
}
