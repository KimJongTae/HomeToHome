"use client";

import { AdvancedMarker, APIProvider, Map } from "@vis.gl/react-google-maps";
import { useTranslations } from "next-intl";

const SEOUL_CENTER = { lat: 37.5665, lng: 126.978 };

export type MapPoint = { propertyId: string; title: string; position: { lat: number; lng: number } };

/** One marker per property, at its approximate location. Receives DTO fields only. */
export function ResultsMap({ apiKey, points }: { apiKey: string | undefined; points: MapPoint[] }) {
  const t = useTranslations("search.map");
  if (!apiKey) {
    return (
      <div
        data-testid="map-notice"
        className="flex h-full min-h-72 items-center justify-center rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground"
      >
        {t("noKey")}
      </div>
    );
  }
  return (
    <APIProvider apiKey={apiKey}>
      <div data-testid="results-map" aria-label={t("label")} className="h-96 w-full overflow-hidden rounded-md border md:h-full md:min-h-96">
        <Map
          mapId="DEMO_MAP_ID"
          defaultCenter={points[0]?.position ?? SEOUL_CENTER}
          defaultZoom={points.length > 0 ? 13 : 11}
          gestureHandling="cooperative"
          disableDefaultUI
          zoomControl
        >
          {points.map((p) => (
            <AdvancedMarker key={p.propertyId} position={p.position} title={p.title} />
          ))}
        </Map>
      </div>
    </APIProvider>
  );
}
