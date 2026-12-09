"use client";

import { useEffect } from "react";
import { APIProvider, Map, useMap } from "@vis.gl/react-google-maps";
import { useTranslations } from "next-intl";

type Center = { lat: number; lng: number };

function ApproxCircle({ center, radiusM }: { center: Center; radiusM: number }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const circle = new google.maps.Circle({
      map,
      center,
      radius: radiusM,
      strokeColor: "#2563eb",
      strokeOpacity: 0.8,
      strokeWeight: 2,
      fillColor: "#2563eb",
      fillOpacity: 0.15,
    });
    return () => circle.setMap(null);
  }, [map, center, radiusM]);
  return null;
}

/** Shows the approximate area only. `center` is the already-obfuscated point (DTO field). */
export function ApproxMap({
  apiKey,
  center,
  radiusM,
}: {
  apiKey: string | undefined;
  center: Center;
  radiusM: number;
}) {
  const t = useTranslations("property.map");
  if (!apiKey) {
    return (
      <div
        data-testid="map-notice"
        className="flex h-48 items-center justify-center rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground"
      >
        {t("noKey")}
      </div>
    );
  }
  return (
    <APIProvider apiKey={apiKey}>
      <div data-testid="approx-map" className="h-72 w-full overflow-hidden rounded-md border">
        <Map
          mapId="DEMO_MAP_ID"
          defaultCenter={center}
          defaultZoom={15}
          gestureHandling="cooperative"
          disableDefaultUI
          zoomControl
        >
          <ApproxCircle center={center} radiusM={radiusM} />
        </Map>
      </div>
    </APIProvider>
  );
}
