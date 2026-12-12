import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { api } from "../api.ts";
import { PageHeader } from "../App.tsx";
import { Card, Spinner } from "../ui.tsx";

interface A { id: number; at: string; username: string; action: string; entity: string; entity_id: string | null; detail: string }

export function AuditPage() {
  const [rows, setRows] = useState<A[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { api.get<A[]>("/api/audit?limit=1000").then(setRows); }, []);
  const list = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr-TR");
    return (rows ?? []).filter((r) => !n || `${r.username} ${r.action} ${r.entity} ${r.detail}`.toLocaleLowerCase("tr-TR").includes(n));
  }, [rows, q]);
  if (!rows) return <Spinner />;
  return (
    <div className="pb-10">
      <PageHeader title="Değişiklik Geçmişi" sub="Kim, ne zaman, neyi değiştirdi (son 1000 kayıt)." />
      <div className="px-6">
        <Card pad={false} actions={<div className="relative"><Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className="field !pl-8 w-72" placeholder="Kullanıcı, işlem, ayrıntı…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ara" /></div>} title={`${list.length} kayıt`}>
          <div className="max-h-[74vh] overflow-auto scroll-thin">
            <table className="tbl text-[14px]">
              <thead><tr><th>Zaman</th><th>Kullanıcı</th><th>İşlem</th><th>Kayıt</th><th>Ayrıntı</th></tr></thead>
              <tbody>{list.map((r) => (
                <tr key={r.id}>
                  <td className="num whitespace-nowrap text-[13px]">{r.at}</td><td>{r.username}</td><td>{r.action}</td>
                  <td className="whitespace-nowrap">{r.entity}{r.entity_id ? ` #${r.entity_id}` : ""}</td>
                  <td className="num text-[13px] text-ink-2 max-w-[560px] truncate" title={r.detail}>{r.detail === "{}" ? "" : r.detail}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
