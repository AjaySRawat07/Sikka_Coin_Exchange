"use client";

import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowDownLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useIdempotencyKey } from "@/hooks/use-idempotency-key";
import { formatApiError } from "@/lib/api-client";
import { toDecimal } from "@/lib/decimal";
import { useCreateDeposit } from "@/features/wallets/use-wallets";
import type { WalletDTO } from "@/types/wallet";

const depositFormSchema = z.object({
  assetSymbol: z.string().min(1, "Select an asset"),
  amount: z
    .string()
    .trim()
    .regex(
      /^\d{1,18}(\.\d{1,18})?$/,
      "Enter a positive decimal amount (up to 18 decimals)",
    )
    .refine((val) => {
      const dec = toDecimal(val);
      return dec !== null && dec.gt(0);
    }, "Amount must be greater than zero"),
});

type DepositFormValues = z.infer<typeof depositFormSchema>;

const FALLBACK_STANDARD_ASSETS = [
  "USDT",
  "INR",
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "ADA",
  "DOGE",
  "LTC",
];

export function DepositDialog({
  open,
  onOpenChange,
  wallets,
  defaultAsset = "USDT",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallets: WalletDTO[];
  defaultAsset?: string;
}) {
  const depositableSymbols = Array.from(
    new Set([
      ...wallets
        .filter(
          (w) =>
            (w.scope ?? "STANDARD") === "STANDARD" &&
            !w.asset.isVirtual &&
            w.asset.canDeposit !== false,
        )
        .map((w) => w.asset.symbol),
      ...FALLBACK_STANDARD_ASSETS,
    ]),
  );
  const { getKey, rotateKey } = useIdempotencyKey();
  const depositMutation = useCreateDeposit();

  const {
    register,
    control,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<DepositFormValues>({
    resolver: zodResolver(depositFormSchema),
    defaultValues: {
      assetSymbol: defaultAsset,
      amount: "",
    },
  });

  const selectedSymbol = useWatch({ control, name: "assetSymbol" });

  useEffect(() => {
    if (open) {
      reset({ assetSymbol: defaultAsset, amount: "" });
      rotateKey();
    }
  }, [open, defaultAsset, reset, rotateKey]);

  async function onSubmit(values: DepositFormValues) {
    const key = getKey();
    try {
      const result = await depositMutation.mutateAsync({
        payload: {
          assetSymbol: values.assetSymbol,
          amount: values.amount,
        },
        idempotencyKey: key,
      });
      rotateKey();
      toast.success(
        `Deposited ${result.deposit.amount} ${result.deposit.asset.symbol}`,
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(formatApiError(error, "Deposit failed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-24px)] border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowDownLeft className="size-4 text-buy" />
            Deposit Funds
          </DialogTitle>
          <DialogDescription>
            Add funds directly to your Spot wallet balance.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="deposit-asset">Asset</Label>
            <Select
              value={selectedSymbol}
              onValueChange={(value) => {
                setValue("assetSymbol", value, { shouldValidate: true });
                rotateKey();
              }}
            >
              <SelectTrigger id="deposit-asset" className="w-full">
                <SelectValue placeholder="Choose asset" />
              </SelectTrigger>
              <SelectContent position="popper">
                {depositableSymbols.map((symbol) => (
                  <SelectItem key={symbol} value={symbol}>
                    {symbol}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.assetSymbol ? (
              <p className="text-xs text-sell">{errors.assetSymbol.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="deposit-amount">Amount</Label>
            <Input
              id="deposit-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={28}
              placeholder={selectedSymbol === "BTC" ? "0.25" : "1000"}
              className="font-mono tabular-nums"
              {...register("amount", {
                onChange: () => rotateKey(),
              })}
            />
            {errors.amount ? (
              <p className="text-xs text-sell">{errors.amount.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={depositMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={depositMutation.isPending}
              className="gap-2 bg-buy text-primary-foreground hover:bg-buy/90"
            >
              {depositMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Processing...
                </>
              ) : (
                "Confirm Deposit"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
