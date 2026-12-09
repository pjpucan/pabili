import { normalize } from "./text";

// Delivery areas for the pilot: Taguig barangays and well-known places.
// Coordinates are approximate centre points, good enough for distance-based
// delivery fees. For production, replace findArea() with a geocoding API
// (Google Maps or Mapbox) and keep this list as a fallback.

export interface Area {
  name: string;
  aliases: string[];
  lat: number;
  lng: number;
}

export const AREAS: Area[] = [
  { name: "Fort Bonifacio (BGC)", aliases: ["bgc", "fort bonifacio", "bonifacio global city", "the fort", "high street", "uptown bgc", "market market"], lat: 14.5509, lng: 121.0503 },
  { name: "McKinley Hill", aliases: ["mckinley hill", "mckinley", "venice grand canal"], lat: 14.533, lng: 121.051 },
  { name: "Pinagsama", aliases: ["pinagsama", "c5 pinagsama"], lat: 14.529, lng: 121.056 },
  { name: "Ususan", aliases: ["ususan"], lat: 14.536, lng: 121.069 },
  { name: "Wawa", aliases: ["wawa"], lat: 14.53, lng: 121.073 },
  { name: "Tuktukan", aliases: ["tuktukan"], lat: 14.528, lng: 121.078 },
  { name: "Santa Ana", aliases: ["santa ana", "sta ana", "sta. ana"], lat: 14.527, lng: 121.076 },
  { name: "Bambang", aliases: ["bambang"], lat: 14.523, lng: 121.074 },
  { name: "San Miguel", aliases: ["san miguel"], lat: 14.525, lng: 121.08 },
  { name: "Palingon", aliases: ["palingon"], lat: 14.518, lng: 121.078 },
  { name: "Hagonoy", aliases: ["hagonoy"], lat: 14.514, lng: 121.074 },
  { name: "Calzada", aliases: ["calzada"], lat: 14.532, lng: 121.082 },
  { name: "Ligid-Tipas", aliases: ["ligid tipas", "ligid"], lat: 14.538, lng: 121.083 },
  { name: "Ibayo-Tipas", aliases: ["ibayo tipas", "ibayo"], lat: 14.541, lng: 121.086 },
  { name: "Napindan", aliases: ["napindan"], lat: 14.542, lng: 121.095 },
  { name: "Katuparan", aliases: ["katuparan"], lat: 14.519, lng: 121.058 },
  { name: "North Signal Village", aliases: ["north signal", "north signal village"], lat: 14.52, lng: 121.056 },
  { name: "Signal Village", aliases: ["signal village", "signal", "central signal"], lat: 14.511, lng: 121.056 },
  { name: "South Signal Village", aliases: ["south signal", "south signal village"], lat: 14.503, lng: 121.056 },
  { name: "Western Bicutan", aliases: ["western bicutan", "west bicutan", "fti", "arca south"], lat: 14.5096, lng: 121.04 },
  { name: "Upper Bicutan", aliases: ["upper bicutan"], lat: 14.499, lng: 121.05 },
  { name: "Central Bicutan", aliases: ["central bicutan"], lat: 14.491, lng: 121.052 },
  { name: "Lower Bicutan", aliases: ["lower bicutan"], lat: 14.488, lng: 121.064 },
  { name: "New Lower Bicutan", aliases: ["new lower bicutan"], lat: 14.5, lng: 121.065 },
  { name: "Bagumbayan", aliases: ["bagumbayan"], lat: 14.487, lng: 121.058 },
  { name: "Tanyag", aliases: ["tanyag"], lat: 14.494, lng: 121.058 },
  { name: "Maharlika Village", aliases: ["maharlika", "maharlika village"], lat: 14.498, lng: 121.052 },
  { name: "North Daang Hari", aliases: ["north daang hari"], lat: 14.505, lng: 121.047 },
  { name: "South Daang Hari", aliases: ["south daang hari", "daang hari"], lat: 14.497, lng: 121.047 },
];

/** Finds the area named in an address. Longer, more specific names win ("north signal" over "signal"). */
export function findArea(address: string): Area | null {
  const text = ` ${normalize(address)} `;
  let best: { area: Area; len: number } | null = null;
  for (const area of AREAS) {
    for (const alias of [area.name, ...area.aliases]) {
      const a = normalize(alias);
      if (a && text.includes(` ${a} `) && (!best || a.length > best.len)) best = { area, len: a.length };
    }
  }
  return best?.area ?? null;
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
