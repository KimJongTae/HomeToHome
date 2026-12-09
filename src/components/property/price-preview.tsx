"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { RequestForm } from "@/components/booking/request-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calculateStay, StayRuleError, type PriceBreakdown } from "@/domain/pricing";
import { parseLocalDate } from "@/domain/local-date";

export type PreviewRoom = {
  id: string;
  name: string;
  monthlyRentKrw: number;
  depositKrw: number;
  maxOccupants: number;
};

type Result =
  | { kind: "empty" }
  | { kind: "error"; code: StayRuleError["code"] }
  | { kind: "ok"; stay: PriceBreakdown };

function compute(room: PreviewRoom | undefined, checkIn: string, checkOut: string): Result {
  if (!room || !checkIn || !checkOut) return { kind: "empty" };
  try {
    const stay = calculateStay({
      checkIn: parseLocalDate(checkIn),
      checkOut: parseLocalDate(checkOut),
      monthlyRentKrw: room.monthlyRentKrw,
      depositKrw: room.depositKrw,
    });
    return { kind: "ok", stay };
  } catch (e) {
    if (e instanceof StayRuleError) return { kind: "error", code: e.code };
    return { kind: "empty" };
  }
}

export function PricePreview({
  propertyId,
  rooms,
  initialCheckIn,
  initialCheckOut,
}: {
  propertyId: string;
  rooms: PreviewRoom[];
  initialCheckIn: string;
  initialCheckOut: string;
}) {
  const t = useTranslations("property.preview");
  const tErr = useTranslations("property.errors");
  const format = useFormatter();
  const krw = (n: number) =>
    format.number(n, { style: "currency", currency: "KRW", maximumFractionDigits: 0 });

  const [roomId, setRoomId] = useState(rooms[0]?.id ?? "");
  const [checkIn, setCheckIn] = useState(initialCheckIn);
  const [checkOut, setCheckOut] = useState(initialCheckOut);
  const room = rooms.find((r) => r.id === roomId);
  const result = compute(room, checkIn, checkOut);

  return (
    <section className="flex flex-col gap-4 rounded-md border p-4">
      <h2 className="text-lg font-semibold">{t("heading")}</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="preview-room">{t("room")}</Label>
          <select
            id="preview-room"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="preview-checkIn">{t("checkIn")}</Label>
          <Input id="preview-checkIn" type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="preview-checkOut">{t("checkOut")}</Label>
          <Input id="preview-checkOut" type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
        </div>
      </div>

      <div aria-live="polite" className="text-sm">
        {result.kind === "empty" && <p className="text-muted-foreground">{t("pickDates")}</p>}
        {result.kind === "error" && <p role="alert" className="text-destructive">{tErr(result.code)}</p>}
        {result.kind === "ok" && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-medium">{t("rent")}</dt>
            <dd>
              {result.stay.extraNights > 0
                ? t("duration", { months: result.stay.months, nights: result.stay.extraNights })
                : t("durationMonths", { months: result.stay.months })}
              {" · "}
              {krw(result.stay.rentKrw)}
            </dd>
            <dt className="font-medium">{t("deposit")}</dt>
            <dd>{krw(result.stay.depositKrw)}</dd>
            <dt className="font-medium">{t("total")}</dt>
            <dd className="font-semibold">{krw(result.stay.totalKrw)}</dd>
          </dl>
        )}
      </div>

      <RequestForm
        propertyId={propertyId}
        roomId={roomId}
        checkIn={checkIn}
        checkOut={checkOut}
        maxOccupants={room?.maxOccupants ?? 1}
      />
    </section>
  );
}
