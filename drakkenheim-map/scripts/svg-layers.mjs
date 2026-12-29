/**
 * Drakkenheim Tactical Map v2.0 — Чистый векторный SVG-рендерер:
 * 1) Регионы (геометрические полигоны с заливками solid/hatch/dots/outline, подсветкой ресурсов и ручками вершин)
 * 2) Маршруты (карандаш + пунктирные ломаные со стрелками без мыла при любом зуме)
 * 3) Тактическая линейка (отрезки, пилюли расстояний и итоговый бейдж — идеально чёткие до 800%)
 */

import {
  REGION_STATUS_MAP,
  REGION_FACTION_MAP,
  REGION_RESOURCE_MAP
} from "./constants.mjs";

import {
  polygonVisualCenter,
  polygonBounds
} from "./geometry.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = String(text);
  return el;
}

function ptsToSvgAttr(points, stageW, stageH) {
  return points.map(([x, y]) => `${(x * stageW).toFixed(2)},${(y * stageH).toFixed(2)}`).join(" ");
}

export function getRegionDisplayColor(region, colorMode = "status") {
  if (colorMode === "faction") {
    return REGION_FACTION_MAP[region.faction]?.hex || "#94a3b8";
  }
  if (colorMode === "custom") {
    return region.color || "#c99a4a";
  }
  return REGION_STATUS_MAP[region.status]?.hex || "#64748b";
}

function ensurePattern(defs, kind, colorHex, zoom) {
  const safeHex = colorHex.replace(/[^0-9a-f]/gi, "");
  const scaleStep = Math.round(Math.max(5, Math.min(22, 12 / Math.pow(Math.max(0.5, zoom), 0.55))));
  const id = `dm-pat-${kind}-${safeHex}-${scaleStep}`;
  if (defs.querySelector(`#${id}`)) return `url(#${id})`;

  const pat = svgEl("pattern", {
    id,
    width: scaleStep,
    height: scaleStep,
    patternUnits: "userSpaceOnUse",
    patternTransform: kind === "hatch" ? "rotate(45)" : undefined
  });

  if (kind === "hatch") {
    pat.appendChild(svgEl("rect", {
      x: 0, y: 0, width: scaleStep, height: scaleStep,
      fill: colorHex, "fill-opacity": 0.25
    }));
    pat.appendChild(svgEl("line", {
      x1: 0, y1: 0, x2: 0, y2: scaleStep,
      stroke: colorHex, "stroke-width": Math.max(1.4, scaleStep * 0.26), "stroke-opacity": 0.85
    }));
  } else if (kind === "dots") {
    pat.appendChild(svgEl("rect", {
      x: 0, y: 0, width: scaleStep, height: scaleStep,
      fill: colorHex, "fill-opacity": 0.18
    }));
    pat.appendChild(svgEl("circle", {
      cx: scaleStep * 0.5, cy: scaleStep * 0.5,
      r: Math.max(1.2, scaleStep * 0.19),
      fill: colorHex, "fill-opacity": 0.9
    }));
  }

  defs.appendChild(pat);
  return `url(#${id})`;
}

// =============================================================================
// 1. ВЕКТОРНЫЙ СЛОЙ РЕГИОНОВ ДРАККЕНХЕЙМА
// =============================================================================

