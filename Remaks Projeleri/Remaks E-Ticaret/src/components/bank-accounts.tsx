"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export type BankCard = { bank: string; holder: string; iban: string; ibanText: string; color: string; ink: string; mark: string; logo: string | null };

/** Panoya kopyalar; kısa süre "Kopyalandı" gösterir. */
export function CopyButton({ value, label, className = "" }: { value: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Eski tarayıcı: geçici alan üzerinden kopyala.
      const area = document.createElement("textarea");
      area.value = value;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1800);
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`${label} kopyala`}
      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors ${done ? "bg-green-600 text-white" : "bg-ink text-white hover:bg-ink/85"} ${className}`}
    >
      {done ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      <span aria-live="polite">{done ? "Kopyalandı" : "Kopyala"}</span>
    </button>
  );
}

/** Havale/EFT hesap kartları: banka logosu, hesap adı ve IBAN, her birinde kopyalama. */
export function BankAccounts({ accounts }: { accounts: BankCard[] }) {
  return (
    <ul className="grid gap-3 xl:grid-cols-2">
      {accounts.map((account) => (
        <li key={account.iban} className="overflow-hidden rounded-[22px] bg-white shadow-lg shadow-black/5 ring-1 ring-black/5">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-3" style={{ background: account.color, color: account.ink }}>
            {account.logo ? (
              <span className="flex h-10 items-center rounded-lg bg-white px-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={account.logo} alt={account.bank} className="h-7 w-auto max-w-[150px] object-contain" />
              </span>
            ) : (
              <span className="font-display text-[22px] leading-none font-bold tracking-tight">{account.mark}</span>
            )}
            <span className="text-[13px] font-medium opacity-85">{account.logo ? account.bank : "Havale / EFT"}</span>
          </div>

          <div className="divide-y divide-line px-4">
            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-[13px] text-muted">Hesap adı</p>
                <p className="truncate text-[16px] font-semibold">{account.holder}</p>
              </div>
              <CopyButton value={account.holder} label="Hesap adını" />
            </div>
            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-[13px] text-muted">IBAN</p>
                <p className="price text-[15px] font-semibold break-words 2xl:text-[17px]">{account.ibanText}</p>
              </div>
              <CopyButton value={account.iban} label="IBAN'ı" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
