import { MEDIA } from "./media";

// Words of a colour name, so "Attitude Black Mc" finds "Attitude Black Mica" and
// "Cafe White & Midnight Black (Taisor/Ebella)" finds "Cafe White with Midnight Black".
function colourWords(name: string) {
  const s = name.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\bmc\b/g, "mica").replace(/\bgf\b/g, "glass flake");
  const twoTone = /&| with |dual tone/.test(s);
  const base = s.split(/&| with |dual tone/)[0].replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
  return { base, twoTone };
}

/** The photo of this model in the named colour, or null when Toyota has no picture of that colour. */
export function colourPhoto(slug: string, colour?: string | null): string | null {
  const list = MEDIA[slug]?.colours ?? [];
  if (!colour || list.length === 0) return null;
  const want = colourWords(colour);
  let best: { image: string; score: number } | null = null;
  for (const c of list) {
    const have = colourWords(c.name);
    if (have.base[0] !== want.base[0]) continue;
    const common = want.base.filter((w) => have.base.includes(w)).length;
    let score = common / Math.max(want.base.length, have.base.length);
    if (score < 0.5) continue;
    if (have.twoTone === want.twoTone) score += 0.25;
    if (!best || score > best.score) best = { image: c.image, score };
  }
  return best?.image ?? null;
}

/** The main picture of a model: its first colour photo, else Toyota's brochure picture. */
export const carPhoto = (slug: string) => MEDIA[slug]?.colours[0]?.image ?? MEDIA[slug]?.car ?? null;
