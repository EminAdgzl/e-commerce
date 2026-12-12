"use client";

import { Check, ListPlus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { addToRegistryAction } from "@/app/(store)/registry-actions";

/** "Ev listeme ekle": seçili renk/ölçü ve adetle. Giriş yoksa girişe yönlendirir. */
export function RegistryButton({ variantId, quantity, productPath }: { variantId: number; quantity: number; productPath: string }) {
  const [state, setState] = useState<"idle" | "done" | "login" | string>("idle");
  const [pending, startTransition] = useTransition();
  if (state === "login") {
    return (
      <Link href={`/giris?sonra=${encodeURIComponent(productPath)}`} className="btn btn-ghost min-h-11 flex-1 text-[14px]">
        Listeye eklemek için giriş yap
      </Link>
    );
  }
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await addToRegistryAction(variantId, quantity);
            setState(result.needsLogin ? "login" : (result.error ?? "done"));
          })
        }
        className={`btn min-h-11 w-full text-[14px] ${state === "done" ? "bg-green-50 text-stock" : "btn-ghost"}`}
      >
        {state === "done" ? <Check aria-hidden className="size-4" /> : <ListPlus aria-hidden className="size-4" />}
        {state === "done" ? "Ev listene eklendi" : "Ev listeme ekle"}
      </button>
      {state === "done" && <Link href="/hesabim/ev-listem" className="mt-1 text-center text-[12px] font-medium underline">Listeni gör ve paylaş</Link>}
      {state !== "idle" && state !== "done" && <span role="alert" className="mt-1 text-[12px] text-danger">{state}</span>}
    </span>
  );
}
