import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LogEntry } from "@/types/api";

export interface LogColumn {
  id: string;
  header: ReactNode;
  headerTitle?: string;
  cell: (log: LogEntry) => ReactNode;
  className?: string;
  headerClassName?: string;
  width: number | string;
}

interface Props {
  logs: LogEntry[];
  columns: LogColumn[];
  selected: Set<number>;
  onOpen: (id: number) => void;
  loading: boolean;
  emptyMessage: string;
}

export function LogTable({ logs, columns, selected, onOpen, loading, emptyMessage }: Props) {
  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-card" aria-busy={loading}>
      <table className="w-full table-fixed caption-bottom text-xs">
        <thead className="sticky top-0 z-10 border-b bg-background">
          <tr>
            {columns.map(col => (
              <th
                key={col.id}
                title={col.headerTitle}
                style={{ width: col.width }}
                className={cn(
                  "h-8 px-2 text-left text-[11px] font-medium text-muted-foreground",
                  col.headerClassName
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_tr:last-child]:border-0">
          {logs.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                {loading ? <Loader2 className="mx-auto size-4 animate-spin" /> : emptyMessage}
              </td>
            </tr>
          ) : (
            logs.map(log => (
              <tr
                key={log.id}
                onClick={() => onOpen(log.id)}
                className={cn(
                  "cursor-pointer border-b transition-colors hover:bg-muted/50",
                  selected.has(log.id) && "bg-muted/40"
                )}
              >
                {columns.map(col => (
                  <td key={col.id} className={cn("px-2 py-1 align-middle", col.className)}>
                    {col.cell(log)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
