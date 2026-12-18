import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  AssetType,
  LedgerEntryType,
  OrderSide,
  OrderStatus,
  OrderType,
  Prisma,
  WalletScope,
} from "@prisma/client";

const mockTx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  order: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  wallet: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  ledgerEntry: {
    create: vi.fn(),
  },
}));

const mockPrisma = vi.hoisted(() => ({
  $transaction: vi.fn((cb: (tx: typeof mockTx) => unknown) => cb(mockTx)),
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { orderRepository } from "../order.repository.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../../utils/errors.js";

const usdtAsset = { id: "asset-usdt", symbol: "USDT", name: "Tether USD", precision: 6 };

describe("OrderRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation((cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  });

  it("placeLimitOrder locks wallet FOR UPDATE, creates OPEN order, updates wallet, and writes ORDER_LOCK", async () => {
    mockTx.$queryRaw.mockResolvedValue([
      { id: "w-usdt", available: new Prisma.Decimal("1000"), locked: new Prisma.Decimal("0") },
    ]);
    mockTx.order.findUnique.mockResolvedValue(null);
    mockTx.order.create.mockResolvedValue({
      id: "ord-1",
      userId: "user-1",
      marketId: "mkt-btc",
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      status: OrderStatus.OPEN,
      price: new Prisma.Decimal("50000"),
      quantity: new Prisma.Decimal("0.01"),
      filledQuantity: new Prisma.Decimal("0"),
      lockedAssetId: "asset-usdt",
      lockedAmount: new Prisma.Decimal("500.5"),
      remainingLockedAmount: new Prisma.Decimal("500.5"),
      idempotencyKey: "ord-k1",
      sequence: 1n,
      cancelledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      market: { symbol: "BTC_USDT" },
      lockedAsset: usdtAsset,
    });
    mockTx.wallet.update.mockResolvedValue({
      id: "w-usdt",
      userId: "user-1",
      assetId: "asset-usdt",
      available: new Prisma.Decimal("499.5"),
      locked: new Prisma.Decimal("500.5"),
      createdAt: new Date(),
      updatedAt: new Date(),
      asset: { ...usdtAsset, type: AssetType.CRYPTO, isActive: true },
    });
    mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-1" });

    const res = await orderRepository.placeLimitOrder({
      userId: "user-1",
      marketId: "mkt-btc",
      marketSymbol: "BTC_USDT",
      side: OrderSide.BUY,
      price: new Prisma.Decimal("50000"),
      quantity: new Prisma.Decimal("0.01"),
      lockedAssetId: "asset-usdt",
      lockedAssetSymbol: "USDT",
      requiredLock: new Prisma.Decimal("500.5"),
      idempotencyKey: "ord-k1",
    });

    expect(res.alreadyExisted).toBe(false);
    expect(mockTx.wallet.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          available: new Prisma.Decimal("499.5"),
          locked: new Prisma.Decimal("500.5"),
        },
      }),
    );
    expect(mockTx.ledgerEntry.create.mock.calls[0]?.[0]?.data).toMatchObject({
      entryType: LedgerEntryType.ORDER_LOCK,
      availableDelta: new Prisma.Decimal("-500.5"),
      lockedDelta: new Prisma.Decimal("500.5"),
      referenceType: "ORDER",
      referenceId: "ord-1",
      idempotencyKey: "order:ord-1:lock",
    });
  });

  it("placeLimitOrder rejects insufficient balance before creating order", async () => {
    mockTx.$queryRaw.mockResolvedValue([
      { id: "w-usdt", available: new Prisma.Decimal("100"), locked: new Prisma.Decimal("0") },
    ]);
    mockTx.order.findUnique.mockResolvedValue(null);

    await expect(
      orderRepository.placeLimitOrder({
        userId: "user-1",
        marketId: "mkt-btc",
        marketSymbol: "BTC_USDT",
        side: OrderSide.BUY,
        price: new Prisma.Decimal("50000"),
        quantity: new Prisma.Decimal("0.01"),
        lockedAssetId: "asset-usdt",
        lockedAssetSymbol: "USDT",
        requiredLock: new Prisma.Decimal("500.5"),
        idempotencyKey: "ord-low",
      }),
    ).rejects.toThrow(BadRequestError);

    expect(mockTx.order.create).not.toHaveBeenCalled();
  });

  it("cancelOrder locks Order first, refunds remainingLockedAmount to available, and writes ORDER_UNLOCK", async () => {
    mockTx.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "ord-1",
          user_id: "user-1",
          status: OrderStatus.PARTIALLY_FILLED,
          locked_asset_id: "asset-usdt",
          remaining_locked_amount: new Prisma.Decimal("250.25"),
          market_scope: WalletScope.STANDARD,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "w-usdt",
          available: new Prisma.Decimal("499.5"),
          locked: new Prisma.Decimal("250.25"),
        },
      ]);

    mockTx.order.update.mockResolvedValue({
      id: "ord-1",
      userId: "user-1",
      marketId: "mkt-btc",
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      status: OrderStatus.CANCELLED,
      price: new Prisma.Decimal("50000"),
      quantity: new Prisma.Decimal("0.01"),
      filledQuantity: new Prisma.Decimal("0.005"),
      lockedAssetId: "asset-usdt",
      lockedAmount: new Prisma.Decimal("500.5"),
      remainingLockedAmount: new Prisma.Decimal("0"),
      idempotencyKey: "ord-k1",
      sequence: 1n,
      cancelledAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      market: { symbol: "BTC_USDT" },
      lockedAsset: usdtAsset,
    });
    mockTx.wallet.update.mockResolvedValue({
      id: "w-usdt",
      userId: "user-1",
      assetId: "asset-usdt",
      available: new Prisma.Decimal("749.75"),
      locked: new Prisma.Decimal("0"),
      createdAt: new Date(),
      updatedAt: new Date(),
      asset: { ...usdtAsset, type: AssetType.CRYPTO, isActive: true },
    });
    mockTx.ledgerEntry.create.mockResolvedValue({ id: "le-2" });

    const res = await orderRepository.cancelOrder("ord-1", "user-1");

    expect(res.order.status).toBe(OrderStatus.CANCELLED);
    expect(mockTx.wallet.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          available: new Prisma.Decimal("749.75"),
          locked: new Prisma.Decimal("0"),
        },
      }),
    );
    expect(mockTx.ledgerEntry.create.mock.calls[0]?.[0]?.data).toMatchObject({
      entryType: LedgerEntryType.ORDER_UNLOCK,
      availableDelta: new Prisma.Decimal("250.25"),
      lockedDelta: new Prisma.Decimal("-250.25"),
      idempotencyKey: "order:ord-1:unlock",
    });
  });

  it("cancelOrder throws NotFoundError for another user and ConflictError when already cancelled", async () => {
    mockTx.$queryRaw.mockResolvedValueOnce([
      {
        id: "ord-1",
        user_id: "bob-id",
        status: OrderStatus.OPEN,
        locked_asset_id: "asset-usdt",
        remaining_locked_amount: new Prisma.Decimal("500"),
        market_scope: WalletScope.STANDARD,
      },
    ]);
    await expect(orderRepository.cancelOrder("ord-1", "alice-id")).rejects.toThrow(NotFoundError);

    mockTx.$queryRaw.mockResolvedValueOnce([
      {
        id: "ord-1",
        user_id: "alice-id",
        status: OrderStatus.CANCELLED,
        locked_asset_id: "asset-usdt",
        remaining_locked_amount: new Prisma.Decimal("0"),
        market_scope: WalletScope.STANDARD,
      },
    ]);
    await expect(orderRepository.cancelOrder("ord-1", "alice-id")).rejects.toThrow(ConflictError);
  });
});
