// Remaks Maliyet — API + arayüz sunucusu
import express from "express";
import type { Request, Response, NextFunction } from "express";
import fs from "node:fs";
import path from "node:path";
import { db, tx, audit, getItems, getSettings, setSetting, getMarketplaces, rowToMarketplace, ROOT } from "./db.ts";
import {
  loadUser, requireLogin, requireRole, verifyPassword, hashPassword, createSession, setSessionCookie,
  clearSession, randomPassword, can,
} from "./auth.ts";
import { allSummaries, loadCtx, summarize, modelCost } from "./calc.ts";
import type { ModelRow, ListingRow } from "./calc.ts";
import { buildWorkbook, importWorkbook } from "./excel.ts";
import type { RecipeItem, Role } from "../shared/types.ts";
import { desiFromDims } from "../shared/pricing.ts";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(loadUser);

// ---------- yardımcılar ----------
class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}
const bad = (msg: string) => new HttpError(400, msg);
const num = (v: unknown, name: string, opt: { min?: number; max?: number; nullable?: boolean } = {}): number | null => {
  if ((v === null || v === undefined || v === "") && opt.nullable) return null;
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  if (typeof n !== "number" || !isFinite(n)) throw bad(`${name} geçerli bir sayı olmalı`);
  if (opt.min != null && n < opt.min) throw bad(`${name} en az ${opt.min} olmalı`);
  if (opt.max != null && n > opt.max) throw bad(`${name} en fazla ${opt.max} olmalı`);
  return n;
};
const str = (v: unknown, name: string, max = 300, required = true): string => {
  if (typeof v !== "string" || (required && !v.trim())) throw bad(`${name} boş olamaz`);
  if (v.length > max) throw bad(`${name} çok uzun`);
  return v.trim();
};
const wrap = (fn: (req: Request, res: Response) => unknown) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = fn(req, res);
      if (r instanceof Promise) r.catch(next);
    } catch (e) { next(e); }
  };
const idParam = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw bad("Geçersiz kimlik");
  return id;
};
const getModelRow = (id: number) => {
  const m = db.prepare("SELECT * FROM models WHERE id=?").get(id) as unknown as ModelRow | undefined;
  if (!m) throw new HttpError(404, "Model bulunamadı");
  return { ...m };
};
const listingsOf = (id: number) =>
  (db.prepare("SELECT * FROM listings WHERE model_id=? ORDER BY marketplace_code, name").all(id) as unknown as ListingRow[])
    .map((l) => ({ ...l }));

// ---------- oturum ----------
const loginAttempts = new Map<string, { n: number; until: number }>();

app.post("/api/login", wrap((req, res) => {
  const ip = req.ip ?? "?";
  const a = loginAttempts.get(ip);
  if (a && a.until > Date.now()) throw new HttpError(429, "Çok fazla deneme. 5 dakika sonra tekrar deneyin.");
  const username = str(req.body?.username, "Kullanıcı adı", 50);
  const password = str(req.body?.password, "Şifre", 200);
  const u = db.prepare("SELECT * FROM users WHERE username=? AND active=1").get(username) as Record<string, unknown> | undefined;
  if (!u || !verifyPassword(password, u.pass_hash as string)) {
    const n = (a?.n ?? 0) + 1;
    loginAttempts.set(ip, { n, until: n >= 8 ? Date.now() + 5 * 60e3 : 0 });
    throw new HttpError(401, "Kullanıcı adı veya şifre hatalı");
  }
  loginAttempts.delete(ip);
  setSessionCookie(res, createSession(u.id as number));
  audit({ id: u.id as number, username }, "giriş", "kullanıcı", u.id as number);
  res.json({ ok: true });
}));

app.post("/api/logout", (req, res) => { clearSession(req, res); res.json({ ok: true }); });

app.get("/api/me", requireLogin, (req, res) => res.json(req.user));

app.post("/api/me/password", requireLogin, wrap((req, res) => {
  const oldPw = str(req.body?.old, "Mevcut şifre", 200);
  const newPw = str(req.body?.new, "Yeni şifre", 200);
  if (newPw.length < 8) throw bad("Yeni şifre en az 8 karakter olmalı");
  const u = db.prepare("SELECT pass_hash FROM users WHERE id=?").get(req.user!.id) as { pass_hash: string };
  if (!verifyPassword(oldPw, u.pass_hash)) throw bad("Mevcut şifre hatalı");
  db.prepare("UPDATE users SET pass_hash=?, must_change=0 WHERE id=?").run(hashPassword(newPw), req.user!.id);
  audit(req.user!, "şifre değiştirdi", "kullanıcı", req.user!.id);
  res.json({ ok: true });
}));

