// Panel formu da kullanır: veritabanına dokunmaz.
export const BANNER_TONES = {
  orman: { label: "Orman yeşili", className: "bg-[#2f4238] text-white", art: "#c08a4e", hex: "#2f4238" },
  altin: { label: "Altın", className: "bg-accent text-white", art: "#f1efea", hex: "#a16207" },
  tas: { label: "Taş siyahı", className: "bg-brand text-white", art: "#b59a6e", hex: "#1c1917" },
  kil: { label: "Kil", className: "bg-[#e3cfc0] text-ink", art: "#3d4347", hex: "#e3cfc0" },
} as const;

export const INFO_ICONS = ["truck", "factory", "package", "shield", "undo", "card", "phone"] as const;
