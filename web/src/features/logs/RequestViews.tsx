import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownViewer } from "@/components/ui/markdown-viewer";
import { requestDiff, timeline, type Turn } from "./requestViewData";

function TimelineRow({ turn, expanded }: { turn: Turn; expanded: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(expanded);
  return (
    <details
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      className="border-b py-2 last:border-0"
    >
      <summary className="cursor-pointer break-words text-xs font-medium">
        {turn.label}{" "}
        <span className="ml-2 text-muted-foreground text-[10px]">
          {turn.markdown.length.toLocaleString()} {t("logs.detail.chars")}
        </span>
      </summary>
      {open && (
        <div className="p-2">
          <Button
            size="xs"
            variant="outline"
            onClick={() => void navigator.clipboard.writeText(turn.markdown)}
          >
            {t("logs.detail.copy")}
          </Button>
          <MarkdownViewer content={turn.markdown} />
        </div>
      )}
    </details>
  );
}
export function RequestTimeline({ body }: { body: string }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [latest, setLatest] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const turns = useMemo(() => timeline(body), [body]);
  const start = latest && !search ? Math.max(0, turns.map(turn => turn.user).lastIndexOf(true)) : 0;
  const query = search.toLowerCase();
  const visible = turns
    .map((turn, index) => ({ turn, index }))
    .filter(
      ({ index, turn }) => index >= start && (!query || turn.markdown.toLowerCase().includes(query))
    );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 sticky top-0 bg-card py-1">
        <Input
          className="h-7 w-40 text-xs"
          placeholder={t("diagnostics.search")}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <Button size="xs" variant="outline" disabled={!!search} onClick={() => setLatest(!latest)}>
          {t(latest ? "diagnostics.all" : "diagnostics.latest")}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setExpanded(!expanded)}>
          {t(expanded ? "diagnostics.collapse" : "diagnostics.expand")}
        </Button>
        <span className="text-muted-foreground text-[11px]">
          {visible.length} / {turns.length}
        </span>
      </div>
      {visible.map(({ turn, index }, i) => (
        <TimelineRow
          key={`${index}:${expanded}`}
          turn={turn}
          expanded={expanded || (!i && latest && !search && turn.user)}
        />
      ))}
    </div>
  );
}
function DiffRow({ item }: { item: ReturnType<typeof requestDiff>[number] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="border-b py-2" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="font-mono cursor-pointer text-xs">
        {item.from === undefined ? "+" : item.to === undefined ? "−" : "±"} {item.key}
      </summary>
      {open && (
        <div className="grid gap-1 py-2 text-[11px] font-mono">
          {item.from !== undefined && (
            <pre className="bg-red-500/10 p-2 whitespace-pre-wrap break-all">− {item.from}</pre>
          )}
          {item.to !== undefined && (
            <pre className="bg-emerald-500/10 p-2 whitespace-pre-wrap break-all">+ {item.to}</pre>
          )}
        </div>
      )}
    </details>
  );
}
export function RequestDiff({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation();
  const changes = useMemo(() => {
    try {
      return requestDiff(before, after);
    } catch {
      return null;
    }
  }, [before, after]);
  if (!changes) return <p>{t("common.na")}</p>;
  return (
    <div>
      <p className="text-xs text-muted-foreground">
        {changes.length
          ? `− ${t("logs.detail.tab.original")} / + ${t("logs.detail.tab.converted")}`
          : t("diagnostics.identical")}
      </p>
      {changes.map(item => (
        <DiffRow key={item.key} item={item} />
      ))}
    </div>
  );
}
