import { AsyncLocalStorage } from "node:async_hooks";
import { OverloadError } from "./errors";
import { recordOverload, setQueueDepth } from "./metrics";

type Waiter = {
  resolve: (release: () => void) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * Tracks which limiters the current async call chain already holds. A provider
 * operation may be wrapped once at the logical boundary and again at the HTTP
 * boundary; without this, the inner acquire can wait on the outer slot and
 * deadlock when the queue is busy.
 */
const heldLimiters = new AsyncLocalStorage<Set<BoundedLimiter>>();

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Bounded concurrency gate shared by every request. A full queue or an
 * exceeded wait rejects with OverloadError (503), so a surge cannot multiply
 * upstream calls or memory. Lazy `null` slots in the queue cannot happen.
 */
export class BoundedLimiter {
  private active = 0;
  private readonly waiters: Waiter[] = [];

  constructor(
    readonly name: string,
    readonly limit: number,
    readonly maxQueue: number,
    readonly maxWaitMs: number,
  ) {}

  /** Acquire a slot and return its release function. */
  acquire(): Promise<() => void> {
    // Nested work inside run() already owns a slot for this limiter.
    if (heldLimiters.getStore()?.has(this)) {
      return Promise.resolve(() => undefined);
    }

    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve(this.releaseOnce());
    }

    if (this.waiters.length >= this.maxQueue) {
      recordOverload(this.name);
      return Promise.reject(new OverloadError(`${this.name} queue full`));
    }

    setQueueDepth(this.name, this.waiters.length + 1);

    return new Promise<() => void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.remove(waiter);
        recordOverload(this.name);
        reject(new OverloadError(`${this.name} queue wait exceeded`));
      }, this.maxWaitMs);

      const waiter: Waiter = {
        resolve,
        reject,
        timer,
      };
      this.waiters.push(waiter);
    });
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (heldLimiters.getStore()?.has(this)) {
      return fn();
    }

    const release = await this.acquire();
    const held = new Set(heldLimiters.getStore() ?? []);
    held.add(this);
    try {
      return await heldLimiters.run(held, fn);
    } finally {
      release();
    }
  }

  private releaseOnce(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active = Math.max(0, this.active - 1);
      const next = this.waiters.shift();
      if (next) {
        clearTimeout(next.timer);
        this.active += 1;
        next.resolve(this.releaseOnce());
      }
      setQueueDepth(this.name, this.waiters.length);
    };
  }

  private remove(waiter: Waiter): void {
    const index = this.waiters.indexOf(waiter);
    if (index >= 0) this.waiters.splice(index, 1);
    setQueueDepth(this.name, this.waiters.length);
  }

  get pending(): number {
    return this.waiters.length;
  }
}

/** Global upstream/provider work budget. One slice for every provider. */
export const providerLimit = new BoundedLimiter(
  "provider",
  positiveInt(process.env.UPSTREAM_CONCURRENCY, 6),
  positiveInt(process.env.UPSTREAM_QUEUE_MAX, 100),
  positiveInt(process.env.UPSTREAM_QUEUE_WAIT_MS, 5_000),
);

/** Streaming media gets its own small budget; it must not starve JSON. */
export const streamLimit = new BoundedLimiter(
  "stream",
  positiveInt(process.env.STREAM_CONCURRENCY, 16),
  positiveInt(process.env.STREAM_QUEUE_MAX, 16),
  positiveInt(process.env.STREAM_QUEUE_WAIT_MS, 3_000),
);
