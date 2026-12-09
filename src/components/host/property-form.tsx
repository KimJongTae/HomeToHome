"use client";

import { useActionState, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { findOnMapAction, type HostActionState } from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SEOUL_DISTRICTS } from "@/domain/districts";
import { ActionError, fieldInvalid, selectClass } from "./action-error";
import { PinPickerMap } from "./pin-picker-map";

export type PropertyFormDefaults = {
  title: string;
  description: string;
  address: string;
  district: string;
  genderPolicy: "ANY" | "FEMALE_ONLY" | "MALE_ONLY";
  lat: number | null;
  lng: number | null;
  amenities: string;
  rules: string;
};

export const EMPTY_PROPERTY: PropertyFormDefaults = {
  title: "",
  description: "",
  address: "",
  district: "",
  genderPolicy: "ANY",
  lat: null,
  lng: null,
  amenities: "",
  rules: "",
};

const GENDERS = ["ANY", "FEMALE_ONLY", "MALE_ONLY"] as const;

export function PropertyForm({
  action,
  defaults = EMPTY_PROPERTY,
  mapsKey,
}: {
  action: (prev: HostActionState, formData: FormData) => Promise<HostActionState>;
  defaults?: PropertyFormDefaults;
  /** NEXT_PUBLIC_GOOGLE_MAPS_API_KEY; without it only the coordinate inputs are shown. */
  mapsKey?: string;
}) {
  const t = useTranslations("host.property");
  const tc = useTranslations("host.common");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState<HostActionState, FormData>(action, {});
  // After a failed submit React resets uncontrolled fields, so show what was submitted.
  const v = (name: string, fallback: string) => state.values?.[name] ?? fallback;
  const [address, setAddress] = useState(defaults.address);
  const [lat, setLat] = useState(defaults.lat === null ? "" : String(defaults.lat));
  const [lng, setLng] = useState(defaults.lng === null ? "" : String(defaults.lng));
  const [notFound, setNotFound] = useState(false);
  const [finding, startFind] = useTransition();

  const latNum = lat === "" ? NaN : Number(lat);
  const lngNum = lng === "" ? NaN : Number(lng);
  const pin = Number.isFinite(latNum) && Number.isFinite(lngNum) ? { lat: latNum, lng: lngNum } : null;

  function setPin(p: { lat: number; lng: number }) {
    setLat(p.lat.toFixed(6));
    setLng(p.lng.toFixed(6));
    setNotFound(false);
  }

  function findOnMap() {
    startFind(async () => {
      const found = await findOnMapAction(address);
      if (found) setPin(found);
      else setNotFound(true);
    });
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="title">{t("title")}</Label>
        <Input id="title" name="title" defaultValue={v("title", defaults.title)} required maxLength={100}
          aria-invalid={fieldInvalid(state, "title")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="description">{t("description")}</Label>
        <Textarea id="description" name="description" defaultValue={v("description", defaults.description)} required
          maxLength={5000} aria-invalid={fieldInvalid(state, "description")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="address">{t("address")}</Label>
        <div className="flex gap-2">
          <Input id="address" name="address" value={address} onChange={(e) => setAddress(e.target.value)}
            required maxLength={200} aria-invalid={fieldInvalid(state, "address")} />
          <Button type="button" variant="outline" onClick={findOnMap}
            disabled={finding || address.trim() === ""}>
            {t("findOnMap")}
          </Button>
        </div>
        {notFound && <p role="status" className="text-sm text-muted-foreground">{t("findFailed")}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="district">{t("district")}</Label>
        <select id="district" name="district" defaultValue={v("district", defaults.district)} required className={selectClass}>
          <option value="" disabled>{t("districtPlaceholder")}</option>
          {SEOUL_DISTRICTS.map((d) => (
            <option key={d.code} value={d.code}>{locale === "ko" ? d.ko : d.en}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="genderPolicy">{t("genderPolicy")}</Label>
        <select id="genderPolicy" name="genderPolicy" defaultValue={v("genderPolicy", defaults.genderPolicy)} className={selectClass}>
          {GENDERS.map((g) => (
            <option key={g} value={g}>{t(`gender.${g}`)}</option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">{t("location")}</legend>
        <p className="text-sm text-muted-foreground">{t("pinHint")}</p>
        {mapsKey && <PinPickerMap apiKey={mapsKey} pin={pin} onChange={setPin} />}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="lat">{t("latitude")}</Label>
            <Input id="lat" name="lat" type="number" step="any" min={37.4} max={37.75}
              value={lat} onChange={(e) => setLat(e.target.value)} aria-invalid={fieldInvalid(state, "lat")} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lng">{t("longitude")}</Label>
            <Input id="lng" name="lng" type="number" step="any" min={126.7} max={127.25}
              value={lng} onChange={(e) => setLng(e.target.value)} aria-invalid={fieldInvalid(state, "lng")} />
          </div>
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="amenities">{t("amenities")}</Label>
        <Input id="amenities" name="amenities" defaultValue={v("amenities", defaults.amenities)}
          aria-invalid={fieldInvalid(state, "amenities")} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="rules">{t("rules")}</Label>
        <Textarea id="rules" name="rules" defaultValue={v("rules", defaults.rules)} maxLength={2000}
          aria-invalid={fieldInvalid(state, "rules")} />
      </div>

      <Button type="submit" disabled={pending}>{pending ? tc("saving") : t("save")}</Button>
      {state.ok && <p role="status" className="text-sm">{tc("saved")}</p>}
      <ActionError state={state} />
    </form>
  );
}
