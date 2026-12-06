import { describe, it, expect } from "vitest";
import { BookRegistry } from "../book-registry.js";

describe("BookRegistry", () => {
  it("serializes concurrent async operations on the same market and recovers if one rejects", async () => {
    const registry = new BookRegistry();
    const events: string[] = [];

    const first = registry.runSerialized("BTC_USDT", async () => {
      events.push("first:start");
      await new Promise((r) => setTimeout(r, 25));
      events.push("first:end");
      return 1;
    });

    const failing = registry
      .runSerialized("BTC_USDT", async () => {
        events.push("failing");
        throw new Error("boom");
      })
      .catch(() => "recovered");

    const third = registry.runSerialized("BTC_USDT", async () => {
      events.push("third");
      return 3;
    });

    expect(await Promise.all([first, failing, third])).toEqual([1, "recovered", 3]);
    expect(events).toEqual(["first:start", "first:end", "failing", "third"]);
  });
});
