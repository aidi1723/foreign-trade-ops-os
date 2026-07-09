import { describe, expect, it } from "vitest";

import { modes } from "@/apps/modes";

describe("desktop modes", () => {
  it("keeps the foreign trade workflow console visible in every mode", () => {
    for (const mode of modes) {
      expect(mode.desktopApps).toContain("foreign_trade_ops");
      expect(mode.dockApps).toContain("foreign_trade_ops");
    }
  });
});
