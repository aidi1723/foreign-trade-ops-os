import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createServerBackedListState } from "@/lib/server-backed-list-state";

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
});
