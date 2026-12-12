import type { Metadata } from "next";
import { listRedirects } from "@/app/admin/settings-actions";
import { SettingsForm } from "@/components/admin/settings-form";
import { requireAdmin } from "@/lib/auth";
import { getSiteSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Ayarlar" };

export default async function SettingsPage() {
  await requireAdmin("settings");
  const [site, redirects] = await Promise.all([getSiteSettings(), listRedirects()]);
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-semibold">Ayarlar</h1>
      <SettingsForm key={JSON.stringify(redirects.length)} initial={site} redirects={redirects.map((r) => ({ id: r.id, fromPath: r.fromPath, toPath: r.toPath }))} />
    </>
  );
}
