import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createServerBackedListState,
  getServerBackedSyncStatus,
} from "@/lib/server-backed-list-state";

type Item = {
  id: string;
  updatedAt: number;
  value: string;
};

type Tombstone = {
  id: string;
  updatedAt: number;
  deletedAt: number;
};

function createState(
  parseHydrateData: (data: unknown) => {
    items: Item[] | null;
    tombstones?: Tombstone[] | null;
  } = () => ({ items: [] }),
) {
  return createServerBackedListState<Item, Tombstone>({
    statusId: "server-backed-list-state-http-failure-test",
    statusLabel: "HTTP failure test",
    storageKey: "server-backed-list-state-http-failure-test",
    eventName: "server-backed-list-state-http-failure-test",
    maxItems: 10,
    listPath: "/api/test/items",
    deletePath: (itemId) => `/api/test/items/${itemId}`,
    itemBodyKey: "item",
    sortItems: (items) => items,
    parseHydrateData,
    parseUpsertData: (data) => {
      const payload = data as {
        data?: { item?: Item; tombstone?: Tombstone };
      } | null;
      return {
        item: payload?.data?.item ?? null,
        tombstone: payload?.data?.tombstone ?? null,
      };
    },
    parseDeleteData: (data) => {
      const payload = data as {
        data?: { item?: Item; tombstone?: Tombstone };
      } | null;
      return {
        item: payload?.data?.item ?? null,
        tombstone: payload?.data?.tombstone ?? null,
      };
    },
    retryBaseMs: 100,
  });
}

