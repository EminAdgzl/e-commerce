"use client";

import { createContext, useContext } from "react";
import type { SiteSettings } from "@/lib/settings";

export type StoreConfig = {
  freeShipMinKurus: number;
  installments: SiteSettings["installments"];
  whatsapp: string;
};

const ConfigContext = createContext<StoreConfig>({ freeShipMinKurus: 0, installments: { enabled: false, rows: [], note: "" }, whatsapp: "" });

export function StoreConfigProvider({ value, children }: { value: StoreConfig; children: React.ReactNode }) {
  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export const useStoreConfig = () => useContext(ConfigContext);
