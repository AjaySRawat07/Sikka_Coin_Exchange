"use client";

import { useEffect, useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowUpRight, Loader2 } from "lucide-react";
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
import { useCreateWithdrawal } from "@/features/wallets/use-wallets";
import type { WalletDTO } from "@/types/wallet";

const withdrawFormSchema = z.object({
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
  destinationAddress: z
    .string()
    .trim()
    .min(3, "Destination address must be at least 3 characters")
    .max(255, "Destination address cannot exceed 255 characters"),
});

type WithdrawFormValues = z.infer<typeof withdrawFormSchema>;

export function WithdrawDialog({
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
  const { getKey, rotateKey } = useIdempotencyKey();
  const withdrawMutation = useCreateWithdrawal();

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    reset,
    formState: { errors },
  } = useForm<WithdrawFormValues>({
    resolver: zodResolver(withdrawFormSchema),
    defaultValues: {
      assetSymbol: defaultAsset,
      amount: "",
      destinationAddress: "",
    },
  });

  const withdrawableWallets = useMemo(
    () =>
      wallets.filter(
        (w) =>
          (w.scope ?? "STANDARD") === "STANDARD" &&
          !w.asset.isVirtual &&
          w.asset.canWithdraw !== false,
      ),
    [wallets],
  );

  const selectedSymbol = useWatch({ control, name: "assetSymbol" });
  const currentWallet = useMemo(
    () => withdrawableWallets.find((w) => w.asset.symbol === selectedSymbol),
    [withdrawableWallets, selectedSymbol],
  );

  useEffect(() => {
    if (open) {
      reset({
        assetSymbol: defaultAsset,
        amount: "",
        destinationAddress: "",
      });
      rotateKey();
    }
  }, [open, defaultAsset, reset, rotateKey]);

  async function onSubmit(values: WithdrawFormValues) {
    const requested = toDecimal(values.amount);
    const available = toDecimal(currentWallet?.available);
    if (requested && available && requested.gt(available)) {
      setError("amount", {
        type: "manual",
        message: `Exceeds available balance (${currentWallet?.available} ${selectedSymbol})`,
      });
      return;
    }

    const key = getKey();
    try {
      const result = await withdrawMutation.mutateAsync({
        payload: {
          assetSymbol: values.assetSymbol,
          amount: values.amount,
          destinationAddress: values.destinationAddress,
        },
        idempotencyKey: key,
      });
      rotateKey();
      toast.success(
        `Withdrawal locked for ${result.withdrawal.amount} ${result.withdrawal.asset.symbol}`,
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(formatApiError(error, "Withdrawal failed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100vw-24px)] border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowUpRight className="size-4 text-sell" />
            Request Withdrawal
          </DialogTitle>
          <DialogDescription>
            Send funds from your available Spot balance to a destination address.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="withdraw-asset">Asset</Label>
            <Select
              value={selectedSymbol}
              onValueChange={(value) => {
                setValue("assetSymbol", value, { shouldValidate: true });
                rotateKey();
              }}
            >
              <SelectTrigger id="withdraw-asset" className="w-full">
                <SelectValue placeholder="Choose asset" />
              </SelectTrigger>
              <SelectContent position="popper">
                {withdrawableWallets.map((w) => (
                  <SelectItem key={w.id} value={w.asset.symbol}>
                    {w.asset.symbol} ({w.available} available)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="withdraw-amount">Amount</Label>
              <button
                type="button"
                onClick={() => {
                  if (currentWallet) {
                    setValue("amount", currentWallet.available, {
                      shouldValidate: true,
                    });
                    rotateKey();
                  }
                }}
                className="font-mono text-xs text-buy hover:underline tabular-nums"
              >
                Max: {currentWallet?.available ?? "0"}
              </button>
            </div>
            <Input
              id="withdraw-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={28}
              placeholder="0.00"
              className="font-mono tabular-nums"
              {...register("amount", {
                onChange: () => rotateKey(),
              })}
            />
            {errors.amount ? (
              <p className="text-xs text-sell">{errors.amount.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="withdraw-address">Destination address</Label>
            <Input
              id="withdraw-address"
              type="text"
              autoComplete="off"
              maxLength={255}
              placeholder="bc1q... or external bank reference"
              className="font-mono text-xs"
              {...register("destinationAddress", {
                onChange: () => rotateKey(),
              })}
            />
            {errors.destinationAddress ? (
              <p className="text-xs text-sell">{errors.destinationAddress.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={withdrawMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={withdrawMutation.isPending || withdrawableWallets.length === 0}
              className="gap-2 bg-sell text-white hover:bg-sell/90"
            >
              {withdrawMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Confirm Withdrawal"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