app.use("/api", requireLogin);
// ilk girişte şifre değiştirilmeden başka işlem yapılamaz
app.use("/api", (req, res, next) => {
  if (req.user?.must_change) return res.status(403).json({ error: "Önce şifrenizi değiştirmeniz gerekiyor" });
  next();
});

// ---------- meta (hesap için gereken her şey) ----------
const DEFAULT_CATEGORIES = ["Askılık & Ayakkabılık", "Ayakkabılık", "Banyo Dolabı", "Çalışma Masası", "Çamaşır Makinesi Dolabı",
  "Çok Amaçlı Dolap", "Duvar Rafı", "Kitaplık", "Komodin", "Mutfak Rafı", "Orta Sehpa", "Oyuncak Dolabı", "Portmanto",
  "Saksılık", "TV Sehpası", "Yemek Masası", "Zigon & Yan Sehpa"];
app.get("/api/meta", (_req, res) => {
  const ctx = loadCtx();
  res.json({
    settings: ctx.s, marketplaces: ctx.mps, tariffs: ctx.tariffs,
    materials: [...ctx.mats.values()], koli: [...ctx.koli.values()],
    categories: [...new Set([...DEFAULT_CATEGORIES,
      ...(db.prepare("SELECT DISTINCT category FROM models WHERE category<>''").all() as { category: string }[]).map((r) => r.category)])]
      .sort((a, b) => a.localeCompare(b, "tr")),
    listing_count: (db.prepare("SELECT COUNT(*) AS n FROM listings").get() as { n: number }).n,
  });
});

// ---------- modeller ----------
app.get("/api/models", (req, res) => {
  res.json(allSummaries(loadCtx(), req.query.inactive === "1"));
});

app.get("/api/models/:id", wrap((req, res) => {
  const id = idParam(req);
  const m = getModelRow(id);
  res.json({
    model: { ...m, packages: JSON.parse(m.packages), import_notes: JSON.parse(m.import_notes), prices: JSON.parse(m.prices || "{}"), commissions: JSON.parse(m.commissions || "{}"),
      variants: JSON.parse(m.variants || "[]") },
    items: getItems(id), listings: listingsOf(id),
    history: db.prepare("SELECT at, maliyet, reason, username FROM cost_history WHERE model_id=? ORDER BY id DESC LIMIT 30").all(id),
  });
}));

const UNITS = new Set(["m2", "m", "adet"]);
const TYPES = new Set(["parca", "metal", "hirdavat", "koli", "diger"]);

function readItems(raw: unknown): RecipeItem[] {
  if (!Array.isArray(raw)) throw bad("Reçete kalemleri liste olmalı");
  if (raw.length > 300) throw bad("Çok fazla kalem");
  return raw.map((r: any, i: number) => {
    const unit = String(r.unit);
    const type = String(r.type);
    if (!UNITS.has(unit)) throw bad(`${i + 1}. kalem: birim geçersiz`);
    if (!TYPES.has(type)) throw bad(`${i + 1}. kalem: tip geçersiz`);
    const material_id = r.material_id == null || r.material_id === "" ? null : num(r.material_id, "Hammadde")!;
    if (material_id != null && !db.prepare("SELECT 1 FROM materials WHERE id=?").get(material_id)) throw bad(`${i + 1}. kalem: hammadde bulunamadı`);
    return {
      name: str(r.name, `${i + 1}. kalem adı`, 120), type: type as RecipeItem["type"], material_id,
      unit: unit as RecipeItem["unit"],
      en: num(r.en, "En", { min: 0, nullable: true }), boy: num(r.boy, "Boy", { min: 0, nullable: true }),
      miktar: num(r.miktar, "Miktar", { min: 0, nullable: true }), adet: num(r.adet ?? 1, "Adet", { min: 0 })!,
      unit_price: num(r.unit_price ?? 0, "Birim fiyat", { min: 0 })!, bant_m: num(r.bant_m ?? 0, "Bant", { min: 0 })!,
      koli_code: r.koli_code ? str(String(r.koli_code), "Koli kodu", 20) : null,
    };
  });
}