describe("server-backed list state", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does not accept a valid item body from a failed HTTP upsert", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "pending" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { item },
    }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    })));
    const state = createState();

    await expect(state.syncItemToServer(item)).resolves.toBe(false);
    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("applies an authoritative conflict tombstone without reporting upsert success", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "stale" };
    const tombstone: Tombstone = { id: item.id, updatedAt: 2, deletedAt: 2 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { tombstone },
    }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    })));
    const state = createState();
    state.upsertLocalItem(item);

    await expect(state.syncItemToServer(item)).resolves.toBe(false);
    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(0);
  });

  it("settles a queued upsert when its retry receives a terminal response", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "pending" };
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 400 })));
    const state = createState();

    await expect(state.syncItemToServer(item)).resolves.toBe(false);
    expect(state.getPendingSyncCount()).toBe(1);
    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(state.getPendingSyncCount()).toBe(0);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 0,
      nextRetryAt: null,
      phase: "idle",
    });
  });

  it("does not let a late terminal upsert delete a newer queued version", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    let resolveOldRetry!: (response: Response) => void;
    const oldRetry = new Promise<Response>((resolve) => { resolveOldRetry = resolve; });
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockReturnValueOnce(oldRetry)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    await state.syncItemToServer(oldItem);
    vi.setSystemTime(100);
    const flushing = state.flushPendingOps();
    await Promise.resolve();

    await state.syncItemToServer(newItem);
    resolveOldRetry(new Response(JSON.stringify({ ok: false }), { status: 400 }));
    await flushing;

    expect(state.getPendingSyncCount()).toBe(1);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 1,
      phase: "retrying",
    });
  });

  it("keeps a newer queued upsert when an older request returns 503 late", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    let resolveOldRequest!: (response: Response) => void;
    const oldRequest = new Promise<Response>((resolve) => { resolveOldRequest = resolve; });
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockReturnValueOnce(oldRequest)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockImplementationOnce(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { item: Item };
        return new Response(JSON.stringify({ data: { item: body.item } }), { status: 200 });
      });
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    const oldSync = state.syncItemToServer(oldItem);
    await Promise.resolve();
    await state.syncItemToServer(newItem);

    resolveOldRequest(new Response(JSON.stringify({ ok: false }), { status: 503 }));
    await oldSync;
    vi.setSystemTime(100);
    await state.flushPendingOps();

    const retryBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as { item: Item };
    expect(retryBody.item).toEqual(newItem);
  });

  it("keeps a newer queued upsert when an older request returns an old tombstone", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    const oldTombstone: Tombstone = { id: oldItem.id, updatedAt: 1, deletedAt: 1 };
    let resolveOldRequest!: (response: Response) => void;
    const oldRequest = new Promise<Response>((resolve) => { resolveOldRequest = resolve; });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(oldRequest)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const oldSync = state.syncItemToServer(oldItem);
    await Promise.resolve();
    await state.syncItemToServer(newItem);

    resolveOldRequest(new Response(JSON.stringify({ data: { tombstone: oldTombstone } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    await oldSync;

    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("does not restore a live item over a same-version queued delete", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "old" };
    let resolveUpsert!: (response: Response) => void;
    const upsertResponse = new Promise<Response>((resolve) => { resolveUpsert = resolve; });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(upsertResponse)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const upsert = state.syncItemToServer(item);
    await Promise.resolve();
    await state.removeItemOnServer(item.id, item.updatedAt);

    resolveUpsert(new Response(JSON.stringify({ data: { item } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(upsert).resolves.toBe(false);
    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("does not overwrite a newer local and queued upsert with an older live item", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    let resolveOldUpsert!: (response: Response) => void;
    const oldUpsertResponse = new Promise<Response>((resolve) => { resolveOldUpsert = resolve; });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(oldUpsertResponse)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const oldUpsert = state.syncItemToServer(oldItem);
    await Promise.resolve();
    state.upsertLocalItem(newItem);
    await state.syncItemToServer(newItem);

    resolveOldUpsert(new Response(JSON.stringify({ data: { item: oldItem } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    await oldUpsert;

    expect(state.getItems()).toEqual([newItem]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("settles an exact queued upsert when its live response is suppressed locally", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { item: oldItem } }), {
        status: 200,
      }));
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    await state.syncItemToServer(oldItem);
    state.upsertLocalItem(newItem);

    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state.getItems()).toEqual([newItem]);
    expect(state.getPendingSyncCount()).toBe(0);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 0,
      nextRetryAt: null,
      phase: "idle",
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not settle or reschedule a newer upsert after an old live response is suppressed", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    const newItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    let resolveOldRetry!: (response: Response) => void;
    const oldRetry = new Promise<Response>((resolve) => { resolveOldRetry = resolve; });
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockReturnValueOnce(oldRetry)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    await state.syncItemToServer(oldItem);
    vi.setSystemTime(100);
    const flushing = state.flushPendingOps();
    await Promise.resolve();
    state.upsertLocalItem(newItem);
    await state.syncItemToServer(newItem);
    const newerNextRetryAt = getServerBackedSyncStatus(
      "server-backed-list-state-http-failure-test",
    )?.nextRetryAt;

    resolveOldRetry(new Response(JSON.stringify({ data: { item: oldItem } }), { status: 200 }));
    await flushing;

    expect(state.getItems()).toEqual([newItem]);
    expect(state.getPendingSyncCount()).toBe(1);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 1,
      nextRetryAt: newerNextRetryAt,
      phase: "retrying",
    });
  });

  it("rejects an authoritative live item suppressed by a same-version delete", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "old" };
    let resolveAuthoritativeUpsert!: (response: Response) => void;
    const authoritativeResponse = new Promise<Response>((resolve) => {
      resolveAuthoritativeUpsert = resolve;
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(authoritativeResponse)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const authoritativeUpsert = state.upsertItemToServerAuthoritatively(item);
    await Promise.resolve();
    await state.removeItemOnServer(item.id, item.updatedAt);

    resolveAuthoritativeUpsert(new Response(JSON.stringify({ data: { item } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(authoritativeUpsert).resolves.toBeNull();
    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("accepts a newer authoritative live item over an older queued delete", async () => {
    const item: Item = { id: "item-1", updatedAt: 2, value: "new" };
    let resolveAuthoritativeUpsert!: (response: Response) => void;
    const authoritativeResponse = new Promise<Response>((resolve) => {
      resolveAuthoritativeUpsert = resolve;
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(authoritativeResponse)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const authoritativeUpsert = state.upsertItemToServerAuthoritatively(item);
    await Promise.resolve();
    await state.removeItemOnServer(item.id, 1);

    resolveAuthoritativeUpsert(new Response(JSON.stringify({ data: { item } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(authoritativeUpsert).resolves.toEqual(item);
    expect(state.getItems()).toEqual([item]);
    expect(state.getPendingSyncCount()).toBe(0);
  });

  it("settles a queued delete when its retry receives a terminal response", async () => {
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 400 })));
    const state = createState();

    await expect(state.removeItemOnServer("item-1", 1)).resolves.toBe(false);
    expect(state.getPendingSyncCount()).toBe(1);
    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(state.getPendingSyncCount()).toBe(0);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 0,
      nextRetryAt: null,
      phase: "idle",
    });
  });

  it("does not let a late terminal delete remove a newer queued delete", async () => {
    let resolveOldRetry!: (response: Response) => void;
    const oldRetry = new Promise<Response>((resolve) => { resolveOldRetry = resolve; });
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockReturnValueOnce(oldRetry)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    await state.removeItemOnServer("item-1", 1);
    vi.setSystemTime(100);
    const flushing = state.flushPendingOps();
    await Promise.resolve();

    await state.removeItemOnServer("item-1", 2);
    resolveOldRetry(new Response(JSON.stringify({ ok: false }), { status: 400 }));
    await flushing;

    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("keeps a newer queued delete when an older request returns 503 late", async () => {
    let resolveOldRequest!: (response: Response) => void;
    const oldRequest = new Promise<Response>((resolve) => { resolveOldRequest = resolve; });
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockReturnValueOnce(oldRequest)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockImplementationOnce(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { updatedAt: number };
        const tombstone: Tombstone = {
          id: "item-1",
          updatedAt: body.updatedAt,
          deletedAt: body.updatedAt,
        };
        return new Response(JSON.stringify({ data: { tombstone } }), { status: 200 });
      });
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    const oldDelete = state.removeItemOnServer("item-1", 1);
    await Promise.resolve();
    await state.removeItemOnServer("item-1", 2);

    resolveOldRequest(new Response(JSON.stringify({ ok: false }), { status: 503 }));
    await oldDelete;
    vi.setSystemTime(100);
    await state.flushPendingOps();

    const retryBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as {
      updatedAt: number;
    };
    expect(retryBody.updatedAt).toBe(2);
  });

  it("does not apply a remove response item over a same-version queued delete", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "server" };
    let resolveOldDelete!: (response: Response) => void;
    const oldDeleteResponse = new Promise<Response>((resolve) => { resolveOldDelete = resolve; });
    vi.stubGlobal("fetch", vi.fn()
      .mockReturnValueOnce(oldDeleteResponse)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    const oldDelete = state.removeItemOnServer(item.id, item.updatedAt);
    await Promise.resolve();
    await state.removeItemOnServer(item.id, item.updatedAt);

    resolveOldDelete(new Response(JSON.stringify({ data: { item } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(oldDelete).resolves.toBe(false);
    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("backs off a queued delete when its retry receives a suppressed live item", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "server" };
    const tombstone: Tombstone = { id: item.id, updatedAt: 1, deletedAt: 1 };
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { item } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { tombstone } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    await state.removeItemOnServer(item.id, item.updatedAt);

    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 1,
      nextRetryAt: 300,
      phase: "retrying",
    });
    await vi.advanceTimersByTimeAsync(199);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(state.getPendingSyncCount()).toBe(0);
  });

  it("does not reschedule a newer delete when an old retry returns a suppressed item", async () => {
    const oldItem: Item = { id: "item-1", updatedAt: 1, value: "old" };
    let resolveOldRetry!: (response: Response) => void;
    const oldRetry = new Promise<Response>((resolve) => { resolveOldRetry = resolve; });
    vi.setSystemTime(0);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockReturnValueOnce(oldRetry)
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 })));
    const state = createState();
    await state.removeItemOnServer(oldItem.id, oldItem.updatedAt);
    vi.setSystemTime(100);
    const flushing = state.flushPendingOps();
    await Promise.resolve();
    await state.removeItemOnServer(oldItem.id, 2);
    const newerNextRetryAt = getServerBackedSyncStatus(
      "server-backed-list-state-http-failure-test",
    )?.nextRetryAt;

    resolveOldRetry(new Response(JSON.stringify({ data: { item: oldItem } }), { status: 200 }));
    await flushing;

    expect(state.getPendingSyncCount()).toBe(1);
    expect(getServerBackedSyncStatus("server-backed-list-state-http-failure-test")).toMatchObject({
      pendingCount: 1,
      nextRetryAt: newerNextRetryAt,
      phase: "retrying",
    });
  });

  it("lets a newer upsert replace an older queued delete", async () => {
    const newerItem: Item = { id: "item-1", updatedAt: 2, value: "new" };
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockImplementationOnce(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { item: Item };
        return new Response(JSON.stringify({ data: { item: body.item } }), { status: 200 });
      });
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    await state.removeItemOnServer(newerItem.id, 1);
    await state.syncItemToServer(newerItem);

    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("POST");
    const retryBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as { item: Item };
    expect(retryBody.item).toEqual(newerItem);
  });

  it("lets a same-version delete replace a queued upsert", async () => {
    const item: Item = { id: "item-1", updatedAt: 2, value: "pending" };
    vi.setSystemTime(0);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }))
      .mockImplementationOnce(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { updatedAt: number };
        const tombstone: Tombstone = {
          id: item.id,
          updatedAt: body.updatedAt,
          deletedAt: body.updatedAt,
        };
        return new Response(JSON.stringify({ data: { tombstone } }), { status: 200 });
      });
    vi.stubGlobal("fetch", fetchMock);
    const state = createState();
    await state.syncItemToServer(item);
    await state.removeItemOnServer(item.id, item.updatedAt);

    vi.setSystemTime(100);
    await state.flushPendingOps();

    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("DELETE");
    const retryBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as {
      updatedAt: number;
    };
    expect(retryBody.updatedAt).toBe(item.updatedAt);
  });

  it("ignores a valid tombstone body from a failed delete and queues a retry", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "local" };
    const tombstone: Tombstone = { id: item.id, updatedAt: 2, deletedAt: 2 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { tombstone },
    }), { status: 503, headers: { "Content-Type": "application/json" } })));
    const state = createState();
    state.upsertLocalItem(item);

    await expect(state.removeItemOnServer(item.id, item.updatedAt)).resolves.toBe(false);

    expect(state.getItems()).toEqual([item]);
    expect(state.getPendingSyncCount()).toBe(1);
  });

  it("applies a delete conflict tombstone without reporting delete success", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "local" };
    const tombstone: Tombstone = { id: item.id, updatedAt: 2, deletedAt: 2 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { tombstone },
    }), { status: 409, headers: { "Content-Type": "application/json" } })));
    const state = createState();
    state.upsertLocalItem(item);

    await expect(state.removeItemOnServer(item.id, item.updatedAt)).resolves.toBe(false);

    expect(state.getItems()).toEqual([]);
    expect(state.getPendingSyncCount()).toBe(0);
  });

  it("does not parse a failed hydration response", async () => {
    const item: Item = { id: "item-1", updatedAt: 1, value: "server" };
    const parseHydrateData = vi.fn(() => ({ items: [item] }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: { items: [item] },
    }), { status: 503, headers: { "Content-Type": "application/json" } })));
    const state = createState(parseHydrateData);

    await expect(state.hydrateFromServer(true)).resolves.toBeNull();

    expect(parseHydrateData).not.toHaveBeenCalled();
    expect(state.getItems()).toEqual([]);
  });
});
