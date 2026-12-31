import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { pageLinks } from "./pageLinks";

interface Props {
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  loading: boolean;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
}

export function LogPagination({ page, pages, pageSize, total, loading, onPage, onSize }: Props) {
  const { t } = useTranslation();
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(page * pageSize, total);
  return (
    <nav
      aria-label={t("logs.pagination.label")}
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
    >
      <span aria-live="polite" className="text-muted-foreground">
        {t("logs.pagination.range", {
          start: start.toLocaleString(),
          end: end.toLocaleString(),
          total: total.toLocaleString(),
        })}
      </span>
      <div className="ml-auto flex items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="hidden sm:inline">{t("logs.pagination.perPage")}</span>
          <Select value={String(pageSize)} onValueChange={value => onSize(Number(value))}>
            <SelectTrigger
              size="sm"
              aria-label={t("logs.pagination.perPage")}
              className="w-16 text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[20, 50, 100].map(size => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t("logs.pagination.previous")}
            disabled={loading || page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="min-w-14 px-1 text-center sm:hidden">
            {page} / {pages}
          </span>
          <div className="hidden items-center gap-0.5 sm:flex">
            {pageLinks(page, pages).map((number, i) =>
              number === "…" ? (
                <span
                  aria-hidden="true"
                  className="w-6 text-center text-muted-foreground"
                  key={`gap-${i}`}
                >
                  …
                </span>
              ) : (
                <Button
                  key={number}
                  variant={number === page ? "default" : "ghost"}
                  size="sm"
                  className="min-w-7 px-1.5 text-xs"
                  aria-current={number === page ? "page" : undefined}
                  aria-label={t("logs.pagination.page", { number })}
                  onClick={() => onPage(number)}
                  disabled={loading}
                >
                  {number}
                </Button>
              )
            )}
          </div>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t("logs.pagination.next")}
            disabled={loading || page >= pages}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </nav>
  );
}
