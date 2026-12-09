"use client";

import { AdvancedMarker, APIProvider, Map, type MapMouseEvent } from "@vis.gl/react-google-maps";

const SEOUL_CENTER = { lat: 37.5665, lng: 126.978 };

export type Pin = { lat: number; lng: number } | null;

/** Click-to-place, draggable pin. Only rendered when a Maps browser key is configured. */
export function PinPickerMap({
  apiKey,
  pin,
  onChange,
}: {
  apiKey: string;
  pin: Pin;
  onChange: (pin: { lat: number; lng: number }) => void;
}) {
  return (
    <APIProvider apiKey={apiKey}>
      <div className="h-72 w-full overflow-hidden rounded-md border">
        <Map
          mapId="DEMO_MAP_ID"
          defaultCenter={pin ?? SEOUL_CENTER}
          defaultZoom={pin ? 15 : 11}
          gestureHandling="cooperative"
          disableDefaultUI
          zoomControl
          onClick={(e: MapMouseEvent) => {
            const ll = e.detail.latLng;
            if (ll) onChange({ lat: ll.lat, lng: ll.lng });
          }}
        >
          {pin && (
            <AdvancedMarker
              position={pin}
              draggable
              onDragEnd={(e: google.maps.MapMouseEvent) => {
                if (e.latLng) onChange({ lat: e.latLng.lat(), lng: e.latLng.lng() });
              }}
            />
          )}
        </Map>
      </div>
    </APIProvider>
  );
}