function readModelFields(b: any, m?: ModelRow) {
  const kind = b.kind ?? m?.kind ?? "uretim";
  if (kind !== "uretim" && kind !== "fason") throw bad("Tür geçersiz");
  const packages = b.packages ?? (m ? JSON.parse(m.packages) : []);
  if (!Array.isArray(packages) || packages.length > 10) throw bad("Paket listesi geçersiz");
  return {
    name: str(b.name ?? m?.name, "Model adı", 200),
    category: str(b.category ?? m?.category ?? "", "Kategori", 80, false),
    kind,
    alis_fiyati: num(b.alis_fiyati ?? m?.alis_fiyati, "Alış fiyatı", { min: 0, nullable: true }),
    paketleme_orani: num(b.paketleme_orani === undefined ? m?.paketleme_orani : b.paketleme_orani, "Paketleme oranı", { min: 0, max: 1, nullable: true }),
    iade_orani: num(b.iade_orani === undefined ? m?.iade_orani : b.iade_orani, "İade oranı", { min: 0, max: 1, nullable: true }),
    hedef_marj: num(b.hedef_marj === undefined ? m?.hedef_marj : b.hedef_marj, "Hedef marj", { min: 0, max: 0.9, nullable: true }),
    packages: JSON.stringify(packages.map((p: unknown) => num(p, "Desi", { min: 0, max: 5000 }))),
    notes: str(b.notes ?? m?.notes ?? "", "Not", 2000, false),
    prices: JSON.stringify(readMpMap(b.prices, m ? JSON.parse(m.prices || "{}") : {}, "Satış fiyatı", 1e7)),
    commissions: JSON.stringify(readMpMap(b.commissions, m ? JSON.parse(m.commissions || "{}") : {}, "Komisyon", 100)),
    image_url: readImageUrl(b.image_url === undefined ? m?.image_url ?? null : b.image_url),
  };
}

function readImageUrl(v: unknown): string | null {
  if (v == null || v === "") return null;
  const s = str(String(v), "Görsel bağlantısı", 600);
  if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) throw bad("Görsel bağlantısı https:// ile başlamalı");
  return s;
}

/** {pazaryeri_kodu: sayı} — boş/0 değerler atılır */
function readMpMap(raw: unknown, fallback: Record<string, number>, name: string, max: number): Record<string, number> {
  if (raw === undefined) return fallback;
  if (raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw bad(`${name} listesi geçersiz`);
  const codes = new Set(getMarketplaces().map((m) => m.code));
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!codes.has(k)) throw bad(`Bilinmeyen pazaryeri: ${k}`);
    const n = num(v, `${name} (${k})`, { min: 0, max, nullable: true });
    if (n != null && n > 0) out[k] = n;
  }
  return out;
}

function nextCode(prefix: string): string {
  const last = db.prepare("SELECT code FROM models WHERE code LIKE ? ORDER BY code DESC LIMIT 1").get(prefix + "%") as { code: string } | undefined;
  return prefix + String((last ? parseInt(last.code.slice(1)) || 0 : 0) + 1).padStart(4, "0");
}

function saveItems(modelId: number, items: RecipeItem[]) {
  db.prepare("DELETE FROM recipe_items WHERE model_id=?").run(modelId);
  const ins = db.prepare(`INSERT INTO recipe_items(model_id,sort,name,type,material_id,unit,en,boy,miktar,adet,unit_price,bant_m,koli_code)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  items.forEach((it, i) => ins.run(modelId, i, it.name, it.type, it.material_id, it.unit, it.en, it.boy, it.miktar, it.adet,
    it.unit_price, it.bant_m, it.koli_code));
}

function recordCost(modelId: number, reason: string, username: string) {
  const ctx = loadCtx();
  const m = getModelRow(modelId);
  const c = modelCost(ctx, m, getItems(modelId));
  const last = db.prepare("SELECT maliyet FROM cost_history WHERE model_id=? ORDER BY id DESC LIMIT 1").get(modelId) as { maliyet: number } | undefined;
  if (!last || Math.abs(last.maliyet - c) > 0.005) {
    db.prepare("INSERT INTO cost_history(model_id,maliyet,reason,username) VALUES (?,?,?,?)").run(modelId, c, reason, username);
  }
  return c;
}

app.post("/api/models", requireRole("personel"), wrap((req, res) => {
  const f = readModelFields(req.body ?? {});
  const items = readItems(req.body?.items ?? []);
  const id = tx(() => {
    const code = nextCode(f.kind === "fason" ? "F" : "M");
    const r = db.prepare(`INSERT INTO models(code,name,category,kind,alis_fiyati,paketleme_orani,iade_orani,hedef_marj,packages,notes,prices,commissions,image_url,source,updated_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'elle oluşturuldu',?)`).run(code, f.name, f.category, f.kind, f.alis_fiyati, f.paketleme_orani,
      f.iade_orani, f.hedef_marj, f.packages, f.notes, f.prices, f.commissions, f.image_url, req.user!.username);
    const id = Number(r.lastInsertRowid);
    saveItems(id, items);
    if (req.body?.listing_id) {
      db.prepare("UPDATE listings SET model_id=?, match_status='onaylandi' WHERE id=?").run(id, num(req.body.listing_id, "İlan")!);
    }
    recordCost(id, "oluşturuldu", req.user!.username);
    audit(req.user!, "oluşturdu", "model", id, { name: f.name });
    return id;
  });
  res.json({ id });
}));

app.put("/api/models/:id", requireRole("personel"), wrap((req, res) => {
  const id = idParam(req);
  const m = getModelRow(id);
  const f = readModelFields(req.body ?? {}, m);
  const items = req.body?.items !== undefined ? readItems(req.body.items) : null;
  tx(() => {
    db.prepare(`UPDATE models SET name=?,category=?,kind=?,alis_fiyati=?,paketleme_orani=?,iade_orani=?,hedef_marj=?,packages=?,notes=?,
      prices=?,commissions=?,image_url=?,updated_at=datetime('now','localtime'),updated_by=? WHERE id=?`).run(f.name, f.category, f.kind, f.alis_fiyati,
      f.paketleme_orani, f.iade_orani, f.hedef_marj, f.packages, f.notes, f.prices, f.commissions, f.image_url, req.user!.username, id);
    if (items) saveItems(id, items);
    const c = recordCost(id, "düzenlendi", req.user!.username);
    audit(req.user!, "güncelledi", "model", id, { name: f.name, maliyet: c });
  });
  res.json({ ok: true });
}));

app.post("/api/models/:id/duplicate", requireRole("personel"), wrap((req, res) => {
  const id = idParam(req);
  const m = getModelRow(id);
  const newId = tx(() => {
    const code = nextCode(m.kind === "fason" ? "F" : "M");
    const r = db.prepare(`INSERT INTO models(code,name,category,kind,alis_fiyati,paketleme_orani,iade_orani,hedef_marj,packages,notes,prices,commissions,image_url,variants,source,updated_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, m.name + " (kopya)", m.category, m.kind, m.alis_fiyati, m.paketleme_orani,
      m.iade_orani, m.hedef_marj, m.packages, m.notes, m.prices, m.commissions, m.image_url ?? null, m.variants ?? "[]", `${m.code} kopyası`, req.user!.username);
    const nid = Number(r.lastInsertRowid);
    saveItems(nid, getItems(id));
    recordCost(nid, "kopyalandı", req.user!.username);
    audit(req.user!, "kopyaladı", "model", nid, { kaynak: m.code });
    return nid;
  });
  res.json({ id: newId });
}));

