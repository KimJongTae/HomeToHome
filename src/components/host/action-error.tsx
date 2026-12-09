"use client";

import { useTranslations } from "next-intl";
import type { HostActionState } from "@/app/[locale]/host/actions";

/** Translated message for a failed host action; renders nothing for success or idle. */
export function ActionError({ state }: { state: HostActionState }) {
  const t = useTranslations("host.errors");
  if (!state.error) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(state.error)}
    </p>
  );
}

export const fieldInvalid = (state: HostActionState, field: string) =>
  state.fields?.includes(field) || undefined;

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";