export function renderRegionsSvg(rootSvg, {
  stageW,
  stageH,
  zoom,
  regions = [],
  isGM = false,
  colorMode = "status",
  resourceFilter = null,
  activeTool = "view",
  selectedRegionId = null,
  editingRegionId = null,
  hoverRegionId = null,
  draftPoints = [],
  hoverNorm = null,
  canEditGeometry = false
}) {
  if (!rootSvg) return;
  rootSvg.setAttribute("viewBox", `0 0 ${stageW} ${stageH}`);
  rootSvg.setAttribute("preserveAspectRatio", "none");
  rootSvg.replaceChildren();

  const z = Math.max(0.5, zoom || 1);
  const inv = 1 / z;
  const strokeInv = 1 / Math.pow(z, 0.72);
  const interactivePolys = activeTool === "view" || activeTool === "region";

  const defs = svgEl("defs");
  rootSvg.appendChild(defs);

  const polysGroup = svgEl("g", { class: "dm-svg-regions-polys" });
  const labelsGroup = svgEl("g", { class: "dm-svg-regions-labels", "pointer-events": "none" });
  const editGroup = svgEl("g", { class: "dm-svg-regions-edit" });
  rootSvg.appendChild(polysGroup);
  rootSvg.appendChild(labelsGroup);
  rootSvg.appendChild(editGroup);

  for (const reg of regions) {
    if (reg.hidden && !isGM) continue;
    if (!Array.isArray(reg.points) || reg.points.length < 3) continue;

    const color = getRegionDisplayColor(reg, colorMode);
    const isSelected = reg.id === selectedRegionId || reg.id === editingRegionId;
    const isHovered = reg.id === hoverRegionId;
    const matchesFilter = !resourceFilter || (reg.resources || []).includes(resourceFilter);
    const dimmed = Boolean(resourceFilter && !matchesFilter);

    const effectiveFillStyle = (reg.status === "depleted" && reg.fillStyle === "solid")
      ? "hatch"
      : (reg.fillStyle || "solid");

    let fillAttr = color;
    let fillOpacity = Number.isFinite(Number(reg.fillOpacity)) ? Number(reg.fillOpacity) : 0.22;

    if (effectiveFillStyle === "outline") {
      fillAttr = "none";
      fillOpacity = 0;
    } else if (effectiveFillStyle === "hatch" || effectiveFillStyle === "dots") {
      fillAttr = ensurePattern(defs, effectiveFillStyle, color, z);
      fillOpacity = Math.min(0.80, fillOpacity * 2.0);
    }

    if (isHovered || isSelected) {
      fillOpacity = effectiveFillStyle === "outline" ? 0.14 : Math.min(0.94, fillOpacity + 0.14);
      if (effectiveFillStyle === "outline") fillAttr = color;
    }
    if (resourceFilter && matchesFilter) {
      fillOpacity = Math.min(0.94, Math.max(0.32, fillOpacity + 0.12));
      if (effectiveFillStyle === "outline") fillAttr = color;
    }
    if (dimmed) {
      fillOpacity *= 0.22;
    }

    const baseStrokeW = (isSelected ? 3.0 : (isHovered ? 2.5 : (resourceFilter && matchesFilter ? 2.8 : 1.8))) * strokeInv;
    const isDashed = reg.hidden || reg.status === "unexplored";
    const dashAttr = isDashed ? `${(7 * strokeInv).toFixed(1)} ${(5 * strokeInv).toFixed(1)}` : undefined;

    const polyClasses = [
      "dm-svg-region",
      reg.hidden ? "is-hidden-region" : "",
      isSelected ? "is-selected" : "",
      isHovered ? "is-hovered" : "",
      (resourceFilter && matchesFilter) ? "is-filter-match" : "",
      dimmed ? "is-filter-dim" : ""
    ].filter(Boolean).join(" ");

    // Outer subtle dark halo for crisp contrast against light/dark map textures
    if (!dimmed) {
      polysGroup.appendChild(svgEl("polygon", {
        points: ptsToSvgAttr(reg.points, stageW, stageH),
        fill: "none",
        stroke: "rgba(7, 9, 14, 0.72)",
        "stroke-width": (baseStrokeW + 2.0 * strokeInv).toFixed(2),
        "stroke-linejoin": "round",
        "pointer-events": "none"
      }));
    }

    const poly = svgEl("polygon", {
      class: polyClasses,
      "data-region-id": reg.id,
      points: ptsToSvgAttr(reg.points, stageW, stageH),
      fill: fillAttr,
      "fill-opacity": fillOpacity.toFixed(2),
      stroke: color,
      "stroke-width": baseStrokeW.toFixed(2),
      "stroke-opacity": dimmed ? "0.26" : (isSelected || isHovered ? "1" : "0.86"),
      "stroke-dasharray": dashAttr,
      "stroke-linejoin": "round",
      "pointer-events": interactivePolys ? "all" : "none"
    });
    polysGroup.appendChild(poly);

    // Label + resource badges at visual interior center
    const bounds = polygonBounds(reg.points);
    const screenW = bounds.width * stageW * z;
    const screenH = bounds.height * stageH * z;
    if (screenW >= 46 && screenH >= 24 && !dimmed) {
      const center = polygonVisualCenter(reg.points);
      const cx = center.x * stageW;
      const cy = center.y * stageH;

      const fontPx = 11.5 * inv;
      const charW = fontPx * 0.67;
      const labelText = reg.name.length > 26 ? `${reg.name.slice(0, 24)}…` : reg.name;
      const displayText = reg.hidden ? `◌ ${labelText}` : labelText;
      const pillW = Math.max(54 * inv, displayText.length * charW + 22 * inv);
      const pillH = 20 * inv;

      const gLabel = svgEl("g", {
        class: "dm-svg-region-label",
        transform: `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`
      });

      gLabel.appendChild(svgEl("rect", {
        x: (-pillW / 2).toFixed(2),
        y: (-pillH / 2).toFixed(2),
        width: pillW.toFixed(2),
        height: pillH.toFixed(2),
        rx: (5 * inv).toFixed(2),
        fill: "rgba(9, 12, 20, 0.84)",
        stroke: color,
        "stroke-opacity": isSelected || isHovered ? "0.95" : "0.58",
        "stroke-width": (1.2 * inv).toFixed(2)
      }));

      const titleEl = svgEl("text", {
        x: 0,
        y: (0.5 * inv).toFixed(2),
        "text-anchor": "middle",
        "dominant-baseline": "middle",
        "font-size": fontPx.toFixed(2),
        "font-weight": "700",
        fill: reg.hidden ? "#c4b5fd" : "#f4ead5",
        "font-family": "Georgia, serif"
      }, displayText);
      gLabel.appendChild(titleEl);

      // Compact resource badge dots underneath the district name
      const resList = (reg.resources || []).map((id) => REGION_RESOURCE_MAP[id]).filter(Boolean);
      const customCount = (reg.customResources || []).length;
      const totalRes = resList.length + customCount;
      if (totalRes > 0 && screenH >= 42) {
        const shown = resList.slice(0, 5);
        const overflow = totalRes - shown.length;
        const count = shown.length + (overflow > 0 ? 1 : 0);
        const dotR = 7.2 * inv;
        const gap = 16.5 * inv;
        const startX = -((count - 1) * gap) / 2;
        const rowY = pillH / 2 + 10.5 * inv;

        shown.forEach((res, idx) => {
          const dx = startX + idx * gap;
          const isMatch = resourceFilter && res.id === resourceFilter;
          gLabel.appendChild(svgEl("circle", {
            cx: dx.toFixed(2),
            cy: rowY.toFixed(2),
            r: (isMatch ? dotR * 1.2 : dotR).toFixed(2),
            fill: "rgba(10, 13, 21, 0.92)",
            stroke: res.hex,
            "stroke-width": ((isMatch ? 2.1 : 1.4) * inv).toFixed(2)
          }));
          gLabel.appendChild(svgEl("text", {
            x: dx.toFixed(2),
            y: (rowY + 0.5 * inv).toFixed(2),
            "text-anchor": "middle",
            "dominant-baseline": "middle",
            "font-size": (8.5 * inv).toFixed(2),
            "font-weight": "800",
            fill: res.hex,
            "font-family": "sans-serif"
          }, res.glyph));
        });

        if (overflow > 0) {
          const dx = startX + shown.length * gap;
          gLabel.appendChild(svgEl("circle", {
            cx: dx.toFixed(2),
            cy: rowY.toFixed(2),
            r: dotR.toFixed(2),
            fill: "rgba(10, 13, 21, 0.92)",
            stroke: "#f0cb7d",
            "stroke-width": (1.2 * inv).toFixed(2)
          }));
          gLabel.appendChild(svgEl("text", {
            x: dx.toFixed(2),
            y: (rowY + 0.5 * inv).toFixed(2),
            "text-anchor": "middle",
            "dominant-baseline": "middle",
            "font-size": (7.5 * inv).toFixed(2),
            "font-weight": "700",
            fill: "#f0cb7d",
            "font-family": "sans-serif"
          }, `+${overflow}`));
        }
      }

      labelsGroup.appendChild(gLabel);
    }
  }

  // --- ГЕОМЕТРИЧЕСКОЕ ПОСТРОЕНИЕ НОВОГО ПОЛИГОНА (ЧЕРНОВИК) ---
  if (Array.isArray(draftPoints) && draftPoints.length > 0) {
    const previewPts = hoverNorm ? [...draftPoints, [hoverNorm.x, hoverNorm.y]] : [...draftPoints];
    if (previewPts.length >= 3) {
      editGroup.appendChild(svgEl("polygon", {
        points: ptsToSvgAttr(previewPts, stageW, stageH),
        fill: "#f0cb7d",
        "fill-opacity": "0.18",
        stroke: "#f0cb7d",
        "stroke-width": (2.2 * strokeInv).toFixed(2),
        "stroke-dasharray": `${(7 * strokeInv).toFixed(1)} ${(5 * strokeInv).toFixed(1)}`,
        "pointer-events": "none"
      }));
    } else if (previewPts.length === 2) {
      editGroup.appendChild(svgEl("polyline", {
        points: ptsToSvgAttr(previewPts, stageW, stageH),
        fill: "none",
        stroke: "#f0cb7d",
        "stroke-width": (2.2 * strokeInv).toFixed(2),
        "stroke-dasharray": `${(7 * strokeInv).toFixed(1)} ${(5 * strokeInv).toFixed(1)}`,
        "pointer-events": "none"
      }));
    }

    draftPoints.forEach(([px, py], idx) => {
      const isFirst = idx === 0;
      const canSnap = isFirst && draftPoints.length >= 3;
      if (canSnap) {
        editGroup.appendChild(svgEl("circle", {
          class: "dm-svg-snap-ring",
          cx: (px * stageW).toFixed(2),
          cy: (py * stageH).toFixed(2),
          r: (11 * inv).toFixed(2),
          fill: "rgba(240, 203, 125, 0.22)",
          stroke: "#f0cb7d",
          "stroke-width": (1.6 * inv).toFixed(2),
          "pointer-events": "none"
        }));
      }
      editGroup.appendChild(svgEl("circle", {
        cx: (px * stageW).toFixed(2),
        cy: (py * stageH).toFixed(2),
        r: ((isFirst ? 6.5 : 5.2) * inv).toFixed(2),
        fill: isFirst ? "#4ade80" : "#f0cb7d",
        stroke: "#090b10",
        "stroke-width": (2 * inv).toFixed(2),
        "pointer-events": "none"
      }));
    });
  }

  // --- РЕДАКТИРОВАНИЕ УГЛОВ ВЫБРАННОГО РЕГИОНА ---
  if (editingRegionId && canEditGeometry) {
    const target = regions.find((r) => r.id === editingRegionId);
    if (target && target.points.length >= 3) {
      const pts = target.points;
      // Midpoint "+" handles to insert new corner vertices
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const mx = ((a[0] + b[0]) * 0.5) * stageW;
        const my = ((a[1] + b[1]) * 0.5) * stageH;
        const gMid = svgEl("g", {
          class: "dm-svg-mid-handle",
          "data-insert-after": i,
          "data-region-id": target.id,
          "pointer-events": "all"
        });
        gMid.appendChild(svgEl("circle", {
          cx: mx.toFixed(2),
          cy: my.toFixed(2),
          r: (6.2 * inv).toFixed(2),
          fill: "rgba(15, 20, 32, 0.88)",
          stroke: "#c084fc",
          "stroke-width": (1.6 * inv).toFixed(2)
        }));
        gMid.appendChild(svgEl("text", {
          x: mx.toFixed(2),
          y: (my + 0.5 * inv).toFixed(2),
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": (9.5 * inv).toFixed(2),
          "font-weight": "800",
          fill: "#e9d5ff",
          "pointer-events": "none"
        }, "+"));
        editGroup.appendChild(gMid);
      }

      // Draggable corner vertices (RMB removes corner if >=4 points)
      for (let i = 0; i < pts.length; i++) {
        const vx = pts[i][0] * stageW;
        const vy = pts[i][1] * stageH;
        editGroup.appendChild(svgEl("circle", {
          class: "dm-svg-vertex-handle",
          "data-vertex-idx": i,
          "data-region-id": target.id,
          cx: vx.toFixed(2),
          cy: vy.toFixed(2),
          r: (7.5 * inv).toFixed(2),
          fill: "#f0cb7d",
          stroke: "#090b10",
          "stroke-width": (2.2 * inv).toFixed(2),
          "pointer-events": "all"
        }));
      }
    }
  }
}