app.post("/api/models/:id/active", requireRole("yonetici"), wrap((req, res) => {
  const id = idParam(req);
  const active = req.body?.active ? 1 : 0;
  db.prepare("UPDATE models SET active=? WHERE id=?").run(active, id);
  audit(req.user!, active ? "aktifleştirdi" : "pasifleştirdi", "model", id);
  res.json({ ok: true });
}));

app.delete("/api/models/:id", requireRole("yonetici"), wrap((req, res) => {
  const id = idParam(req);
  const m = getModelRow(id);
  tx(() => {
    db.prepare("DELETE FROM models WHERE id=?").run(id);
    audit(req.user!, "sildi", "ürün", id, { code: m.code, name: m.name });
  });
  res.json({ ok: true });
}));

// ---------- hammaddeler ----------
app.get("/api/materials", (_req, res) => {
  res.json(db.prepare(`SELECT m.*, (SELECT COUNT(DISTINCT model_id) FROM recipe_items i JOIN models mo ON mo.id=i.model_id
    WHERE i.material_id=m.id AND mo.active=1) AS model_count FROM materials m ORDER BY model_count DESC, category, name`).all());
});

function impact(materialId: number, newPrice: number) {
  const ctx = loadCtx();
  const ids = (db.prepare("SELECT DISTINCT model_id FROM recipe_items WHERE material_id=?").all(materialId) as { model_id: number }[]).map((r) => r.model_id);
  const isBant = ctx.s.bant_material_id === materialId;
  const all = isBant ? (db.prepare("SELECT DISTINCT model_id FROM recipe_items WHERE bant_m>0").all() as { model_id: number }[]).map((r) => r.model_id) : [];
  const set = [...new Set([...ids, ...all])];
  const before = new Map<number, number>();
  const models = new Map<number, ModelRow>();
  for (const id of set) {
    const m = getModelRow(id);
    if (!m.active) continue;
    models.set(id, m);
    before.set(id, modelCost(ctx, m, getItems(id)));
  }
  const mat = ctx.mats.get(materialId)!;
  ctx.mats.set(materialId, { ...mat, price: newPrice });
  const rows = [...models.values()].map((m) => {
    const b = before.get(m.id)!;
    const a = modelCost(ctx, m, getItems(m.id));
    return { id: m.id, code: m.code, name: m.name, once: b, sonra: a, fark: a - b, yuzde: b ? (a - b) / b : 0 };
  }).sort((x, y) => Math.abs(y.fark) - Math.abs(x.fark));
  const avg = rows.length ? rows.reduce((s, r) => s + r.yuzde, 0) / rows.length : 0;
  return { material: mat, yeni_fiyat: newPrice, etkilenen: rows.length, ortalama_yuzde: avg, modeller: rows.slice(0, 50) };
}

