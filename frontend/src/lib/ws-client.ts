import { publicEnv } from "@/lib/env";
import type {
  ClientWsMessage,
  ServerWsMessage,
  ServerWsPushMessage,
  WsConnectionStatus,
} from "@/types/ws";

type ChannelListener = (message: ServerWsPushMessage) => void;
type StatusListener = (status: WsConnectionStatus) => void;

const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 30_000;
const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS = 5_000;
const FALLBACK_AFTER_ATTEMPTS = 2;

export class ExchangeWsClient {
  private ws: WebSocket | null = null;
  private status: WsConnectionStatus = "disconnected";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private manuallyClosed = false;

  private readonly channelRefCounts = new Map<string, number>();
  private readonly channelListeners = new Map<string, Set<ChannelListener>>();
  private readonly statusListeners = new Set<StatusListener>();

  getStatus(): WsConnectionStatus {
    return this.status;
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(): void {
    if (typeof window === "undefined") {
      return;
    }

    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.manuallyClosed = false;
    this.clearReconnectTimer();
    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    try {
      const socket = new WebSocket(publicEnv.wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) {
          return;
        }
        this.reconnectAttempt = 0;
        this.setStatus("connected");
        this.startHeartbeat();

        for (const [channel, count] of this.channelRefCounts.entries()) {
          if (count > 0) {
            this.send({ op: "subscribe", channel });
          }
        }
      };

      socket.onmessage = (event) => {
        this.clearPongTimer();
        let parsed: ServerWsMessage | null;
        try {
          parsed = JSON.parse(String(event.data)) as ServerWsMessage | null;
        } catch {
          return;
        }

        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return;
        }

        if ("op" in parsed) {
          return;
        }

        const listeners = this.channelListeners.get(parsed.channel);
        if (!listeners) {
          return;
        }

        for (const listener of listeners) {
          try {
            listener(parsed);
          } catch {
            // Isolate subscriber errors so sibling panels never stop updating
          }
        }
      };

      socket.onerror = () => {
        // Close event handles reconnect scheduling consistently
      };

      socket.onclose = () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        this.stopHeartbeat();

        if (this.manuallyClosed) {
          this.setStatus("disconnected");
          return;
        }

        if (this.getActiveChannelCount() > 0) {
          this.scheduleReconnect();
        } else {
          this.setStatus("disconnected");
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  subscribe(channel: string, listener: ChannelListener): () => void {
    const normalized = this.normalizeChannel(channel);
    let listeners = this.channelListeners.get(normalized);
    if (!listeners) {
      listeners = new Set<ChannelListener>();
      this.channelListeners.set(normalized, listeners);
    }

    const alreadyRegistered = listeners.has(listener);
    if (!alreadyRegistered) {
      listeners.add(listener);
      const prevCount = this.channelRefCounts.get(normalized) ?? 0;
      const nextCount = prevCount + 1;
      this.channelRefCounts.set(normalized, nextCount);

      if (prevCount === 0 && this.ws?.readyState === WebSocket.OPEN) {
        this.send({ op: "subscribe", channel: normalized });
      }
    }

    if (this.getActiveChannelCount() > 0) {
      this.connect();
    }

    return () => {
      const currentListeners = this.channelListeners.get(normalized);
      if (!currentListeners || !currentListeners.delete(listener)) {
        return;
      }

      if (currentListeners.size === 0) {
        this.channelListeners.delete(normalized);
      }

      const prevCount = this.channelRefCounts.get(normalized) ?? 0;
      const nextCount = Math.max(0, prevCount - 1);
      if (nextCount === 0) {
        this.channelRefCounts.delete(normalized);
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.send({ op: "unsubscribe", channel: normalized });
        }
      } else {
        this.channelRefCounts.set(normalized, nextCount);
      }

      if (this.getActiveChannelCount() === 0) {
        this.disconnect();
      }
    };
  }

  disconnect(): void {
    this.manuallyClosed = true;
    this.clearReconnectTimer();
    this.stopHeartbeat();

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }

    this.setStatus("disconnected");
  }

  private normalizeChannel(channel: string): string {
    const idx = channel.indexOf(":");
    if (idx === -1) return channel.trim();
    const prefix = channel.slice(0, idx).trim().toLowerCase();
    const symbol = channel.slice(idx + 1).trim().toUpperCase();
    return `${prefix}:${symbol}`;
  }

  private getActiveChannelCount(): number {
    let total = 0;
    for (const count of this.channelRefCounts.values()) {
      if (count > 0) total += 1;
    }
    return total;
  }

  private send(payload: ClientWsMessage): void {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // Socket close handler will manage reconnection
    }
  }

  private setStatus(next: WsConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        return;
      }
      this.send({ op: "ping" });
      this.clearPongTimer();
      this.pongTimer = setTimeout(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.close();
        }
      }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongTimer();
  }

  private clearPongTimer(): void {
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.manuallyClosed || this.reconnectTimer) {
      return;
    }

    const attempt = this.reconnectAttempt;
    this.reconnectAttempt += 1;
    this.setStatus(attempt >= FALLBACK_AFTER_ATTEMPTS ? "fallback" : "reconnecting");

    const exponential = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** attempt);
    const jitter = Math.floor(Math.random() * 500);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyClosed && this.getActiveChannelCount() > 0) {
        this.connect();
      }
    }, exponential + jitter);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export const exchangeWsClient = new ExchangeWsClient();
