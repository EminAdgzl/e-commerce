import type { Metadata } from "next";
import { ProductForm, type ProductFormValues } from "@/components/admin/product-form";
import { requireAdmin } from "@/lib/auth";
import { getCategoryOptions } from "../categories";

export const metadata: Metadata = { title: "Yeni ürün" };

const EMPTY_PRODUCT: ProductFormValues = {
  id: null,
  name: "",
  categoryId: "",
  description: "",
  artKind: "cabinet",
  material: "",
  modelCode: "",
  doorCount: "",
  shelfCount: "",
  usageAreas: [],
  isFlatPack: true,
  widthCm: "",
  depthCm: "",
  heightCm: "",
  stockShipDays: "2",
  productionDays: "9",
  vatRate: "20",
  status: "draft",
  variants: [
    { key: "yeni-ilk", id: null, sku: "", barcode: "", colorName: "", colorHex: "#f1efea", sizeLabel: "", price: "", comparePrice: "", stock: "0" },
  ],
  packages: [],
  images: [],
  seoTitle: "",
  seoDescription: "",
  videoUrl: "",
  assemblyMinutes: "",
  assemblyPeople: "",
  assemblyDocPath: null,
};

export default async function NewProductPage() {
  await requireAdmin("products");
  return (
    <ProductForm
      values={EMPTY_PRODUCT}
      categories={await getCategoryOptions()}
      storeSlug={null}
      saved={false}
    />
  );
}
