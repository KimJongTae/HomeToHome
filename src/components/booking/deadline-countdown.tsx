"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

function subscribe(onTick: () => void) {
  const timer = setInterval(onTick, 1000);
  return () => clearInterval(timer);
}

// Whole seconds keep the snapshot stable between renders within the same second.
const nowSeconds = () => Math.floor(Date.now() / 1000);
const serverSnapshot = () => null;

/** Live countdown to a server-provided deadline (ISO string). Empty until hydrated. */
export function DeadlineCountdown({ deadline }: { deadline: string }) {
  const t = useTranslations("booking.countdown");
  const now = useSyncExternalStore(subscribe, nowSeconds, serverSnapshot);
  if (now === null) return <p data-testid="deadline-countdown" className="text-sm" />;

  const left = Math.floor(new Date(deadline).getTime() / 1000) - now;
  if (left <= 0) {
    return (
      <p data-testid="deadline-countdown" className="text-sm text-destructive">
        {t("passed")}
      </p>
    );
  }
  const hours = Math.floor(left / 3600);
  const minutes = Math.floor((left % 3600) / 60);
  const seconds = left % 60;
  return (
    <p data-testid="deadline-countdown" className="text-sm font-medium">
      {t("left", { hours, minutes, seconds })}
    </p>
  );
}
