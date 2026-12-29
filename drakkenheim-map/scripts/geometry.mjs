/**
 * Drakkenheim Tactical Map — Pure geometry helpers for normalized (0..1) map space.
 */

export function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, Math.round(n * 10000) / 10000));
}

export function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function isValidCoord(v) {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string" && v.trim() !== "") return Number.isFinite(Number(v));
  return false;
}

export function normalizePolygonPoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const pt of points) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    if (!isValidCoord(pt[0]) || !isValidCoord(pt[1])) continue;
    out.push([clamp01(Number(pt[0])), clamp01(Number(pt[1]))]);
  }
  return out;
}

export function pointInPolygon(x, y, points) {
  if (!Array.isArray(points) || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    const intersects = ((yi > y) !== (yj > y)) &&
      (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

export function polygonArea(points) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += (points[j][0] * points[i][1]) - (points[i][0] * points[j][1]);
  }
  return Math.abs(sum) * 0.5;
}

export function polygonBounds(points) {
  if (!Array.isArray(points) || !points.length) {
    return { minX: 0.5, minY: 0.5, maxX: 0.5, maxY: 0.5, width: 0, height: 0 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY)
  };
}

function minEdgeDistance(x, y, points) {
  let best = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const d = distToSegment(x, y, points[j][0], points[j][1], points[i][0], points[i][1]);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Computes a visual label anchor guaranteed to lie inside the polygon even for
 * concave/L-shaped districts (uses area-weighted centroid when safely interior,
 * otherwise picks the deepest interior point via bounded grid search).
 */
export function polygonVisualCenter(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return { x: 0.5, y: 0.5 };
  }

  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [x0, y0] = points[j];
    const [x1, y1] = points[i];
    const f = x0 * y1 - x1 * y0;
    twiceArea += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }

  const bounds = polygonBounds(points);
  let bestX = (bounds.minX + bounds.maxX) * 0.5;
  let bestY = (bounds.minY + bounds.maxY) * 0.5;
  let bestDist = -1;

  if (Math.abs(twiceArea) > 1e-8) {
    const acx = cx / (3 * twiceArea);
    const acy = cy / (3 * twiceArea);
    if (pointInPolygon(acx, acy, points)) {
      const d = minEdgeDistance(acx, acy, points);
      const minDim = Math.min(bounds.width, bounds.height);
      // If centroid sits comfortably inside the polygon, use it directly
      if (d >= minDim * 0.14) {
        return { x: clamp01(acx), y: clamp01(acy) };
      }
      bestX = acx;
      bestY = acy;
      bestDist = d;
    }
  }

  // Fallback: grid sample interior to find pole of inaccessibility
  const steps = 11;
  for (let ix = 1; ix <= steps; ix++) {
    const tx = bounds.minX + (bounds.width * ix) / (steps + 1);
    for (let iy = 1; iy <= steps; iy++) {
      const ty = bounds.minY + (bounds.height * iy) / (steps + 1);
      if (!pointInPolygon(tx, ty, points)) continue;
      const d = minEdgeDistance(tx, ty, points);
      if (d > bestDist) {
        bestDist = d;
        bestX = tx;
        bestY = ty;
      }
    }
  }

  // Fallback for ultra-thin concave/L-shaped polygons narrower than the grid step:
  // probe horizontal scanlines at every edge midpoint Y and pick deepest interior midpoint
  if (bestDist < 0) {
    const probeYs = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      probeYs.push((points[j][1] + points[i][1]) * 0.5);
    }
    for (const py of probeYs) {
      const xs = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [x0, y0] = points[j];
        const [x1, y1] = points[i];
        if ((y0 > py) !== (y1 > py)) {
          xs.push(x0 + ((py - y0) * (x1 - x0)) / ((y1 - y0) || 1e-12));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const mx = (xs[k] + xs[k + 1]) * 0.5;
        if (!pointInPolygon(mx, py, points)) continue;
        const d = minEdgeDistance(mx, py, points);
        if (d > bestDist) {
          bestDist = d;
          bestX = mx;
          bestY = py;
        }
      }
    }
  }

  if (bestDist < 0) {
    bestX = points[0][0];
    bestY = points[0][1];
  }

  return { x: clamp01(bestX), y: clamp01(bestY) };
}
