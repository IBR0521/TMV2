'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { MapView, Notice, type LatLng } from '@/ui';
import { placeFacilityPin } from '@/server/actions/facilities';

/**
 * The dock on a map, and the way to correct it.
 *
 * Dragging the pin moves it; a facility nobody could place takes a click
 * where the gate is. Either way the spot is saved as placed by hand, which
 * the geocoding job never overwrites.
 */
export function FacilityMap({ facilityId, at }: { facilityId: string; at: LatLng | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** Shown at once where it was dropped, before the save comes back. */
  const [moved, setMoved] = useState<LatLng | null>(null);

  function place(spot: LatLng) {
    setMoved(spot);
    setError(null);
    startTransition(async () => {
      const result = await placeFacilityPin({ facilityId, lat: spot.lat, lng: spot.lng });
      if (!result.ok) {
        setError(result.error);
        setMoved(null);
        return;
      }
      router.refresh();
    });
  }

  const pin = moved ?? at;

  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <MapView label="Where this facility is" pin={pin} onPin={place} />
      {error !== null ? (
        <Notice tone="warning" label="Not saved">
          {error}
        </Notice>
      ) : (
        <Notice label={pending ? 'Saving' : pin === null ? 'Not placed' : 'Pin'}>
          {pin === null
            ? 'Click the map where trucks check in. Zoom in first for a precise spot.'
            : 'Drag the pin to where trucks check in if it is in the wrong place.'}
        </Notice>
      )}
    </div>
  );
}
