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

function createState() {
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
    parseHydrateData: () => ({ items: [] }),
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
});
