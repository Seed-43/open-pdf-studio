// Gekozen aantal miniatuurkolommen (schuif boven de miniaturen). 0 = zoveel
// als er passen. De keuze is een bovengrens: een miniatuur wordt nooit
// smaller dan MIN_KOLOM, dus in een smal paneel passen er minder; wordt het
// paneel breder, dan komen er weer kolommen bij tot het gekozen aantal.
// Onthouden per computer.

import { aantalKolommen, KOLOM_GAP, MIN_KOLOM } from './miniatuur-maat.js';

const SLEUTEL = 'opds.thumbnailColumns';
const luisteraars = new Set();
let gekozen = (() => {
  try { const n = Number(localStorage.getItem(SLEUTEL)); return Number.isInteger(n) && n > 0 ? n : 0; } catch { return 0; }
})();

export function gekozenKolommen() { return gekozen; }

export function zetGekozenKolommen(n) {
  const nieuw = Number.isInteger(n) && n > 0 ? n : 0;
  if (nieuw === gekozen) return;
  gekozen = nieuw;
  try { if (nieuw) localStorage.setItem(SLEUTEL, String(nieuw)); else localStorage.removeItem(SLEUTEL); } catch {}
  for (const f of luisteraars) { try { f(nieuw); } catch {} }
}

export function bijKolomWijziging(f) { luisteraars.add(f); return () => luisteraars.delete(f); }

/** Kolommen bij `beschikbaar` px: de keuze, maar nooit meer dan er passen. */
export function getoondeKolommen(beschikbaar, keuze = gekozen, min = MIN_KOLOM, gap = KOLOM_GAP) {
  const max = aantalKolommen(beschikbaar, min, gap);
  return keuze > 0 ? Math.min(keuze, max) : max;
}
