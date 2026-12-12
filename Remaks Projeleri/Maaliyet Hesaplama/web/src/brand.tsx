import { cx } from "./ui.tsx";

const LOGOS: Record<string, string> = {
  trendyol: "/logos/trendyol.png", hepsiburada: "/logos/hepsiburada.png", n11: "/logos/n11.png",
  pttavm: "/logos/pttavm.png", idefix: "/logos/idefix.png", koctas: "/logos/koctas.png",
};

export const MP_COLORS: Record<string, string> = {
  trendyol: "#f27a1a", hepsiburada: "#ff6000", n11: "#7b2cbf", pttavm: "#f5b800", idefix: "#d61f69", koctas: "#e30613",
};

export function MpLogo({ code, name, size = 28, className }: { code: string; name?: string; size?: number; className?: string }) {
  const src = LOGOS[code];
  if (!src) {
    return (
      <span className={cx("inline-grid place-items-center rounded-lg text-white font-semibold", className)}
        style={{ width: size, height: size, background: MP_COLORS[code] ?? "#64748b", fontSize: size * 0.42 }}>
        {(name ?? code).slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={src} alt={name ?? code} title={name} width={size} height={size}
    className={cx("rounded-lg object-contain bg-white shrink-0 ring-1 ring-black/5", className)} style={{ width: size, height: size }} />;
}
