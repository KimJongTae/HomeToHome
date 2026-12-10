import "server-only";
import type { LatLng } from "@/domain/approximate-location";

export interface Geocoder {
  geocode(address: string): Promise<LatLng | null>;
}

export class NullGeocoder implements Geocoder {
  async geocode(): Promise<LatLng | null> {
    return null;
  }
}

export class GoogleGeocoder implements Geocoder {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async geocode(address: string): Promise<LatLng | null> {
    try {
      const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      url.searchParams.set("address", address);
      url.searchParams.set("region", "kr");
      url.searchParams.set("language", "en");
      url.searchParams.set("key", this.apiKey);
      const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        status?: string;
        results?: { geometry?: { location?: { lat?: unknown; lng?: unknown } } }[];
      };
      if (body.status !== "OK") return null;
      const loc = body.results?.[0]?.geometry?.location;
      if (typeof loc?.lat !== "number" || typeof loc.lng !== "number") return null;
      return { lat: loc.lat, lng: loc.lng };
    } catch {
      return null;
    }
  }
}

/** Google when GOOGLE_MAPS_SERVER_KEY is set, otherwise a geocoder that never resolves. */
export function getGeocoder(): Geocoder {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  return key ? new GoogleGeocoder(key) : new NullGeocoder();
}
