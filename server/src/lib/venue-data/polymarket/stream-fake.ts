/**
 * Task 012 — test-only fakes for the stream client: a socket the test
 * drives by hand and a clock whose timers run only when advanced. Imported
 * by `stream.test.ts`; never by production code.
 */

import type { SocketLike, StreamDeps } from "./stream.ts";

export class FakeSocket implements SocketLike {
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((data: string) => void) | null = null;
  onclose: ((reason: string) => void) | null = null;
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.onclose?.("closed by client");
  }
}

export function harness() {
  let t = 0;
  let id = 0;
  const timers = new Map<number, { at: number; every: number | null; fn: () => void }>();
  const sockets: FakeSocket[] = [];
  const deps: StreamDeps = {
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    now: () => t,
    random: () => 1,
    setTimer: (fn, ms, repeat) => {
      timers.set(++id, { at: t + ms, every: repeat ? ms : null, fn });
      return id;
    },
    clearTimer: (h) => timers.delete(h),
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()]
        .filter(([, x]) => x.at <= end)
        .sort((a, b) => a[1].at - b[1].at)
        .at(0);
      if (!due) break;
      const [h, x] = due;
      t = x.at;
      if (x.every === null) timers.delete(h);
      else x.at += x.every;
      x.fn();
    }
    t = end;
  };
  return { deps, sockets, advance };
}