app.post("/api/materials/:id/preview", requireRole("yonetici"), wrap((req, res) => {
  res.json(impact(idParam(req), num(req.body?.price, "Fiyat", { min: 0 })!));
}));

app.put("/api/materials/:id", requireRole("yonetici"), wrap((req, res) => {
  const id = idParam(req);
  const old = db.prepare("SELECT * FROM materials WHERE id=?").get(id) as Record<string, unknown> | undefined;
  if (!old) throw new HttpError(404, "Hammadde bulunamadı");
  const price = num(req.body?.price, "Fiyat", { min: 0 })!;
  const name = req.body?.name !== undefined ? str(req.body.name, "Ad", 120) : (old.name as string);
  const unit = req.body?.unit ?? old.unit;
  if (!UNITS.has(unit)) throw bad("Birim geçersiz");
  if (unit !== old.unit && db.prepare("SELECT 1 FROM recipe_items WHERE material_id=? LIMIT 1").get(id)) {
    throw bad("Bu hammadde reçetelerde kullanıldığı için birimi değiştirilemez");
  }
  const category = req.body?.category !== undefined ? str(req.body.category, "Kategori", 60, false) : (old.category as string);
  tx(() => {
    db.prepare("UPDATE materials SET name=?, unit=?, price=?, category=?, updated_at=datetime('now','localtime') WHERE id=?")
      .run(name, unit, price, category, id);
    audit(req.user!, "fiyat güncelledi", "hammadde", id, { name, eski: old.price, yeni: price });
    if (price !== old.price) {
      const ids = (db.prepare("SELECT DISTINCT model_id FROM recipe_items WHERE material_id=?").all(id) as { model_id: number }[]).map((r) => r.model_id);
      for (const mid of ids) recordCost(mid, `${name}: ${old.price} → ${price}`, req.user!.username);
    }
  });
  res.json({ ok: true });
}));

app.delete("/api/materials/:id", requireRole("yonetici"), wrap((req, res) => {
  const id = idParam(req);
  const m = db.prepare("SELECT * FROM materials WHERE id=?").get(id) as { name: string; price: number } | undefined;
  if (!m) throw new HttpError(404, "Hammadde bulunamadı");
  if (getSettings().bant_material_id === id) throw bad("Kenar bandı tüm bant hesaplarında kullanılıyor, silinemez");
  const used = tx(() => {
    // bu hammaddeyi kullanan kalemler son fiyatla sabitlenir, maliyet değişmez
    const r = db.prepare("UPDATE recipe_items SET unit_price=?, material_id=NULL WHERE material_id=?").run(m.price, id);
    db.prepare("DELETE FROM materials WHERE id=?").run(id);
    audit(req.user!, "sildi", "hammadde", id, { name: m.name, sabitlenen_kalem: r.changes });
    return Number(r.changes);
  });
  res.json({ ok: true, sabitlenen_kalem: used });
}));

app.post("/api/materials", requireRole("yonetici"), wrap((req, res) => {
  const name = str(req.body?.name, "Ad", 120);
  const unit = String(req.body?.unit ?? "adet");
  if (!UNITS.has(unit)) throw bad("Birim geçersiz");
  const price = num(req.body?.price, "Fiyat", { min: 0 })!;
  const category = str(req.body?.category ?? "Diğer", "Kategori", 60, false);
  try {
    const r = db.prepare("INSERT INTO materials(name,unit,price,category) VALUES(?,?,?,?)").run(name, unit, price, category);
    audit(req.user!, "oluşturdu", "hammadde", Number(r.lastInsertRowid), { name, price });
    res.json({ id: Number(r.lastInsertRowid) });
  } catch {
    throw bad("Bu isimde bir hammadde zaten var");
  }
}));

