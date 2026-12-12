"use client";

import { useFormAction } from "../use-form-action";
import { updateOrderStatus, type OrderFormState } from "@/app/admin/order-actions";

const initial: OrderFormState = { error: null };

const ACTION_LABEL: Record<string, string> = {
  preparing: "Hazırlanıyor olarak işaretle",
  shipped: "Kargoya verildi",
  delivered: "Teslim edildi",
  cancelled: "Siparişi iptal et",
};

export function OrderStatusForm({ orderId, next, carriers }: { orderId: number; next: string[]; carriers: string[] }) {
  const { state, onSubmit, pending } = useFormAction(updateOrderStatus, initial);
  if (next.length === 0) return null;
  return (
    <div className="stage p-5">
      <h2 className="font-medium">Siparişi ilerlet</h2>
      <div className="mt-3 space-y-3">
        {next.map((status) => (
          <form key={status} onSubmit={onSubmit} className="space-y-2">
            <input type="hidden" name="orderId" value={orderId} />
            <input type="hidden" name="next" value={status} />
            {status === "shipped" && (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Kargo firması
                  <select name="carrier" required className="field mt-1 font-normal">{carriers.map((name) => <option key={name}>{name}</option>)}</select>
                </label>
                <label className="block text-sm font-medium">
                  Takip numarası
                  <input name="trackingNumber" required className="field mt-1 font-normal" />
                </label>
              </div>
            )}
            <button
              type="submit"
              disabled={pending}
              className={`btn w-full ${status === "cancelled" ? "border border-danger bg-white text-danger hover:bg-red-50" : "btn-primary"}`}
              onClick={(event) => {
                if (status === "cancelled" && !window.confirm("Sipariş iptal edilsin mi? Stok ve kupon geri verilir, ücret iadesini ayrıca yapman gerekir.")) {
                  event.preventDefault();
                }
              }}
            >
              {ACTION_LABEL[status]}
            </button>
          </form>
        ))}
      </div>
      {state.error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
    </div>
  );
}
