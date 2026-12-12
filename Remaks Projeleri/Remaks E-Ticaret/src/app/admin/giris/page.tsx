"use client";

import { CircleHelp, Lock, PackageCheck, Tags } from "lucide-react";
import { useActionState } from "react";
import { MiniCabinet } from "@/components/mascot-art";
import { login, type FormState } from "../actions";

const initial: FormState = { error: null };

const HIGHLIGHTS = [
  { Icon: PackageCheck, text: "Bugün bekleyen siparişler ana sayfada, tek tıkla hazırlanır." },
  { Icon: Tags, text: "Fiyat, eski fiyat ve stok listede doğrudan değişir." },
  { Icon: CircleHelp, text: "Takıldığın her sayfada \"Nasıl kullanılır?\" düğmesine bas, adım adım anlatayım." },
];

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, initial);
  return (
    <main className="grid min-h-screen bg-[#f6f5f2] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Karşılama: maskot ve panelin kısa tanıtımı. */}
      <section className="relative hidden overflow-hidden bg-[#1c1917] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Remaks" width={451} height={96} className="block h-9 w-auto max-w-none self-start" />
        <div className="max-w-md">
          <div className="w-28">
            <MiniCabinet gaze={{ x: 3, y: 2 }} wink={false} talking eating={false} sleeping={false} />
          </div>
          <h2 className="mt-6 font-display text-4xl leading-tight font-semibold">Ben Remi. Hoş geldin, bugün neler yapacağız?</h2>
          <ul className="mt-6 space-y-3">
            {HIGHLIGHTS.map(({ Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-[15px] leading-snug text-white/80">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#e0a93b]">
                  <Icon aria-hidden className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[13px] text-white/45">Remaks yönetim paneli</p>
        <span aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full border-[40px] border-[#e0a93b]/10" />
      </section>

      <section className="flex items-center justify-center p-4 sm:p-8">
        <form action={action} className="w-full max-w-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Remaks" width={451} height={96} className="mx-auto mb-8 block h-10 w-auto lg:hidden" />
          <h1 className="font-display text-3xl font-semibold">Panele giriş</h1>
          <p className="mt-1 text-[15px] text-muted">Personel hesabınla giriş yap.</p>
          <div className="mt-6 rounded-[24px] border border-line bg-white p-6 shadow-sm">
            <label className="block text-sm font-semibold">
              E-posta
              <input name="email" type="email" autoComplete="username" placeholder="ad@remaksmobilya.com" className="field mt-1.5 font-normal" />
              <span className="mt-1 block text-[13px] font-normal text-muted">İşletme sahibi girişinde boş bırak.</span>
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Şifre
              <input name="password" type="password" required autoComplete="current-password" className="field mt-1.5 font-normal" />
            </label>
            {state.error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-2.5 text-sm text-danger">{state.error}</p>}
            <button type="submit" disabled={pending} className="btn btn-primary mt-5 min-h-12 w-full text-base">
              <Lock aria-hidden className="size-4" />
              {pending ? "Giriş yapılıyor" : "Giriş yap"}
            </button>
          </div>
          <p className="mt-4 text-center text-[13px] text-muted">Şifreni unuttuysan işletme sahibinden yenisini iste.</p>
        </form>
      </section>
    </main>
  );
}