// ---------- koli ----------
app.get("/api/koli", (_req, res) => res.json(db.prepare("SELECT k.*, (SELECT COUNT(DISTINCT model_id) FROM recipe_items i WHERE i.koli_code=k.code) AS model_count FROM koli k ORDER BY k.code").all()));
function readKoli(b: any, old?: Record<string, unknown>) {
  const dims = b.dims_mm !== undefined ? (b.dims_mm ? str(String(b.dims_mm), "Ölçü", 40) : null) : ((old?.dims_mm as string) ?? null);
  let desi = b.desi !== undefined ? num(b.desi, "Desi", { min: 0, max: 5000, nullable: true }) : ((old?.desi as number) ?? null);
  if ((desi == null || (b.desi === undefined && b.dims_mm !== undefined)) && dims) desi = desiFromDims(dims) ?? desi;
  return {
    name: b.name !== undefined ? str(b.name ?? "", "Ad", 120, false) : ((old?.name as string) ?? ""),
    dims, desi,
    price: b.price !== undefined ? num(b.price, "Fiyat", { min: 0, nullable: true }) : ((old?.price as number) ?? null),
  };
}
app.post("/api/koli", requireRole("yonetici"), wrap((req, res) => {
  const code = str(req.body?.code, "Koli kodu", 20);
  if (db.prepare("SELECT 1 FROM koli WHERE code=?").get(code)) throw bad("Bu kodla bir koli zaten var");
  const k = readKoli(req.body ?? {});
  db.prepare("INSERT INTO koli(code,name,dims_mm,desi,price) VALUES(?,?,?,?,?)").run(code, k.name, k.dims, k.desi, k.price);
  audit(req.user!, "oluşturdu", "koli", code, k);
  res.json({ ok: true });
}));
app.put("/api/koli/:code", requireRole("yonetici"), wrap((req, res) => {
  const code = str(req.params.code, "Kod", 20);
  const old = db.prepare("SELECT * FROM koli WHERE code=?").get(code) as Record<string, unknown> | undefined;
  if (!old) throw new HttpError(404, "Koli bulunamadı");
  const k = readKoli(req.body ?? {}, old);
  db.prepare("UPDATE koli SET name=?, dims_mm=?, desi=?, price=? WHERE code=?").run(k.name, k.dims, k.desi, k.price, code);
  audit(req.user!, "güncelledi", "koli", code, k);
  res.json({ ok: true, desi: k.desi });
}));
app.delete("/api/koli/:code", requireRole("yonetici"), wrap((req, res) => {
  const code = str(req.params.code, "Kod", 20);
  const old = db.prepare("SELECT * FROM koli WHERE code=?").get(code) as { price: number | null } | undefined;
  if (!old) throw new HttpError(404, "Koli bulunamadı");
  const n = tx(() => {
    const r = db.prepare("UPDATE recipe_items SET unit_price=?, koli_code=NULL WHERE koli_code=?").run(old.price ?? 0, code);
    db.prepare("DELETE FROM koli WHERE code=?").run(code);
    audit(req.user!, "sildi", "koli", code, { sabitlenen_kalem: r.changes });
    return Number(r.changes);
  });
  res.json({ ok: true, sabitlenen_kalem: n });
}));

// ---------- pazaryerleri ----------
app.put("/api/marketplaces/:id", requireRole("superadmin"), wrap((req, res) => {
  const id = idParam(req);
  const old = db.prepare("SELECT * FROM marketplaces WHERE id=?").get(id) as Record<string, unknown> | undefined;
  if (!old) throw new HttpError(404, "Pazaryeri bulunamadı");
  const b = req.body ?? {};
  const mp = rowToMarketplace(old);
  const barem = Array.isArray(b.barem) ? b.barem.map((r: any, i: number) => {
    const mode = r.mode === "indirim" ? "indirim" : "sabit";
    const min = num(r.min, `Barem ${i + 1} alt sınır`, { min: 0 })!, max = num(r.max, `Barem ${i + 1} üst sınır`, { min: 0 })!;
    if (max <= min) throw bad(`Barem ${i + 1}: üst sınır alt sınırdan büyük olmalı`);
    return { min, max, mode, amount: num(r.amount, `Barem ${i + 1} tutar`, { min: 0 })!,
      max_desi: num(r.max_desi, `Barem ${i + 1} desi`, { min: 0, nullable: true }), note: str(r.note ?? "", "Not", 200, false) };
  }) : mp.barem;
  const tariff = db.prepare("SELECT data FROM tariffs WHERE marketplace_code=?").get(old.code as string) as { data: string } | undefined;
  const carrier = b.carrier !== undefined ? str(b.carrier, "Kargo firması", 60) : mp.carrier;
  if (tariff && !JSON.parse(tariff.data).carriers[carrier]) throw bad("Bu kargo firması tarifede yok");
  db.prepare(`UPDATE marketplaces SET active=?, commission_default=?, commission_vat_included=?, service_fee=?, service_fee_pct=?,
    carrier=?, barem=?, hedef_marj=?, notes=? WHERE id=?`).run(
    b.active !== undefined ? (b.active ? 1 : 0) : (mp.active ? 1 : 0),
    num(b.commission_default ?? mp.commission_default, "Komisyon", { min: 0, max: 100 }),
    b.commission_vat_included !== undefined ? (b.commission_vat_included ? 1 : 0) : (mp.commission_vat_included ? 1 : 0),
    num(b.service_fee ?? mp.service_fee, "Hizmet bedeli", { min: 0 }),
    num(b.service_fee_pct ?? mp.service_fee_pct, "Hizmet %", { min: 0, max: 100 }),
    carrier, JSON.stringify(barem),
    num(b.hedef_marj === undefined ? mp.hedef_marj : b.hedef_marj, "Hedef marj", { min: 0, max: 0.9, nullable: true }),
    str(b.notes ?? mp.notes, "Not", 2000, false), id);
  audit(req.user!, "güncelledi", "pazaryeri", id, { code: old.code, degisiklik: b });
  res.json({ ok: true });
}));

