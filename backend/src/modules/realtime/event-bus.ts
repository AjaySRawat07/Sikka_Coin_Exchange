import { EventEmitter } from "node:events";
import type { RealtimeEventMap } from "./realtime.types.js";

/**
 * In-memory typed pub/sub bus decoupling domain commits from WebSocket transport.
 * Designed with publish/subscribe semantics so Redis Pub/Sub can replace it later.
 */
export class RealtimeEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  publish<K extends keyof RealtimeEventMap>(event: K, payload: RealtimeEventMap[K]): void {
    const listeners = this.emitter.rawListeners(event) as Array<(arg: RealtimeEventMap[K]) => void>;
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch (error) {
        // Isolate subscriber failures so committed order/trade flows never fail post-commit
        console.error(`Realtime event listener failed for "${event}":`, error);
      }
    }
  }

  subscribe<K extends keyof RealtimeEventMap>(
    event: K,
    listener: (payload: RealtimeEventMap[K]) => void,
  ): () => void {
    this.emitter.on(event, listener);
    return () => {
      this.emitter.off(event, listener);
    };
  }

  removeAllListeners(): void {
    this.emitter.removeAllListeners();
  }
}

export const eventBus = new RealtimeEventBus();
