import { useRoom } from "@/app/queries";
import { ModuleQuery } from "@/components/module-query";
import { Meter, StatusBadge } from "@/components/status";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtInt, fmtPct } from "@/lib/format";

const MODULE = "經濟(economy 模組)";

/** Her room: every item and how far the audience got funding it. */
export function RoomTab() {
  const q = useRoom();
  return (
    <Card>
      <CardHeader>
        <CardTitle>她的房間</CardTitle>
      </CardHeader>
      <ModuleQuery query={q} module={MODULE} isEmpty={(d) => d.room.length === 0} empty="房間裡還沒有可以集資的東西">
        {(d) => (
          <Table aria-label="房間的東西">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>東西</TableHead>
                <TableHead className="hidden w-24 md:table-cell">種類</TableHead>
                <TableHead className="w-56">集資</TableHead>
                <TableHead className="hidden w-24 text-right md:table-cell">幾個人</TableHead>
                <TableHead className="w-24">狀態</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.room.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-normal break-words">{r.label}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{r.kind_label}</TableCell>
                  <TableCell>
                    <div className="grid gap-1.5">
                      <span className="text-[13px] tabular-nums">
                        {fmtInt(r.funded)} <span className="text-muted-foreground">/ {fmtInt(r.price)} {d.currency}</span>
                        <span className="ml-2 text-muted-foreground">{r.price > 0 ? fmtPct(Math.min(1, r.funded / r.price)) : ""}</span>
                      </span>
                      <Meter value={r.price > 0 ? r.funded / r.price : 0} tone="brand" label={`${r.label} 的集資`} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-right text-muted-foreground tabular-nums md:table-cell">{r.backers}</TableCell>
                  <TableCell>{r.placed ? <StatusBadge tone="success">已擺上</StatusBadge> : <span className="text-muted-foreground">集資中</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ModuleQuery>
    </Card>
  );
}
