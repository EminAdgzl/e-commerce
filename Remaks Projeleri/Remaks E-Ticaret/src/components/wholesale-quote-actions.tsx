"use client";

import { CheckCircle2, Printer } from "lucide-react";
import { useState, useTransition } from "react";
import { acceptWholesaleAction } from "@/app/(store)/wholesale-actions";

/** Teklif sayfasındaki düğmeler: onayla ve yazdır / PDF olarak kaydet. */
export function WholesaleQuoteActions({ token, canAccept, accepted }: { token: string; canAccept: boolean; accepted: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(accepted);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-2 pt-2 print:hidden">
      {done ? (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-stock px-3 py-2.5 text-[15px] font-semibold text-white">
          <CheckCircle2 aria-hidden className="size-5" /> Teklifi onayladın. Ödeme ve sevkiyat için seni arayacağız.
        </p>
      ) : (
        canAccept && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await acceptWholesaleAction(token);
                if (result.error) setError(result.error);
                else setDone(true);
              })
            }
            className="btn min-h-[52px] w-full bg-stock text-base text-white hover:bg-[#166534]"
          >
            <CheckCircle2 aria-hidden className="size-5" /> {pending ? "Onaylanıyor" : "Teklifi onayla"}
          </button>
        )
      )}
      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
      <button type="button" onClick={() => window.print()} className="btn btn-ghost min-h-11 w-full">
        <Printer aria-hidden className="size-4" /> Yazdır / PDF kaydet
      </button>
    </div>
  );
}
