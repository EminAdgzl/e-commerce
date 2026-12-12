// İstemci ve sunucuda ortak: menü ve yetki kontrolü aynı listeyi kullanır.
export const PERMISSIONS = ["orders", "returns", "products", "promotions", "customers", "content", "reports", "settings", "staff"] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type StaffRole = "owner" | "manager" | "warehouse" | "marketing" | "accounting";

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: "Sahip",
  manager: "Yönetici",
  warehouse: "Depo",
  marketing: "Pazarlama",
  accounting: "Muhasebe",
};

const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: PERMISSIONS.filter((p) => p !== "staff"),
  warehouse: ["orders", "returns", "products"],
  marketing: ["products", "promotions", "customers", "content", "reports"],
  accounting: ["orders", "returns", "customers", "reports"],
};

export function can(role: StaffRole, permission: Permission) {
  return ROLE_PERMISSIONS[role].includes(permission);
}
