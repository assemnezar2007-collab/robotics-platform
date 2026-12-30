export const AUTH_BROADCAST_CHANNEL_NAME = 'robotics-platform:auth:events:v1';

export const AUTH_BROADCAST_EVENT_TYPES = [
  'LOGOUT',
  'SESSION_INVALIDATED',
  'PASSWORD_CHANGED',
] as const;

export type AuthBroadcastEventType =
  (typeof AUTH_BROADCAST_EVENT_TYPES)[number];

/**
 * Strictly non-sensitive cross-tab coordination message.
 * NEVER carries access tokens, refresh tokens, headers, credentials, or user PII.
 */
export interface AuthBroadcastMessage {
  readonly type: AuthBroadcastEventType;
  readonly senderId: string;
  readonly timestamp: number;
}

export type AuthBroadcastListener = (message: AuthBroadcastMessage) => void;

export interface AuthBroadcastChannel {
  readonly tabId: string;
  readonly isSupported: boolean;
  publish(type: AuthBroadcastEventType): void;
  subscribe(listener: AuthBroadcastListener): () => void;
  close(): void;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
  ): void;
}

export type BroadcastChannelFactory = (name: string) => BroadcastChannelLike;

const ALLOWED_EVENT_SET: ReadonlySet<string> = new Set(
  AUTH_BROADCAST_EVENT_TYPES,
);
const ALLOWED_MESSAGE_KEYS: ReadonlySet<string> = new Set([
  'type',
  'senderId',
  'timestamp',
]);

function createTabId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Validates incoming BroadcastChannel payloads strictly.
 * Rejects non-objects, unknown event types, missing/malformed fields, and ANY
 * unexpected extra properties (defense-in-depth against accidental sensitive payloads).
 */
export function parseAuthBroadcastMessage(
  raw: unknown,
): AuthBroadcastMessage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== ALLOWED_MESSAGE_KEYS.size) {
    return null;
  }

  for (const key of keys) {
    if (!ALLOWED_MESSAGE_KEYS.has(key)) {
      return null;
    }
  }

  const { type, senderId, timestamp } = record;
  if (typeof type !== 'string' || !ALLOWED_EVENT_SET.has(type)) {
    return null;
  }

  if (
    typeof senderId !== 'string' ||
    senderId.trim().length === 0 ||
    senderId.length > 128
  ) {
    return null;
  }

  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  return {
    type: type as AuthBroadcastEventType,
    senderId,
    timestamp,
  };
}

export function createAuthBroadcastChannel(options: {
  channelName?: string;
  tabId?: string;
  createChannel?: BroadcastChannelFactory;
  now?: () => number;
} = {}): AuthBroadcastChannel {
  const channelName = options.channelName ?? AUTH_BROADCAST_CHANNEL_NAME;
  const tabId = options.tabId ?? createTabId();
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<AuthBroadcastListener>();
  let closed = false;

  let channel: BroadcastChannelLike | null = null;
  try {
    if (options.createChannel) {
      channel = options.createChannel(channelName);
    } else if (typeof globalThis.BroadcastChannel === 'function') {
      channel = new globalThis.BroadcastChannel(channelName);
    }
  } catch {
    channel = null;
  }

  const handleMessage = (event: MessageEvent) => {
    if (closed) {
      return;
    }

    const parsed = parseAuthBroadcastMessage(event.data);
    if (!parsed) {
      return;
    }

    // Ignore notifications originating from the current tab.
    if (parsed.senderId === tabId) {
      return;
    }

    for (const listener of listeners) {
      try {
        listener(parsed);
      } catch {
        // Isolate subscriber errors so other listeners still execute.
      }
    }
  };

  if (channel) {
    channel.addEventListener('message', handleMessage);
  }

  return {
    tabId,
    isSupported: channel !== null,

    publish(type: AuthBroadcastEventType): void {
      if (closed || !channel) {
        return;
      }

      const message: AuthBroadcastMessage = {
        type,
        senderId: tabId,
        timestamp: now(),
      };

      try {
        channel.postMessage(message);
      } catch {
        // Channel may have been closed externally; degrade safely.
      }
    },

    subscribe(listener: AuthBroadcastListener): () => void {
      if (closed) {
        return () => undefined;
      }

      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      listeners.clear();

      if (channel) {
        try {
          channel.removeEventListener('message', handleMessage);
        } catch {
          // Ignore cleanup errors on already-closed channels.
        }
        try {
          channel.close();
        } catch {
          // Ignore idempotent close errors.
        }
        channel = null;
      }
    },
  };
}