// =============================================================================
// 2. ВЕКТОРНЫЙ СЛОЙ МАРШРУТОВ (ИДЕАЛЬНАЯ ЧЁТКОСТЬ ПРИ ЛЮБОМ ЗУМЕ)
// =============================================================================

function appendRouteGroup(parent, route, stageW, stageH, zoom, { isHoveredErase = false, isPreview = false } = {}) {
  const pts = route.points;
  if (!pts || pts.length < 2) return;

  const z = Math.max(0.5, zoom || 1);
  // Компенсация толщины при зуме: линии остаются изящными и идеально резкими даже на 800%
  const strokeScale = 1 / Math.pow(z, 0.65);
  const lw = Math.max(1.4, Number(route.width) || 4) * strokeScale;
  const col = isHoveredErase ? "#ff4d6d" : (route.color || "#ffd43b");
  const ptsAttr = ptsToSvgAttr(pts, stageW, stageH);
  const dashAttr = route.kind === "polyline"
    ? `${(12 * strokeScale).toFixed(1)} ${(7 * strokeScale).toFixed(1)}`
    : undefined;

  const g = svgEl("g", {
    opacity: isPreview ? "0.82" : "1",
    "pointer-events": "none"
  });

  // Контрастная подложка тени
  g.appendChild(svgEl("polyline", {
    points: ptsAttr,
    fill: "none",
    stroke: isHoveredErase ? "rgba(255, 60, 60, 0.88)" : "rgba(8, 10, 15, 0.76)",
    "stroke-width": (lw + 3.2 * strokeScale).toFixed(2),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-dasharray": dashAttr
  }));

  // Основная векторная линия маршрута
  g.appendChild(svgEl("polyline", {
    points: ptsAttr,
    fill: "none",
    stroke: col,
    "stroke-width": lw.toFixed(2),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-dasharray": dashAttr
  }));

  if (route.kind === "polyline") {
    const dotR = Math.max(3.4 * strokeScale, lw * 0.92);
    for (const [px, py] of pts) {
      g.appendChild(svgEl("circle", {
        cx: (px * stageW).toFixed(2),
        cy: (py * stageH).toFixed(2),
        r: dotR.toFixed(2),
        fill: col,
        stroke: "#0b0d13",
        "stroke-width": (1.5 * strokeScale).toFixed(2)
      }));
    }

    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const ax = a[0] * stageW, ay = a[1] * stageH;
    const bx = b[0] * stageW, by = b[1] * stageH;
    if (Math.hypot(bx - ax, by - ay) > 1e-3) {
      const ang = Math.atan2(by - ay, bx - ax);
      const headLen = Math.max(11 * strokeScale, lw * 3.1);
      const p1 = `${bx.toFixed(2)},${by.toFixed(2)}`;
      const p2 = `${(bx - headLen * Math.cos(ang - 0.42)).toFixed(2)},${(by - headLen * Math.sin(ang - 0.42)).toFixed(2)}`;
      const p3 = `${(bx - headLen * Math.cos(ang + 0.42)).toFixed(2)},${(by - headLen * Math.sin(ang + 0.42)).toFixed(2)}`;
      g.appendChild(svgEl("polygon", {
        points: `${p1} ${p2} ${p3}`,
        fill: col,
        stroke: "#0b0d13",
        "stroke-width": (1.5 * strokeScale).toFixed(2),
        "stroke-linejoin": "round"
      }));
    }
  }

  parent.appendChild(g);
}

