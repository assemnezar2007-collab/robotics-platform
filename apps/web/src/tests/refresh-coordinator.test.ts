import { describe, expect, it, vi } from 'vitest';
import type { AuthSessionResponseDto } from '@robotics-platform/shared';
import {
  AuthSessionError,
  HttpApiError,
  MalformedResponseError,
  NetworkError,
  RequestAbortedError,
  RequestTimeoutError,
} from '../api';
import {
  AUTH_BROADCAST_CHANNEL_NAME,
  AUTH_REFRESH_LOCK_NAME,
  createAccessTokenStore,
  createAuthBroadcastChannel,
  createRefreshCoordinator,
  parseAuthBroadcastMessage,
  type BroadcastChannelLike,
  type LockManagerLike,
} from '../auth';

function buildSessionResponse(accessToken: string): AuthSessionResponseDto {
  return {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'engineer@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      roles: ['student', 'customer'],
      preferredLanguage: 'ar',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: '2026-12-14T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    },
    permissions: ['users:read:own', 'users:update:own'],
    token: {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
}

/**
 * Deterministic in-memory exclusive Web Lock queue simulating browser
 * `navigator.locks.request(name, { mode: 'exclusive' }, cb)` across tabs.
 */
function createExclusiveLockManager() {
  const queues = new Map<string, Promise<void>>();
  const recordedRequests: Array<{ name: string; mode: string }> = [];

  const lockManager: LockManagerLike = {
    async request<T>(
      name: string,
      options: { mode: 'exclusive' | 'shared' },
      callback: (lock: unknown) => Promise<T> | T,
    ): Promise<T> {
      recordedRequests.push({ name, mode: options.mode });

      const previous = queues.get(name) ?? Promise.resolve();
      let releaseCurrent!: () => void;
      const current = new Promise<void>((resolve) => {
        releaseCurrent = resolve;
      });
      queues.set(name, previous.then(() => current));

      await previous;
      try {
        return await callback({ name, mode: options.mode });
      } finally {
        releaseCurrent();
      }
    },
  };

  return { lockManager, recordedRequests };
}

function createFakeBroadcastBus() {
  const peers = new Set<{
    closed: boolean;
    listeners: Set<(event: MessageEvent) => void>;
  }>();

  const publishedPayloads: unknown[] = [];

  const factory = (_name: string): BroadcastChannelLike => {
    const peer = {
      closed: false,
      listeners: new Set<(event: MessageEvent) => void>(),
    };
    peers.add(peer);

    return {
      postMessage(message: unknown) {
        if (peer.closed) {
          throw new DOMException('Channel is closed', 'InvalidStateError');
        }
        publishedPayloads.push(message);
        for (const other of peers) {
          if (other !== peer && !other.closed) {
            for (const listener of other.listeners) {
              listener({ data: message } as MessageEvent);
            }
          }
        }
      },
      addEventListener(_type, listener) {
        peer.listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        peer.listeners.delete(listener);
      },
      close() {
        peer.closed = true;
        peer.listeners.clear();
        peers.delete(peer);
      },
    };
  };

  return { factory, publishedPayloads, peers };
}

describe('In-tab & cross-tab refresh coordinator', () => {
  it('shares a single in-flight refresh Promise for concurrent calls in the same tab and requests an exclusive cross-tab lock', async () => {
    const tokenStore = createAccessTokenStore();
    const { lockManager, recordedRequests } = createExclusiveLockManager();

    let resolveRefresh!: (session: AuthSessionResponseDto) => void;
    const executeRefresh = vi.fn(
      () =>
        new Promise<AuthSessionResponseDto>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const coordinator = createRefreshCoordinator({
      tokenStore,
      executeRefresh,
      lockManager,
    });

    const p1 = coordinator.refresh();
    const p2 = coordinator.refresh();
    const p3 = coordinator.refresh();

    // Exact same Promise instance shared in-tab
    expect(p1).toBe(p2);
    expect(p2).toBe(p3);

    await vi.waitFor(() => {
      expect(executeRefresh).toHaveBeenCalledTimes(1);
    });

    resolveRefresh(buildSessionResponse('access-token-1'));
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(true);
    if (r1.ok && r2.ok && r3.ok) {
      expect(r1.accessToken).toBe('access-token-1');
      expect(r2.accessToken).toBe('access-token-1');
      expect(r3.accessToken).toBe('access-token-1');
    }
    expect(tokenStore.getAccessToken()).toBe('access-token-1');
    expect(recordedRequests).toEqual([
      { name: AUTH_REFRESH_LOCK_NAME, mode: 'exclusive' },
    ]);
  });

  it('serializes cross-tab refreshes via exclusive lock so each tab consumes the latest rotated cookie without reuse collision or token sharing', async () => {
    const { lockManager } = createExclusiveLockManager();
    let activeBrowserCookie = 'refresh-cookie-v1';
    const consumedCookies: string[] = [];
    let activeBackendCalls = 0;
    let maxConcurrentBackendCalls = 0;

    const createTabRefreshCall = (tabLabel: string) => async () => {
      activeBackendCalls += 1;
      maxConcurrentBackendCalls = Math.max(
        maxConcurrentBackendCalls,
        activeBackendCalls,
      );

      // Snapshot the current browser cookie on request start (zero-grace rotation)
      const presentedCookie = activeBrowserCookie;
      await Promise.resolve();

      if (consumedCookies.includes(presentedCookie)) {
        throw new AuthSessionError({
          reason: 'UNAUTHORIZED',
          message: 'Refresh token reuse detected!',
        });
      }

      consumedCookies.push(presentedCookie);
      activeBrowserCookie = `refresh-cookie-after-${tabLabel}`;
      activeBackendCalls -= 1;

      return buildSessionResponse(`access-token-for-${tabLabel}`);
    };

    const tabATokenStore = createAccessTokenStore();
    const tabBTokenStore = createAccessTokenStore();

    const tabACoordinator = createRefreshCoordinator({
      tokenStore: tabATokenStore,
      lockManager,
      executeRefresh: createTabRefreshCall('tab-a'),
    });
    const tabBCoordinator = createRefreshCoordinator({
      tokenStore: tabBTokenStore,
      lockManager,
      executeRefresh: createTabRefreshCall('tab-b'),
    });

    const [resA, resB] = await Promise.all([
      tabACoordinator.refresh(),
      tabBCoordinator.refresh(),
    ]);

    expect(maxConcurrentBackendCalls).toBe(1);
    expect(consumedCookies).toEqual([
      'refresh-cookie-v1',
      'refresh-cookie-after-tab-a',
    ]);
    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    // Each tab keeps its own independent in-memory access token
    expect(tabATokenStore.getAccessToken()).toBe('access-token-for-tab-a');
    expect(tabBTokenStore.getAccessToken()).toBe('access-token-for-tab-b');
  });

  it('fails closed when navigator.locks is unavailable without issuing any refresh request', async () => {
    const tokenStore = createAccessTokenStore();
    tokenStore.startNewSession(buildSessionResponse('old-token').token);
    const executeRefresh = vi.fn();

    const coordinator = createRefreshCoordinator({
      tokenStore,
      executeRefresh,
      lockManager: null,
    });

    const result = await coordinator.refresh();

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('LOCK_UNAVAILABLE');
      expect(result.error).toBeInstanceOf(AuthSessionError);
    }
    expect(executeRefresh).not.toHaveBeenCalled();
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('invalidates the session on refresh failure and prevents logout-during-refresh from restoring a stale session', async () => {
    const { lockManager } = createExclusiveLockManager();

    // Case 1: Refresh fails -> token store cleared
    const failStore = createAccessTokenStore();
    failStore.startNewSession(buildSessionResponse('before-fail').token);
    const failingCoordinator = createRefreshCoordinator({
      tokenStore: failStore,
      lockManager,
      executeRefresh: vi
        .fn()
        .mockRejectedValue(
          new AuthSessionError({
            reason: 'UNAUTHORIZED',
            message: 'Refresh cookie revoked',
          }),
        ),
    });

    const failResult = await failingCoordinator.refresh();
    expect(failResult.ok).toBe(false);
    expect(failStore.getAccessToken()).toBeNull();

    // Case 2: Logout occurs while refresh is in flight -> delayed response MUST NOT restore token
    const raceStore = createAccessTokenStore();
    raceStore.startNewSession(buildSessionResponse('initial-token').token);
    let resolveDelayedRefresh!: (session: AuthSessionResponseDto) => void;
    const raceCoordinator = createRefreshCoordinator({
      tokenStore: raceStore,
      lockManager,
      executeRefresh: () =>
        new Promise<AuthSessionResponseDto>((resolve) => {
          resolveDelayedRefresh = resolve;
        }),
    });

    const inFlightRefresh = raceCoordinator.refresh();
    await Promise.resolve();

    // User logs out while refresh network call is still pending
    raceStore.invalidate();
    expect(raceStore.getAccessToken()).toBeNull();

    // Delayed refresh response arrives late
    resolveDelayedRefresh(buildSessionResponse('stale-resurrected-token'));
    const raceOutcome = await inFlightRefresh;

    expect(raceOutcome.ok).toBe(false);
    if (!raceOutcome.ok) {
      expect(raceOutcome.reason).toBe('SESSION_INVALIDATED');
    }
    expect(raceStore.getAccessToken()).toBeNull();
  });

  it('classifies transient 503/NetworkError and Web Lock rejections distinctly without invalidating a valid session or executing outside the lock', async () => {
    const { lockManager } = createExclusiveLockManager();

    // 1. Transient 503 preserves local tokenStore epoch and does NOT invoke onSessionRejected
    const store503 = createAccessTokenStore();
    store503.startNewSession(buildSessionResponse('still-valid-token').token);
    const onRejected503 = vi.fn();

    const coord503 = createRefreshCoordinator({
      tokenStore: store503,
      lockManager,
      onSessionRejected: onRejected503,
      executeRefresh: vi.fn().mockRejectedValue(
        new HttpApiError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Temporary outage',
        }),
      ),
    });

    const res503 = await coord503.refresh();
    expect(res503.ok).toBe(false);
    if (!res503.ok) {
      expect(res503.reason).toBe('TRANSIENT_ERROR');
      expect(res503.error).toBeInstanceOf(HttpApiError);
    }
    expect(onRejected503).not.toHaveBeenCalled();
    expect(store503.getAccessToken()).toBe('still-valid-token');

    // 2. Transient NetworkError also does NOT invalidate or trigger onSessionRejected
    const storeNet = createAccessTokenStore();
    storeNet.startNewSession(buildSessionResponse('net-token').token);
    const onRejectedNet = vi.fn();

    const coordNet = createRefreshCoordinator({
      tokenStore: storeNet,
      lockManager,
      onSessionRejected: onRejectedNet,
      executeRefresh: vi.fn().mockRejectedValue(new NetworkError('Offline')),
    });

    const resNet = await coordNet.refresh();
    expect(resNet.ok).toBe(false);
    if (!resNet.ok) {
      expect(resNet.reason).toBe('TRANSIENT_ERROR');
      expect(resNet.error).toBeInstanceOf(NetworkError);
    }
    expect(onRejectedNet).not.toHaveBeenCalled();
    expect(storeNet.getAccessToken()).toBe('net-token');

    // 3. Web Lock SecurityError / AbortError rejection -> LOCK_FAILED, ZERO refresh call outside lock
    for (const lockError of [
      new DOMException('Locks blocked', 'SecurityError'),
      new DOMException('Lock aborted', 'AbortError'),
    ]) {
      const storeLock = createAccessTokenStore();
      storeLock.startNewSession(buildSessionResponse('lock-token').token);
      const executeRefresh = vi.fn();
      const onRejectedLock = vi.fn();

      const rejectingLocks: LockManagerLike = {
        request: vi.fn().mockRejectedValue(lockError),
      };

      const coordLock = createRefreshCoordinator({
        tokenStore: storeLock,
        lockManager: rejectingLocks,
        executeRefresh,
        onSessionRejected: onRejectedLock,
      });

      const resLock = await coordLock.refresh();
      expect(resLock.ok).toBe(false);
      if (!resLock.ok) {
        expect(resLock.reason).toBe('LOCK_FAILED');
        expect(resLock.error).toBeInstanceOf(AuthSessionError);
      }
      expect(executeRefresh).not.toHaveBeenCalled();
      expect(onRejectedLock).not.toHaveBeenCalled();
      expect(storeLock.getAccessToken()).toBe('lock-token');
    }

    // 4. Epoch mismatch during refresh response processing (new login supersedes in-flight refresh)
    const loginRaceStore = createAccessTokenStore();
    loginRaceStore.startNewSession(buildSessionResponse('session-1-token').token);
    let resolveStaleRefresh!: (session: AuthSessionResponseDto) => void;
    const onSuccessMock = vi.fn();

    const loginRaceCoord = createRefreshCoordinator({
      tokenStore: loginRaceStore,
      lockManager,
      onRefreshSuccess: onSuccessMock,
      executeRefresh: () =>
        new Promise<AuthSessionResponseDto>((resolve) => {
          resolveStaleRefresh = resolve;
        }),
    });

    const staleRefreshPromise = loginRaceCoord.refresh();
    await Promise.resolve();

    // New login establishes session 2 while session 1 refresh is still pending
    loginRaceStore.startNewSession(buildSessionResponse('session-2-fresh-token').token);

    // Stale refresh resolves late -> MUST NOT overwrite session 2 token or invoke onRefreshSuccess
    resolveStaleRefresh(buildSessionResponse('session-1-stale-token'));
    const staleOutcome = await staleRefreshPromise;

    expect(staleOutcome.ok).toBe(false);
    if (!staleOutcome.ok) {
      expect(staleOutcome.reason).toBe('SESSION_INVALIDATED');
    }
    expect(onSuccessMock).not.toHaveBeenCalled();
    expect(loginRaceStore.getAccessToken()).toBe('session-2-fresh-token');
  });

  it('classifies HTTP 403, HTTP 429, RequestTimeoutError, RequestAbortedError, and MalformedResponseError as TRANSIENT_ERROR without invalidating session', async () => {
    const { lockManager } = createExclusiveLockManager();
    const cases: Array<{ label: string; error: Error }> = [
      {
        label: 'HTTP 403 CSRF/Origin rejection',
        error: new HttpApiError({
          status: 403,
          code: 'FORBIDDEN',
          message: 'Cross-site request origin is not permitted',
        }),
      },
      {
        label: 'HTTP 429 rate limit',
        error: new HttpApiError({
          status: 429,
          code: 'RATE_LIMITED',
          message: 'Too many requests',
        }),
      },
      {
        label: 'RequestTimeoutError',
        error: new RequestTimeoutError(15_000),
      },
      {
        label: 'RequestAbortedError',
        error: new RequestAbortedError('Aborted'),
      },
      {
        label: 'MalformedResponseError',
        error: new MalformedResponseError(200, 'Malformed payload'),
      },
    ];

    for (const testCase of cases) {
      const tokenStore = createAccessTokenStore();
      tokenStore.startNewSession(buildSessionResponse(`token-${testCase.label}`).token);
      const onSessionRejected = vi.fn();

      const coordinator = createRefreshCoordinator({
        tokenStore,
        lockManager,
        onSessionRejected,
        executeRefresh: vi.fn().mockRejectedValue(testCase.error),
      });

      const result = await coordinator.refresh();
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('TRANSIENT_ERROR');
        expect(result.error).toBe(testCase.error);
      }
      expect(onSessionRejected).not.toHaveBeenCalled();
      expect(tokenStore.getAccessToken()).toBe(`token-${testCase.label}`);
    }
  });
});

describe('Cross-tab BroadcastChannel coordination', () => {
  it('delivers validated non-sensitive events, never emits tokens, ignores self/malformed messages, and cleans up on close', () => {
    const { factory, publishedPayloads, peers } = createFakeBroadcastBus();

    const tabA = createAuthBroadcastChannel({
      channelName: AUTH_BROADCAST_CHANNEL_NAME,
      tabId: 'tab-a',
      createChannel: factory,
    });
    const tabB = createAuthBroadcastChannel({
      channelName: AUTH_BROADCAST_CHANNEL_NAME,
      tabId: 'tab-b',
      createChannel: factory,
    });

    const receivedByA = vi.fn();
    const receivedByB = vi.fn();
    tabA.subscribe(receivedByA);
    tabB.subscribe(receivedByB);

    tabA.publish('LOGOUT');
    tabA.publish('PASSWORD_CHANGED');

    expect(receivedByA).not.toHaveBeenCalled();
    expect(receivedByB).toHaveBeenCalledTimes(2);
    expect(receivedByB.mock.calls[0]?.[0]?.type).toBe('LOGOUT');
    expect(receivedByB.mock.calls[1]?.[0]?.type).toBe('PASSWORD_CHANGED');

    // Verify published payloads contain ONLY type, senderId, timestamp (no token/user fields)
    for (const payload of publishedPayloads) {
      expect(Object.keys(payload as Record<string, unknown>).sort()).toEqual([
        'senderId',
        'timestamp',
        'type',
      ]);
    }

    // Reject malformed and extra-property messages (including any accidental token fields)
    expect(parseAuthBroadcastMessage(null)).toBeNull();
    expect(parseAuthBroadcastMessage('LOGOUT')).toBeNull();
    expect(parseAuthBroadcastMessage({ type: 'UNKNOWN', senderId: 'x', timestamp: 1 })).toBeNull();
    expect(
      parseAuthBroadcastMessage({
        type: 'LOGOUT',
        senderId: 'x',
        timestamp: 1,
        accessToken: 'never-allowed',
      }),
    ).toBeNull();

    // Repeated duplicate events remain safe and malformed live channel messages are ignored
    tabA.publish('LOGOUT');
    expect(receivedByB).toHaveBeenCalledTimes(3);
    for (const peer of peers) {
      for (const listener of peer.listeners) {
        listener({ data: { type: 'LOGOUT', senderId: 'spoof', timestamp: 1, token: 'bad' } } as MessageEvent);
        listener({ data: 'corrupted-string' } as MessageEvent);
      }
    }
    expect(receivedByB).toHaveBeenCalledTimes(3);

    // Close cleans up listeners safely and is idempotent
    tabA.close();
    tabA.close();
    expect(() => tabA.publish('LOGOUT')).not.toThrow();
    tabB.close();
    expect(peers.size).toBe(0);
  });

  it('degrades gracefully when BroadcastChannel API is unavailable', () => {
    const original = globalThis.BroadcastChannel;
    // @ts-expect-error testing unavailable browser global
    delete globalThis.BroadcastChannel;

    try {
      const channel = createAuthBroadcastChannel();
      expect(channel.isSupported).toBe(false);
      const unsub = channel.subscribe(vi.fn());
      expect(() => channel.publish('LOGOUT')).not.toThrow();
      expect(() => unsub()).not.toThrow();
      expect(() => channel.close()).not.toThrow();
    } finally {
      globalThis.BroadcastChannel = original;
    }
  });
});