// ---------- ilanlar ----------
app.get("/api/listings", (_req, res) => {
  res.json(db.prepare(`SELECT l.*, m.code AS model_code, m.name AS model_name FROM listings l
    LEFT JOIN models m ON m.id = l.model_id ORDER BY l.match_status, l.category, l.name`).all());
});

app.put("/api/listings/:id", requireRole("personel"), wrap((req, res) => {
  const id = idParam(req);
  const l = db.prepare("SELECT * FROM listings WHERE id=?").get(id) as Record<string, unknown> | undefined;
  if (!l) throw new HttpError(404, "İlan bulunamadı");
  const modelId = num(req.body?.model_id, "Model", { nullable: true });
  if (modelId != null && !db.prepare("SELECT 1 FROM models WHERE id=?").get(modelId)) throw bad("Model bulunamadı");
  const status = modelId == null ? "eslesmedi" : "onaylandi";
  db.prepare("UPDATE listings SET model_id=?, match_status=? WHERE id=?").run(modelId, status, id);
  audit(req.user!, modelId ? "eşleştirdi" : "eşleşmeyi kaldırdı", "ilan", id, { barkod: l.barcode, model_id: modelId });
  res.json({ ok: true });
}));

app.post("/api/listings/confirm-strong", requireRole("yonetici"), wrap((req, res) => {
  const r = db.prepare("UPDATE listings SET match_status='onaylandi' WHERE match_status='onerildi'").run();
  audit(req.user!, "toplu onayladı", "ilan", null, { adet: r.changes });
  res.json({ updated: r.changes });
}));

// ---------- ayarlar ----------
app.get("/api/settings", (_req, res) => res.json(getSettings()));
app.put("/api/settings", requireRole("yonetici"), wrap((req, res) => {
  const b = req.body ?? {};
  const s = getSettings();
  const changes: Record<string, unknown> = {};
  const set = (k: keyof typeof s, v: unknown) => { if (JSON.stringify(s[k]) !== JSON.stringify(v)) { setSetting(k, v); changes[k] = v; } };
  if (b.paketleme_orani !== undefined) set("paketleme_orani", num(b.paketleme_orani, "Paketleme", { min: 0, max: 1 }));
  if (b.iade_orani !== undefined) set("iade_orani", num(b.iade_orani, "İade", { min: 0, max: 1 }));
  if (b.hedef_marj !== undefined) set("hedef_marj", num(b.hedef_marj, "Hedef marj", { min: 0, max: 0.9 }));
  if (b.yuvarlama !== undefined) {
    if (!["yok", "tam", "90", "990"].includes(b.yuvarlama)) throw bad("Yuvarlama geçersiz");
    set("yuvarlama", b.yuvarlama);
  }
  const vatKeys = ["satis_kdv", "gider_kdv", "gider_kdv_indirilir", "stopaj"] as const;
  if (vatKeys.some((k) => b[k] !== undefined) && !can(req.user, "superadmin")) throw new HttpError(403, "KDV ve stopaj ayarlarını yalnızca Süper Admin değiştirebilir");
  if (b.satis_kdv !== undefined) set("satis_kdv", num(b.satis_kdv, "Satış KDV", { min: 0, max: 1 }));
  if (b.gider_kdv !== undefined) set("gider_kdv", num(b.gider_kdv, "Gider KDV", { min: 0, max: 1 }));
  if (b.stopaj !== undefined) set("stopaj", num(b.stopaj, "Stopaj", { min: 0, max: 0.2 }));
  if (b.gider_kdv_indirilir !== undefined) set("gider_kdv_indirilir", !!b.gider_kdv_indirilir);
  if (Object.keys(changes).length) audit(req.user!, "ayar değiştirdi", "ayarlar", null, changes);
  res.json(getSettings());
}));