export function renderRoutesSvg(rootSvg, {
  stageW,
  stageH,
  zoom,
  routes = [],
  activeFreehand = null,
  activePolyline = null,
  hoverNorm = null,
  hoverEraseRouteId = null,
  isEraseMode = false
}) {
  if (!rootSvg) return;
  rootSvg.setAttribute("viewBox", `0 0 ${stageW} ${stageH}`);
  rootSvg.setAttribute("preserveAspectRatio", "none");
  rootSvg.replaceChildren();

  for (const r of routes) {
    appendRouteGroup(rootSvg, r, stageW, stageH, zoom, {
      isHoveredErase: Boolean(isEraseMode && hoverEraseRouteId === r.id)
    });
  }

  if (activeFreehand) {
    appendRouteGroup(rootSvg, activeFreehand, stageW, stageH, zoom, { isPreview: true });
  }

  if (activePolyline) {
    const previewPts = [...activePolyline.points];
    if (hoverNorm) previewPts.push([hoverNorm.x, hoverNorm.y]);
    if (previewPts.length >= 2) {
      appendRouteGroup(rootSvg, { ...activePolyline, points: previewPts }, stageW, stageH, zoom, { isPreview: true });
    } else if (previewPts.length === 1) {
      const inv = 1 / Math.max(0.5, zoom || 1);
      rootSvg.appendChild(svgEl("circle", {
        cx: (previewPts[0][0] * stageW).toFixed(2),
        cy: (previewPts[0][1] * stageH).toFixed(2),
        r: (5 * inv).toFixed(2),
        fill: activePolyline.color || "#ffd43b",
        stroke: "#0b0d13",
        "stroke-width": (1.6 * inv).toFixed(2)
      }));
    }
  }
}

