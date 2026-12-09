"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { ZodError } from "zod";
import { PropertyRuleError } from "@/domain/listing-rules";
import { getSessionUser } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { getGeocoder } from "@/server/geo/geocoder";
import { getHostProfileId } from "@/server/host/register-host";
import { ListingError } from "@/server/listings/errors";
import {
  createProperty,
  setPhotos,
  setPropertyHidden,
  submitProperty,
  updateProperty,
} from "@/server/listings/property-service";
import {
  addRoomBlock,
  createRoom,
  removeRoomBlock,
  setRoomActive,
  updateRoom,
} from "@/server/listings/room-service";

/** `error` is a key under host.errors. */
export type HostActionState = {
  error?: string;
  fields?: string[];
  ok?: boolean;
  /** Submitted text fields, echoed on failure so forms can keep what the user typed. */
  values?: Record<string, string>;
};

/** Text entries of a submitted form. */
function echo(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** Adds the submitted values to a failed state. */
const withValues = (s: HostActionState, fd: FormData): HostActionState =>
  s.ok ? s : { ...s, values: echo(fd) };

/** The signed-in host's profile id; null for anonymous users and non-hosts (fail closed). */
async function currentHostProfileId(): Promise<string | null> {
  const user = await getSessionUser();
  if (!user || !user.isHost) return null;
  return getHostProfileId(prisma, user.id);
}

/** Runs a service call, mapping known failures to a state. Never wraps redirects. */
async function guarded(
  fn: (hostProfileId: string) => Promise<void>,
): Promise<HostActionState> {
  const hostProfileId = await currentHostProfileId();
  if (!hostProfileId) return { error: "NOT_HOST" };
  try {
    await fn(hostProfileId);
  } catch (e) {
    if (e instanceof ListingError || e instanceof PropertyRuleError) return { error: e.code };
    if (e instanceof ZodError) {
      return { error: "INVALID", fields: [...new Set(e.issues.map((i) => String(i.path[0])))] };
    }
    console.error("Host action failed:", e instanceof Error ? e.message : "unknown error");
    return { error: "UNKNOWN" };
  }
  refresh();
  return { ok: true };
}

const str = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
/** Blank -> undefined; anything else -> a number (NaN is rejected by the schema). */
const optNum = (fd: FormData, key: string) => {
  const s = str(fd, key);
  return s === "" ? undefined : Number(s);
};
const reqNum = (fd: FormData, key: string) => {
  const s = str(fd, key);
  return s === "" ? NaN : Number(s);
};

function propertyInput(fd: FormData) {
  return {
    title: str(fd, "title"),
    description: str(fd, "description"),
    address: str(fd, "address"),
    district: str(fd, "district"),
    lat: optNum(fd, "lat"),
    lng: optNum(fd, "lng"),
    genderPolicy: str(fd, "genderPolicy") as "ANY",
    amenities: str(fd, "amenities").split(",").map((s) => s.trim()).filter(Boolean),
    rules: str(fd, "rules"),
  };
}

function roomInput(fd: FormData) {
  return {
    name: str(fd, "name"),
    type: str(fd, "type") as "PRIVATE",
    monthlyRentKrw: reqNum(fd, "monthlyRentKrw"),
    depositKrw: reqNum(fd, "depositKrw"),
    availableFrom: str(fd, "availableFrom"),
    maxOccupants: reqNum(fd, "maxOccupants"),
  };
}

export async function createPropertyAction(
  _prev: HostActionState,
  formData: FormData,
): Promise<HostActionState> {
  let id = "";
  const result = await guarded(async (hostProfileId) => {
    id = (await createProperty(prisma, hostProfileId, propertyInput(formData))).id;
  });
  if (!result.ok) return withValues(result, formData);
  redirect(`/${await getLocale()}/host/properties/${id}`);
}

export async function updatePropertyAction(
  propertyId: string,
  _prev: HostActionState,
  formData: FormData,
): Promise<HostActionState> {
  return withValues(await guarded((h) => updateProperty(prisma, h, propertyId, propertyInput(formData))), formData);
}

export async function submitPropertyAction(
  propertyId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: HostActionState,
): Promise<HostActionState> {
  return guarded((h) => submitProperty(prisma, h, propertyId));
}

export async function setPropertyHiddenAction(
  propertyId: string,
  hidden: boolean,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: HostActionState,
): Promise<HostActionState> {
  return guarded((h) => setPropertyHidden(prisma, h, propertyId, hidden));
}

export async function createRoomAction(
  propertyId: string,
  _prev: HostActionState,
  formData: FormData,
): Promise<HostActionState> {
  let id = "";
  const result = await guarded(async (h) => {
    id = (await createRoom(prisma, h, propertyId, roomInput(formData))).id;
  });
  if (!result.ok) return withValues(result, formData);
  redirect(`/${await getLocale()}/host/properties/${propertyId}/rooms/${id}`);
}

export async function updateRoomAction(
  roomId: string,
  _prev: HostActionState,
  formData: FormData,
): Promise<HostActionState> {
  return withValues(await guarded((h) => updateRoom(prisma, h, roomId, roomInput(formData))), formData);
}

export async function setRoomActiveAction(
  roomId: string,
  active: boolean,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: HostActionState,
): Promise<HostActionState> {
  return guarded((h) => setRoomActive(prisma, h, roomId, active));
}

export async function addBlockAction(
  roomId: string,
  _prev: HostActionState,
  formData: FormData,
): Promise<HostActionState> {
  const reason = str(formData, "reason");
  const input = {
    startDate: str(formData, "startDate"),
    endDate: str(formData, "endDate"),
    ...(reason ? { reason } : {}),
  };
  return withValues(
    await guarded(async (h) => {
      await addRoomBlock(prisma, h, roomId, input, new Date());
    }),
    formData,
  );
}

export async function removeBlockAction(
  blockId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature required by useActionState
  _prev: HostActionState,
): Promise<HostActionState> {
  return guarded((h) => removeRoomBlock(prisma, h, blockId));
}

export async function savePhotosAction(
  target: { propertyId: string } | { roomId: string },
  urls: string[],
): Promise<HostActionState> {
  return guarded((h) => setPhotos(prisma, h, target, urls));
}

/** Geocodes an address for the "Find on map" button; null when unknown or no key is set. */
export async function findOnMapAction(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  if (!(await currentHostProfileId())) return null;
  const trimmed = address.trim();
  if (trimmed === "" || trimmed.length > 200) return null;
  return getGeocoder().geocode(trimmed);
}