// ---------- kullanıcılar ----------
const ROLES = new Set<Role>(["superadmin", "yonetici", "personel"]);
app.get("/api/users", requireRole("superadmin"), (_req, res) => {
  res.json(db.prepare("SELECT id, username, full_name, role, active, must_change, created_at FROM users ORDER BY role, username").all());
});
app.post("/api/users", requireRole("superadmin"), wrap((req, res) => {
  const username = str(req.body?.username, "Kullanıcı adı", 40);
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw bad("Kullanıcı adı 3-40 karakter, harf/rakam/._- olmalı");
  const role = req.body?.role as Role;
  if (!ROLES.has(role)) throw bad("Rol geçersiz");
  const pw = randomPassword();
  try {
    const r = db.prepare("INSERT INTO users(username,full_name,role,pass_hash,must_change) VALUES(?,?,?,?,1)")
      .run(username, str(req.body?.full_name, "Ad soyad", 80), role, hashPassword(pw));
    audit(req.user!, "oluşturdu", "kullanıcı", Number(r.lastInsertRowid), { username, role });
    res.json({ id: Number(r.lastInsertRowid), gecici_sifre: pw });
  } catch { throw bad("Bu kullanıcı adı zaten var"); }
}));
app.put("/api/users/:id", requireRole("superadmin"), wrap((req, res) => {
  const id = idParam(req);
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(id) as Record<string, unknown> | undefined;
  if (!u) throw new HttpError(404, "Kullanıcı bulunamadı");
  const role = (req.body?.role ?? u.role) as Role;
  if (!ROLES.has(role)) throw bad("Rol geçersiz");
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : (u.active as number);
  if (id === req.user!.id && (role !== "superadmin" || !active)) throw bad("Kendi yetkinizi düşüremez veya hesabınızı kapatamazsınız");
  const username = req.body?.username !== undefined ? str(req.body.username, "Kullanıcı adı", 40) : (u.username as string);
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw bad("Kullanıcı adı 3-40 karakter, harf/rakam/._- olmalı");
  try {
    db.prepare("UPDATE users SET username=?, full_name=?, role=?, active=? WHERE id=?").run(username,
      req.body?.full_name !== undefined ? str(req.body.full_name, "Ad soyad", 80) : (u.full_name as string), role, active, id);
  } catch { throw bad("Bu kullanıcı adı zaten var"); }
  if (!active) db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
  audit(req.user!, "güncelledi", "kullanıcı", id, { username, role, active });
  res.json({ ok: true });
}));
app.post("/api/users/:id/reset", requireRole("superadmin"), wrap((req, res) => {
  const id = idParam(req);
  const pw = randomPassword();
  const r = db.prepare("UPDATE users SET pass_hash=?, must_change=1 WHERE id=?").run(hashPassword(pw), id);
  if (!r.changes) throw new HttpError(404, "Kullanıcı bulunamadı");
  db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
  audit(req.user!, "şifre sıfırladı", "kullanıcı", id);
  res.json({ gecici_sifre: pw });
}));

// ---------- geçmiş ----------
app.get("/api/audit", requireRole("yonetici"), (req, res) => {
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 300));
  res.json(db.prepare("SELECT * FROM audit ORDER BY id DESC LIMIT ?").all(limit));
});

// ---------- dışa aktarma ----------
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
app.get("/api/export/models.xlsx", requireRole("personel"), wrap(async (req, res) => {
  const template = req.query.sablon === "1";
  const buf = await buildWorkbook({ template });
  if (!template) audit(req.user!, "dışa aktardı", "ürünler", null);
  const name = template ? "remaks-urun-yukleme-sablonu.xlsx" : `remaks-urunler-${new Date().toISOString().slice(0, 10)}.xlsx`;
  res.setHeader("Content-Type", XLSX);
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(buf);
}));

app.post("/api/import/models", requireRole("yonetici"),
  express.raw({ type: () => true, limit: "20mb" }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad("Dosya gelmedi");
    try {
      res.json(await importWorkbook(req.body, req.query.apply === "1", req.user!));
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw bad((e as Error).message);
    }
  }));

// ---------- statik arayüz ----------
const dist = path.join(ROOT, "web", "dist");
if (fs.existsSync(dist)) {
  // derlenmiş dosyalar adında sürüm taşıdığından uzun önbellek; index.html her seferinde yeniden alınır
  app.use("/assets", express.static(path.join(dist, "assets"), { maxAge: "30d", immutable: true }));
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api).*/, (_req, res) => { res.setHeader("Cache-Control", "no-cache"); res.sendFile(path.join(dist, "index.html")); });
}

app.use("/api", (_req, res) => res.status(404).json({ error: "Bulunamadı" }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof SyntaxError) return res.status(400).json({ error: "Geçersiz istek" });
  console.error(err);
  res.status(500).json({ error: "Sunucu hatası. Ayrıntı sunucu penceresinde." });
});

const PORT = Number(process.env.PORT) || 3737;
const HOST = process.env.HOST || "127.0.0.1";
app.listen(PORT, HOST, () => {
  console.log(`\n  Remaks Maliyet Sistemi çalışıyor → http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}\n  Kapatmak için bu pencereyi kapatın.\n`);
});

void summarize; // (tekil özet arayüzde hesaplanır)
