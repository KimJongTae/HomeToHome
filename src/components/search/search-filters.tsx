import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SEOUL_DISTRICTS } from "@/domain/districts";
import type { SearchQuery } from "@/domain/search-query";
import { roomTypeSchema } from "@/domain/listing-rules";
import { getPathname } from "@/i18n/navigation";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** GET form: the URL query is the single source of truth. Pre-filled from the parsed query. */
export async function SearchFilters({ locale, query }: { locale: "en" | "ko"; query: SearchQuery }) {
  const t = await getTranslations("search.filters");
  const tType = await getTranslations("host.room.types");
  return (
    <form
      action={getPathname({ href: "/search", locale })}
      method="get"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <Field id="checkIn" label={t("checkIn")}>
        <Input id="checkIn" name="checkIn" type="date" defaultValue={query.checkIn ?? ""} />
      </Field>
      <Field id="checkOut" label={t("checkOut")}>
        <Input id="checkOut" name="checkOut" type="date" defaultValue={query.checkOut ?? ""} />
      </Field>
      <Field id="district" label={t("district")}>
        <select id="district" name="district" defaultValue={query.district ?? ""} className={selectClass}>
          <option value="">{t("anyDistrict")}</option>
          {SEOUL_DISTRICTS.map((d) => (
            <option key={d.code} value={d.code}>{d[locale]}</option>
          ))}
        </select>
      </Field>
      <Field id="gender" label={t("gender")}>
        <select id="gender" name="gender" defaultValue={query.gender ?? ""} className={selectClass}>
          <option value="">{t("genderAny")}</option>
          <option value="female">{t("genderFemale")}</option>
          <option value="male">{t("genderMale")}</option>
        </select>
      </Field>
      <Field id="minRent" label={t("minRent")}>
        <Input id="minRent" name="minRent" type="number" min={0} step={10000} defaultValue={query.minRent ?? ""} />
      </Field>
      <Field id="maxRent" label={t("maxRent")}>
        <Input id="maxRent" name="maxRent" type="number" min={0} step={10000} defaultValue={query.maxRent ?? ""} />
      </Field>
      <Field id="roomType" label={t("roomType")}>
        <select id="roomType" name="roomType" defaultValue={query.roomType ?? ""} className={selectClass}>
          <option value="">{t("anyRoomType")}</option>
          {roomTypeSchema.options.map((r) => (
            <option key={r} value={r}>{tType(r)}</option>
          ))}
        </select>
      </Field>
      <Field id="occupants" label={t("occupants")}>
        <Input id="occupants" name="occupants" type="number" min={1} defaultValue={query.occupants ?? ""} />
      </Field>
      <div className="flex items-end">
        <Button type="submit">{t("submit")}</Button>
      </div>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
