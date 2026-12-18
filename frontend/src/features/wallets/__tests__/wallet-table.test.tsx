import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { WalletTable } from "../wallet-table";
import type { WalletDTO } from "@/types/wallet";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));

const walletsFixture: WalletDTO[] = [
  {
    id: "w-demo-vusd",
    userId: "u-1",
    scope: "DEMO",
    asset: {
      id: "a-vusd",
      symbol: "VUSD",
      name: "Virtual USD",
      type: "FIAT",
      precision: 2,
      isActive: true,
      isVirtual: true,
      canDeposit: false,
      canWithdraw: false,
      logoSymbol: "USD",
    },
    available: "100000.00",
    locked: "0.00",
    total: "100000.00",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "w-spot-usdt",
    userId: "u-1",
    scope: "STANDARD",
    asset: {
      id: "a-usdt",
      symbol: "USDT",
      name: "Tether USD",
      type: "CRYPTO",
      precision: 6,
      isActive: true,
      isVirtual: false,
      canDeposit: true,
      canWithdraw: true,
      logoSymbol: "USDT",
    },
    available: "250.000000",
    locked: "0.000000",
    total: "250.000000",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("WalletTable DEMO vs SPOT safety", () => {
  it("omits Deposit/Withdraw actions on virtual DEMO wallets while rendering them on eligible SPOT wallets", () => {
    render(
      React.createElement(WalletTable, {
        wallets: walletsFixture,
        onDeposit: vi.fn(),
        onWithdraw: vi.fn(),
      }),
    );

    expect(screen.getAllByText("VUSD").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("USDT").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("NON-WITHDRAWABLE")).not.toBeInTheDocument();
    expect(screen.queryByText("SIMULATED LEDGER")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Deposit$/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Withdraw$/i })).toHaveLength(1);
  });

  it("masks balance strings when hideBalances is enabled", () => {
    render(
      React.createElement(WalletTable, {
        wallets: walletsFixture,
        hideBalances: true,
      }),
    );

    expect(screen.queryByText("$100,000.00")).not.toBeInTheDocument();
    expect(screen.getAllByText("••••••••").length).toBeGreaterThanOrEqual(2);
  });
});
