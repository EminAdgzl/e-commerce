"use client";

import { deletePromotion } from "@/app/admin/promotion-actions";

export function DeletePromotionButton({ id, name }: { id: number; name: string }) {
  return (
    <form
      action={deletePromotion}
      onSubmit={(event) => {
        if (!window.confirm(`"${name}" silinsin mi? Kuponları da silinir. Geçmiş siparişler etkilenmez.`)) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="min-h-9 text-danger underline">Sil</button>
    </form>
  );
}
