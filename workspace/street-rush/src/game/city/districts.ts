/**
 * STREET RUSH city engine — ten original districts along the 18.22 km ring.
 *
 * The existing dedicated builders stay untouched: the industrial edge
 * (0.115–0.25) keeps its factories/warehouses builder, the bridge span
 * (0.45–0.575) keeps the grand bridge, and the mountain pass (0.575–0.79)
 * keeps its forest road. Districts below therefore tile exactly the
 * buildable windows of the ring; `districtAt()` returns undefined inside the
 * dedicated spans.
 */
import type { BuildingCat, Style } from "./library";

export interface District {
  id: string;
  name: string;
  /** ring fraction [from, to) */
  from: number;
  to: number;
  cats: BuildingCat[];
  /** district LED/neon accent (builder tints signage strips) */
  accent: string;
  /** design density multiplier for frontage rows */
  density: number;
  maxH: number;
  styles: Style[];
  desc: string;
}

export const DISTRICTS: District[] = [
  { id: "metropolis", name: "Metropolis Central", from: 0, to: 0.0575, cats: ["skyscraper", "commercial", "parking"], accent: "#5ec6ff", density: 1.15, maxH: 178, styles: ["glass", "contemporary"], desc: "Dense corporate towers, elevated highway frontage, glass architecture." },
  { id: "entertainment", name: "Entertainment District", from: 0.0575, to: 0.115, cats: ["landmark", "commercial", "roadside"], accent: "#ff2e55", density: 1.2, maxH: 120, styles: ["futuristic", "commercial"], desc: "Neon arcades, event centres, animated advertising screens." },
  { id: "financial", name: "Financial District", from: 0.25, to: 0.3125, cats: ["skyscraper", "commercial", "parking"], accent: "#8f6cff", density: 1.1, maxH: 165, styles: ["glass", "minimalist"], desc: "Headquarters towers over modern plazas." },
  { id: "shopping", name: "Commercial District", from: 0.3125, to: 0.375, cats: ["shopping", "commercial", "roadside"], accent: "#ffb020", density: 1.25, maxH: 30, styles: ["commercial", "contemporary"], desc: "Malls, restaurants and retail frontage." },
  { id: "coastal", name: "Coastal District", from: 0.375, to: 0.4125, cats: ["hotel", "residential", "roadside"], accent: "#3dff9e", density: 1, maxH: 70, styles: ["coastal", "luxury"], desc: "Waterfront towers along the riverside approach." },
  { id: "hotels", name: "Luxury District", from: 0.4125, to: 0.45, cats: ["hotel", "shopping", "residential"], accent: "#ffd75e", density: 1.05, maxH: 88, styles: ["luxury", "coastal"], desc: "Premium hotels, landscaped plazas, showrooms." },
  { id: "residential", name: "High-Density Residential", from: 0.79, to: 0.845, cats: ["residential", "parking", "service"], accent: "#ff7a2e", density: 1.2, maxH: 52, styles: ["dense", "mixed"], desc: "Apartment slabs, parking decks, street markets." },
  { id: "future", name: "Future City District", from: 0.845, to: 0.895, cats: ["skyscraper", "landmark"], accent: "#29e6ff", density: 1.1, maxH: 160, styles: ["futuristic"], desc: "Original geometric towers with LED crown lighting." },
  { id: "airport", name: "Airport District", from: 0.895, to: 0.945, cats: ["industrial", "parking", "service"], accent: "#5ec6ff", density: 0.9, maxH: 22, styles: ["industrial", "minimalist"], desc: "Hangar-scale terminals, parking structures, service yards." },
  { id: "oldcity", name: "Old City District", from: 0.945, to: 1, cats: ["roadside", "residential", "commercial"], accent: "#ffd75e", density: 1.3, maxH: 16, styles: ["mixed", "dense"], desc: "Narrow-market traditional-modern frontage by the start/finish." },
];

/** District covering the ring fraction f, or undefined in dedicated builder spans. */
export function districtAt(f: number): District | undefined {
  return DISTRICTS.find((d) => f >= d.from && f < d.to);
}

/** Deterministic design pick for placement index n within a district. */
export function pickDesign(d: District, n: number, pool: Map<BuildingCat, number[]>): { di: number; accent?: string } {
  const cat = d.cats[n % d.cats.length];
  const list = pool.get(cat)!;
  const di = list[(Math.floor(n / d.cats.length) * 5 + n * 3) % list.length];
  return n % 3 === 0 ? { di, accent: d.accent } : { di };
}
