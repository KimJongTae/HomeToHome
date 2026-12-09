"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** List and map side by side from `md` up; a list/map toggle below that. */
export function ResultsLayout({ list, map }: { list: ReactNode; map: ReactNode }) {
  const t = useTranslations("search.tabs");
  const [tab, setTab] = useState<"list" | "map">("list");
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="flex gap-2 md:hidden">
        {(["list", "map"] as const).map((k) => (
          <Button
            key={k}
            role="tab"
            type="button"
            size="sm"
            aria-selected={tab === k}
            variant={tab === k ? "default" : "outline"}
            onClick={() => setTab(k)}
          >
            {t(k)}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className={tab === "list" ? "block" : "hidden md:block"}>{list}</div>
        <div className={tab === "map" ? "block" : "hidden md:block"}>
          <div className="md:sticky md:top-4 md:h-[70vh]">{map}</div>
        </div>
      </div>
    </div>
  );
}