// =============================================================================
// 3. ВЕКТОРНЫЙ СЛОЙ ТАКТИЧЕСКОЙ ЛИНЕЙКИ (ЧЁТКИЙ ТЕКСТ И ЛИНИИ НА ЛЮБОМ ЗУМЕ)
// =============================================================================

export function renderRulerSvg(rootSvg, {
  stageW,
  stageH,
  zoom,
  summary = null,
  singlePoint = null,
  formatDistance,
  formatTravelTime
}) {
  if (!rootSvg) return;
  rootSvg.setAttribute("viewBox", `0 0 ${stageW} ${stageH}`);
  rootSvg.setAttribute("preserveAspectRatio", "none");
  rootSvg.replaceChildren();

  const z = Math.max(0.5, zoom || 1);
  const inv = 1 / z;

  if (!summary) {
    if (singlePoint) {
      rootSvg.appendChild(svgEl("circle", {
        cx: (singlePoint[0] * stageW).toFixed(2),
        cy: (singlePoint[1] * stageH).toFixed(2),
        r: (5.5 * inv).toFixed(2),
        fill: "#f0cb7d",
        stroke: "#0b0d13",
        "stroke-width": (2 * inv).toFixed(2)
      }));
    }
    return;
  }

  const ptsAttr = ptsToSvgAttr(summary.pts, stageW, stageH);

  // Тень линии
  rootSvg.appendChild(svgEl("polyline", {
    points: ptsAttr,
    fill: "none",
    stroke: "rgba(8, 10, 16, 0.84)",
    "stroke-width": (5.2 * inv).toFixed(2),
    "stroke-linecap": "round",
    "stroke-linejoin": "round"
  }));

  // Основная латунно-золотая пунктирная линия
  rootSvg.appendChild(svgEl("polyline", {
    points: ptsAttr,
    fill: "none",
    stroke: summary.locked ? "#f0cb7d" : "#ffd866",
    "stroke-width": (2.6 * inv).toFixed(2),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-dasharray": `${(10 * inv).toFixed(1)} ${(6 * inv).toFixed(1)}`
  }));

  // Подписи отрезков
  const segFontPx = 11.5 * inv;
  for (const seg of summary.segments) {
    const ax = seg.a[0] * stageW, ay = seg.a[1] * stageH;
    const bx = seg.b[0] * stageW, by = seg.b[1] * stageH;
    const segScreenPx = Math.hypot(bx - ax, by - ay) * z;
    if (segScreenPx < 58) continue;

    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const label = formatDistance(seg.miles, true);
    const boxW = Math.max(44 * inv, label.length * segFontPx * 0.62 + 14 * inv);
    const boxH = 20 * inv;

    rootSvg.appendChild(svgEl("rect", {
      x: (mx - boxW / 2).toFixed(2),
      y: (my - boxH / 2).toFixed(2),
      width: boxW.toFixed(2),
      height: boxH.toFixed(2),
      rx: (5 * inv).toFixed(2),
      fill: "rgba(11, 14, 22, 0.92)",
      stroke: "rgba(240, 203, 125, 0.72)",
      "stroke-width": (1.2 * inv).toFixed(2)
    }));
    rootSvg.appendChild(svgEl("text", {
      x: mx.toFixed(2),
      y: (my + 0.5 * inv).toFixed(2),
      "text-anchor": "middle",
      "dominant-baseline": "middle",
      "font-size": segFontPx.toFixed(2),
      "font-weight": "700",
      "font-family": "sans-serif",
      fill: "#f6e7c5"
    }, label));
  }

  // Узловые точки
  summary.pts.forEach(([px, py], i) => {
    const isLast = i === summary.pts.length - 1;
    rootSvg.appendChild(svgEl("circle", {
      cx: (px * stageW).toFixed(2),
      cy: (py * stageH).toFixed(2),
      r: ((isLast ? 6 : 4.6) * inv).toFixed(2),
      fill: isLast ? "#c084fc" : "#f0cb7d",
      stroke: "#0b0d13",
      "stroke-width": (2 * inv).toFixed(2)
    }));
  });

  // Итоговая плашка рядом с конечной точкой
  const lastPt = summary.pts[summary.pts.length - 1];
  const totalLabel = `${formatDistance(summary.totalMiles, true)} • ${formatTravelTime(summary.totalMinutes)}`;
  const bigFont = 12.5 * inv;
  const boxW = Math.max(88 * inv, totalLabel.length * bigFont * 0.60 + 18 * inv);
  const boxH = 24 * inv;
  const lx = Math.max(boxW / 2 + 8 * inv, Math.min(stageW - boxW / 2 - 8 * inv, lastPt[0] * stageW));
  const ly = Math.max(boxH + 10 * inv, lastPt[1] * stageH - 18 * inv);

  rootSvg.appendChild(svgEl("rect", {
    x: (lx - boxW / 2).toFixed(2),
    y: (ly - boxH / 2).toFixed(2),
    width: boxW.toFixed(2),
    height: boxH.toFixed(2),
    rx: (6 * inv).toFixed(2),
    fill: "rgba(16, 14, 28, 0.94)",
    stroke: "#c084fc",
    "stroke-width": (1.6 * inv).toFixed(2)
  }));
  rootSvg.appendChild(svgEl("text", {
    x: lx.toFixed(2),
    y: (ly + 0.5 * inv).toFixed(2),
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "font-size": bigFont.toFixed(2),
    "font-weight": "800",
    "font-family": "sans-serif",
    fill: "#ffffff"
  }, totalLabel));
}
