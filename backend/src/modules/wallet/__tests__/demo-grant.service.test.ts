import { describe, it, expect, vi, beforeEach } from "vitest";
import { LedgerEntryType, Prisma } from "@prisma/client";

const mockTx = vi.hoisted(() => ({
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
  asset: {
    findUniqueOrThrow: vi.fn(),
  },
  wallet: {
    update: vi.fn(),
  },
  ledgerEntry: {
    create: vi.fn(),
  },
}));

const mockPrisma = vi.hoisted(() => ({
  demoGrant: {
    findUnique: vi.fn(),
  },
  $transaction: vi.fn(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { DemoGrantService, WELCOME_BONUS_AMOUNT } from "../demo-grant.service.js";

describe("DemoGrantService", () => {
  const service = new DemoGrantService();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("atomically credits 100000 VUSD to DEMO wallet and records WELCOME_BONUS ledger entry once", async () => {
    mockTx.$executeRaw.mockResolvedValue(1);
    mockTx.asset.findUniqueOrThrow.mockResolvedValue({
      id: "asset-vusd",
      symbol: "VUSD",
      precision: 2,
    });
    mockTx.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "wallet-demo-vusd",
          available: new Prisma.Decimal("0"),
          locked: new Prisma.Decimal("0"),
        },
      ])
      .mockResolvedValueOnce([{ id: "grant-1" }]);
    mockTx.wallet.update.mockResolvedValue({});
    mockTx.ledgerEntry.create.mockResolvedValue({});

    const res = await service.grantWelcomeBonus("user-1");

    expect(res).toEqual({ granted: true, grantId: "grant-1" });
    expect(mockTx.wallet.update).toHaveBeenCalledWith({
      where: { id: "wallet-demo-vusd" },
      data: { available: new Prisma.Decimal("100000") },
    });
    expect(mockTx.ledgerEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          walletId: "wallet-demo-vusd",
          entryType: LedgerEntryType.WELCOME_BONUS,
          availableDelta: WELCOME_BONUS_AMOUNT,
          availableAfter: new Prisma.Decimal("100000"),
          referenceType: "DEMO_GRANT",
          referenceId: "grant-1",
          idempotencyKey: "demo-grant:user-1:welcome-bonus:ledger",
        }),
      }),
    );
  });

  it("no-ops safely when ON CONFLICT DO NOTHING reports grant already exists", async () => {
    mockTx.$executeRaw.mockResolvedValue(1);
    mockTx.asset.findUniqueOrThrow.mockResolvedValue({
      id: "asset-vusd",
      symbol: "VUSD",
      precision: 2,
    });
    mockTx.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "wallet-demo-vusd",
          available: new Prisma.Decimal("100000"),
          locked: new Prisma.Decimal("0"),
        },
      ])
      .mockResolvedValueOnce([]);

    const res = await service.grantWelcomeBonus("user-1");

    expect(res).toEqual({ granted: false, grantId: null });
    expect(mockTx.wallet.update).not.toHaveBeenCalled();
    expect(mockTx.ledgerEntry.create).not.toHaveBeenCalled();
  });

  it("formats getUserDemoGrant with asset precision or returns null when missing", async () => {
    mockPrisma.demoGrant.findUnique.mockResolvedValueOnce(null);
    expect(await service.getUserDemoGrant("user-missing")).toBeNull();

    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    mockPrisma.demoGrant.findUnique.mockResolvedValueOnce({
      id: "grant-1",
      userId: "user-1",
      walletId: "wallet-demo-vusd",
      amount: new Prisma.Decimal("100000"),
      reason: "WELCOME_BONUS",
      createdAt,
      asset: { symbol: "VUSD", precision: 2 },
    });

    expect(await service.getUserDemoGrant("user-1")).toEqual({
      id: "grant-1",
      userId: "user-1",
      walletId: "wallet-demo-vusd",
      assetSymbol: "VUSD",
      amount: "100000.00",
      reason: "WELCOME_BONUS",
      createdAt,
    });
  });
});
