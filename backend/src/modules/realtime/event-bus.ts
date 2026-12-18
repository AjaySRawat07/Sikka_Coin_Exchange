import { EventEmitter } from "node:events";
import type { RealtimeEventMap } from "./realtime.types.js";

export type OutboundEventBridge = <K extends keyof RealtimeEventMap>(
  event: K,
  payload: RealtimeEventMap[K],
) => void;

/**
 * Typed pub/sub bus decoupling domain commits from WebSocket transport,
 * with an optional outbound/inbound bridge hook for Redis Pub/Sub multi-node scaling.
 */
export class RealtimeEventBus {
  private readonly emitter = new EventEmitter();
  private outboundBridge: OutboundEventBridge | null = null;

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  setOutboundBridge(bridge: OutboundEventBridge): () => void {
    this.outboundBridge = bridge;
    return () => {
      if (this.outboundBridge === bridge) {
        this.outboundBridge = null;
      }
    };
  }

  publish<K extends keyof RealtimeEventMap>(event: K, payload: RealtimeEventMap[K]): void {
    this.deliverLocal(event, payload);
    if (this.outboundBridge) {
      try {
        this.outboundBridge(event, payload);
      } catch {
        // Never allow external Pub/Sub bridge errors to disrupt post-commit delivery
      }
    }
  }

  publishFromBridge<K extends keyof RealtimeEventMap>(
    event: K,
    payload: RealtimeEventMap[K],
  ): void {
    this.deliverLocal(event, payload);
  }

  private deliverLocal<K extends keyof RealtimeEventMap>(
    event: K,
    payload: RealtimeEventMap[K],
  ): void {
    const listeners = this.emitter.rawListeners(event) as Array<
      (arg: RealtimeEventMap[K]) => void
    >;
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch (error) {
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
