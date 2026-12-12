"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMascotShake } from "./auth-scene";
import { useFormAction } from "./use-form-action";

import {
  changePasswordAction,
  loginAction,
  registerAction,
  requestResetAction,
  resetPasswordAction,
  saveAddressAction,
  updateProfileAction,
  type FormState,
} from "@/app/(store)/actions";

const initial: FormState = { error: null };

function Field({ label, hint, ...props }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input {...props} className="field mt-1 font-normal" />
      {hint && <span className="mt-1 block text-[13px] font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function PasswordField({ label, hint, ...props }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="block text-sm font-medium">
      <label htmlFor={props.name}>{label}</label>
      <div data-password-field className="relative mt-1">
        <input {...props} id={props.name} type={visible ? "text" : "password"} className="field pr-12 font-normal" />
        <button
          type="button"
          aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted hover:text-ink"
        >
          {visible ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
        </button>
      </div>
      {hint && <span className="mt-1 block text-[13px] font-normal text-muted">{hint}</span>}
    </div>
  );
}

function Feedback({ state, success }: { state: FormState; success?: string }) {
  const shake = useMascotShake();
  useEffect(() => {
    if (state.error) shake();
  }, [state, shake]);
  if (state.error) return <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-danger">{state.error}</p>;
  if (state.done && success) return <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-medium text-stock">{success}</p>;
  return null;
}

export function LoginForm({ returnTo, notice }: { returnTo: string; notice?: string }) {
  const { state, onSubmit, pending } = useFormAction(loginAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="sonra" value={returnTo} />
      {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-medium text-stock">{notice}</p>}
      <Field label="E-posta" name="email" type="email" required autoComplete="email" />
      <PasswordField label="Şifre" name="password" required autoComplete="current-password" />
      <Feedback state={state} />
      <button type="submit" disabled={pending} className="btn btn-primary w-full">{pending ? "Giriş yapılıyor" : "Giriş yap"}</button>
      <div className="flex justify-between gap-3 text-sm">
        <Link href="/sifremi-unuttum" className="underline">Şifremi unuttum</Link>
        <Link href={`/kayit?sonra=${encodeURIComponent(returnTo)}`} className="font-medium underline">Üye ol</Link>
      </div>
    </form>
  );
}

export function RegisterForm({ returnTo }: { returnTo: string }) {
  const { state, onSubmit, pending } = useFormAction(registerAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="sonra" value={returnTo} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ad" name="firstName" required autoComplete="given-name" />
        <Field label="Soyad" name="lastName" required autoComplete="family-name" />
      </div>
      <Field label="E-posta" name="email" type="email" required autoComplete="email" />
      <PasswordField label="Şifre" name="password" required minLength={8} autoComplete="new-password" hint="En az 8 karakter" />
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" name="kvkk" required className="mt-0.5 size-[18px] shrink-0 accent-brand" />
        <span><Link href="/yasal/aydinlatma" target="_blank" className="underline">Aydınlatma metnini</Link> okudum.</span>
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" name="marketing" className="mt-0.5 size-[18px] shrink-0 accent-brand" />
        <span>Kampanya ve indirimlerden e-posta ile haberdar olmak istiyorum. (İsteğe bağlı)</span>
      </label>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className="btn btn-primary w-full">{pending ? "Hesap açılıyor" : "Üye ol"}</button>
      <p className="text-center text-sm">
        Hesabın var mı? <Link href={`/giris?sonra=${encodeURIComponent(returnTo)}`} className="font-medium underline">Giriş yap</Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const { state, onSubmit, pending } = useFormAction(requestResetAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label="E-posta" name="email" type="email" required autoComplete="email" />
      <Feedback state={state} success="Bu e-posta ile bir hesap varsa şifre yenileme bağlantısı gönderdik." />
      <button type="submit" disabled={pending} className="btn btn-primary w-full">Bağlantı gönder</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const { state, onSubmit, pending } = useFormAction(resetPasswordAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <PasswordField label="Yeni şifre" name="password" required minLength={8} autoComplete="new-password" hint="En az 8 karakter" />
      <Feedback state={state} />
      <button type="submit" disabled={pending} className="btn btn-primary w-full">Şifreyi yenile</button>
    </form>
  );
}

export function ProfileForm({ customer, birthdayGift = 0 }: { customer: { firstName: string; lastName: string; email: string; phone: string | null; marketing: boolean; birthDate?: string | null }; birthdayGift?: number }) {
  const { state, onSubmit, pending } = useFormAction(updateProfileAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ad" name="firstName" required defaultValue={customer.firstName} />
        <Field label="Soyad" name="lastName" required defaultValue={customer.lastName} />
      </div>
      <Field label="E-posta" value={customer.email} readOnly disabled />
      <Field label="Telefon" name="phone" type="tel" defaultValue={customer.phone ?? ""} placeholder="0532 123 45 67" />
      <Field
        label="Doğum günü (isteğe bağlı)"
        name="birthDate"
        type="date"
        defaultValue={customer.birthDate ?? ""}
        max={new Date().toISOString().slice(0, 10)}
        hint={birthdayGift > 0 ? `Doğum gününde Remi'den ${birthdayGift} RemiPara hediye. Yılı paylaşmak istemezsen 2000 seçebilirsin.` : undefined}
      />
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" name="marketing" defaultChecked={customer.marketing} className="mt-0.5 size-[18px] shrink-0 accent-brand" />
        <span>Kampanya ve indirimlerden e-posta ile haberdar olmak istiyorum.</span>
      </label>
      <Feedback state={state} success="Bilgilerin kaydedildi." />
      <button type="submit" disabled={pending} className="btn btn-primary">Bilgileri kaydet</button>
    </form>
  );
}

export function PasswordForm() {
  const { state, onSubmit, pending } = useFormAction(changePasswordAction, initial);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label="Mevcut şifre" name="current" type="password" required autoComplete="current-password" />
      <Field label="Yeni şifre" name="next" type="password" required minLength={8} autoComplete="new-password" hint="En az 8 karakter" />
      <Feedback state={state} success="Şifren değiştirildi." />
      <button type="submit" disabled={pending} className="btn btn-primary">Şifreyi değiştir</button>
    </form>
  );
}

export function AddressForm() {
  const { state, onSubmit, pending } = useFormAction(saveAddressAction, initial);
  const formRef = useRef<HTMLFormElement>(null);
  // Adres eklenince form yeni adres için boşalır; hatada yazılanlar kalır.
  useEffect(() => {
    if (state.done) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} onSubmit={onSubmit} className="grid gap-3 md:grid-cols-2">
      <Field label="Adres başlığı" name="title" required placeholder="Ev, iş" />
      <Field label="Ad soyad" name="fullName" required autoComplete="name" />
      <Field label="Telefon" name="phone" type="tel" required placeholder="0532 123 45 67" autoComplete="tel" />
      <Field label="İl" name="city" required autoComplete="address-level1" />
      <Field label="İlçe" name="district" required autoComplete="address-level2" />
      <label className="block text-sm font-medium md:col-span-2">
        Açık adres
        <textarea name="line" required rows={2} autoComplete="street-address" className="field mt-1 font-normal" />
      </label>
      <div className="space-y-2 md:col-span-2">
        <Feedback state={state} success="Adres eklendi." />
        <button type="submit" disabled={pending} className="btn btn-primary">Adres ekle</button>
      </div>
    </form>
  );
}
