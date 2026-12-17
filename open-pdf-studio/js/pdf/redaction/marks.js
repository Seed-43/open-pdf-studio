// App redaction marks → redaction areas in PDF user space (#762).
//
// A mark is stored like other rectangle annotations: top-left origin, scale
// 1, in the displayed (rotated) page space, optionally rotated about its
// centre by `rotation` degrees. Each corner goes through the same mapping as
// the saver (makePointMapper), so a mark on a rotated page or with its own
// rotation becomes the quadrilateral the user sees.

import { makePointMapper } from '../saver/correction-dicts.js';
import { normaliseConvex, convexIntersect } from './geometry.js';

/** '#rrggbb' → [r, g, b] in 0..1 (black when invalid). */
export function fillOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
}

/** Corners of a mark in app page space (clockwise on screen). */
export function markCorners(ann) {
  const { x, y, width: w, height: h } = ann;
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const deg = Number(ann.rotation) || 0;
  if (!deg) return pts;
  const cx = x + w / 2, cy = y + h / 2;
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return pts.map(([px, py]) => [cx + (px - cx) * c - (py - cy) * s, cy + (px - cx) * s + (py - cy) * c]);
}

/** Is a mark's geometry usable (finite, positive size)? */
export function isValidMark(ann) {
  return !!ann && [ann.x, ann.y, ann.width, ann.height].every(Number.isFinite) && ann.width > 0 && ann.height > 0
    && (ann.polygon == null || polygonPoints(ann.polygon) !== null);
}

/** A mark's own outline, if it has one: [[x, y], ...] in app page space, 3 or more finite points. */
function polygonPoints(poly) {
  if (!Array.isArray(poly) || poly.length < 3) return null;
  const out = [];
  for (const p of poly) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return out;
}

const kruis = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/**
 * Cut an outline of any shape (concave too, not self-crossing) into convex
 * pieces: triangles by ear clipping. The redaction core takes convex areas.
 */
export function convexPieces(poly) {
  const pts = polygonPoints(poly);
  if (!pts) return [];
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (Math.abs(area) < 1e-9) return [];
  const v = area > 0 ? pts.slice() : pts.slice().reverse();   // counter-clockwise
  const inDriehoek = (p, a, b, c) => kruis(a, b, p) >= -1e-9 && kruis(b, c, p) >= -1e-9 && kruis(c, a, p) >= -1e-9;
  const uit = [];
  let guard = v.length * v.length + 10;
  while (v.length > 3 && guard-- > 0) {
    let oor = -1;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length], b = v[i], c = v[(i + 1) % v.length];
      if (kruis(a, b, c) <= 1e-9) continue;              // reflex or flat corner
      let leeg = true;
      for (const p of v) { if (p !== a && p !== b && p !== c && inDriehoek(p, a, b, c)) { leeg = false; break; } }
      if (leeg) { oor = i; break; }
    }
    if (oor < 0) return [];                               // self-crossing: no ear
    const a = v[(oor + v.length - 1) % v.length], b = v[oor], c = v[(oor + 1) % v.length];
    uit.push([a, b, c]);
    v.splice(oor, 1);
  }
  if (v.length === 3 && Math.abs(kruis(v[0], v[1], v[2])) > 1e-9) uit.push(v);
  return uit;
}

/** The convex areas a mark covers, in app page space: its outline cut into pieces, or its (rotated) rectangle. */
export function markPolygons(ann) {
  if (ann?.polygon != null) return convexPieces(ann.polygon);
  return [markCorners(ann)];
}

/**
 * Convert marks to areas.
 * @param {object[]} anns redaction marks (type 'redaction')
 * @param {(pageNum:number) => {rotation:number, cropBox:{x,y,width,height}}|null} pageInfo
 * @returns {{marks: object[], invalid: object[]}}
 */
export function marksFromAnnotations(anns, pageInfo) {
  const marks = [], invalid = [];
  for (const a of anns) {
    const info = pageInfo(a.page);
    if (!info || !isValidMark(a)) { invalid.push(a); continue; }
    const map = makePointMapper(info.rotation, info.cropBox);
    const stukken = markPolygons(a).map((poly) => poly.map(([px, py]) => { const p = map(px, py); return [p.x, p.y]; }));
    if (!stukken.length || stukken.some((q) => !normaliseConvex(q))) { invalid.push(a); continue; }
    for (const quad of stukken) marks.push({ id: a.id, pageIndex: a.page - 1, quad, fill: fillOf(a.overlayColor || '#000000') });
  }
  return { marks, invalid };
}

/** Does an app-space rectangle {x,y,width,height} touch any mark (app space)? */
export function boundsTouchMarks(bounds, marks) {
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return false;
  const b = [[bounds.x, bounds.y], [bounds.x + bounds.width, bounds.y], [bounds.x + bounds.width, bounds.y + bounds.height], [bounds.x, bounds.y + bounds.height]];
  return marks.some((m) => markPolygons(m).some((q) => convexIntersect(b, q)));
}

/** Does an OCR word ({left, top, width, height}: points, top-left of the CropBox) touch an area (PDF space)? */
export function ocrWordTouches(word, cropBox, quads) {
  if (!word || ![word.left, word.top, word.width, word.height].every(Number.isFinite)) return false;
  const x0 = cropBox.x + word.left, x1 = x0 + word.width;
  const yTop = cropBox.y + cropBox.height - word.top, y0 = yTop - word.height;
  const box = [[x0, y0], [x1, y0], [x1, yTop], [x0, yTop]];
  return quads.some((q) => convexIntersect(box, q));
}
