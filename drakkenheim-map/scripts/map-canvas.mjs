/**
 * Drakkenheim Tactical Map v2.0 — Интерактивный движок холста:
 * - Нативный HD-зум + плавный flyTo() с GPU-панорамированием
 * - Чистые векторные SVG-слои (Регионы, Маршруты, Линейка) — идеальная чёткость на зуме до 800%
 * - Геометрическое построение регионов по точкам и правка вершин/средних точек
 * - Тактический пинг по Shift + ЛКМ (синхронизируется по сокету всем клиентам)
 * - 2-слойная Дымка (до 2048px), интерактивные пины с адаптивным масштабом и маркер отряда
 */

import {
  MAP_TAB_MAP,
  PIN_ICON_MAP,
  PIN_COLOR_MAP,
  DEFAULT_MAP_SCALES,
  TRAVEL_PACES
} from "./constants.mjs";

import {
  clamp01,
  distToSegment
} from "./geometry.mjs";

import {
  escapeHtml,
  getMapState,
  getImageForTab,
  canPlacePins,
  canDrawRoutes,
  canEditRegions,
  dispatchMapAction,
  emitMapPing,
  onMapPing
} from "./state-manager.mjs";

import {
  renderRegionsSvg,
  renderRoutesSvg,
  renderRulerSvg
} from "./svg-layers.mjs";

const MIN_ZOOM = 0.5;
const BASE_STAGE_W = 1200;
const HUD_OVERLAY_SELECTOR = ".dm-pin-card, .dm-region-card, .dm-search-panel, .dm-zoom-bar, .dm-placeholder, .dm-ruler-hud, .dm-legend";

export class MapViewportController {
  constructor(app, rootEl) {
    this.app = app;
    this.rootEl = rootEl;

    // Элементы DOM
    this.viewportEl    = rootEl.querySelector("[data-role='viewport']");
    this.stageEl       = rootEl.querySelector("[data-role='stage']");
    this.imgEl         = rootEl.querySelector("[data-role='map-img']");
    this.nightTintEl   = rootEl.querySelector("[data-role='night-tint']");
    this.hazeCanvas    = rootEl.querySelector("[data-role='haze-canvas']");
    this.regionsSvg    = rootEl.querySelector("[data-role='regions-svg']");
    this.routeSvg      = rootEl.querySelector("[data-role='route-svg']");
    this.rulerSvg      = rootEl.querySelector("[data-role='ruler-svg']");
    this.pinsLayerEl   = rootEl.querySelector("[data-role='pins-layer']");
    this.partyLayerEl  = rootEl.querySelector("[data-role='party-layer']");
    this.pingLayerEl   = rootEl.querySelector("[data-role='ping-layer']");
    this.placeholderEl = rootEl.querySelector("[data-role='placeholder']");
    this.brushCursorEl = rootEl.querySelector("[data-role='brush-cursor']");
    this.rulerHudEl    = rootEl.querySelector("[data-role='ruler-hud']");
    this.zoomLabelEl   = rootEl.querySelector("[data-role='zoom-label']");
    this.coordsLabelEl = rootEl.querySelector("[data-role='coords-label']");

    // Внеэкранные буферы для 2-проходной Дымки
    this._hazeNormCanvas = document.createElement("canvas");
    this._hazeDeepCanvas = document.createElement("canvas");
    this._hazePattern = null;

    // Размеры базы (100% = 1200px по ширине) + реальные размеры исходника
    this.stageW = BASE_STAGE_W;
    this.stageH = 840;
    this.naturalW = BASE_STAGE_W;
    this.naturalH = 840;
    this.maxZoom = 4.0;
    this.hasLoadedImage = false;
    this._loadedSrc = "";
    this._usingFallbackDay = false;
    this._lastAppliedZoom = -1;

    // Камера (pan/zoom + flyTo анимация)
    this.zoom = 1.0;
    this.tx = 0;
    this.ty = 0;
    this._flyRaf = null;

    // Состояния интеракций
    this._panning = false;
    this._panStart = { x: 0, y: 0, tx: 0, ty: 0 };
    this._panClickedRegionId = null;

    // Активное рисование маршрута
    this._drawingRoute = false;
    this._activeFreehand = null;
    this._activePolyline = null;
    this._hoverNorm = null;
    this._hoverEraseRouteId = null;

    // Геометрическое построение и правка регионов
    this._draftRegionPoints = [];
    this._hoverRegionId = null;
    this._dragVertex = null; // { regionId, vertexIdx, points, startX, startY, moved }

    // Тактическая линейка
    this._rulerPoints = [];
    this._rulerLocked = false;

    // Активное рисование Дымки
    this._paintingHaze = false;
    this._activeHazeStroke = null;

    // Перетаскивание пина или маркера отряда
    this._dragPin = null;
    this._dragParty = null;

    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundResize = () => {
      if (this.hasLoadedImage) this._applyTransform(true);
    };
    this._unsubPing = onMapPing((ping) => this.spawnPing(ping));

    this._initImageEvents();
    this._initViewportEvents();
    this._initDragDropFromLibrary();
    window.addEventListener("keydown", this._boundKeyDown);
    window.addEventListener("resize", this._boundResize);
  }

  destroy() {
    this._cancelFly();
    window.removeEventListener("keydown", this._boundKeyDown);
    window.removeEventListener("resize", this._boundResize);
    try { this._unsubPing?.(); } catch {}
  }

  // ---------------------------------------------------------------------------
  // ЗАГРУЗКА ИЗОБРАЖЕНИЯ КАРТЫ + ФОЛЛБЭК НОЧНОГО ФИЛЬТРА + ЗАГЛУШКА
  // ---------------------------------------------------------------------------
  loadCurrentImage(forceReload = false) {
    const state = getMapState();
    const tabId = this.app.activeTab;
    const tabMeta = MAP_TAB_MAP[tabId];
    const timeMode = tabMeta?.supportsNight ? state.activeTime : "day";
    const info = getImageForTab(tabId, timeMode);

    const targetUrl = info.primary || "";
    const cacheKey = `${tabId}|${timeMode}|${targetUrl}|${info.fallbackDay}`;

    if (!forceReload && this._loadedSrc === cacheKey) {
      this._updateNightFilter(tabId, timeMode);
      return;
    }
    this._loadedSrc = cacheKey;
    this._usingFallbackDay = Boolean(tabId === "drakkenheim" && timeMode === "night" && !info.hasExplicitNight);

    if (!targetUrl) {
      this._showPlaceholder();
      return;
    }

    this._pendingFallback = (tabId === "drakkenheim" && timeMode === "night" && info.hasExplicitNight && info.fallbackDay && info.fallbackDay !== targetUrl)
      ? info.fallbackDay
      : null;

    this.imgEl.src = targetUrl;
  }

  _initImageEvents() {
    this.imgEl.addEventListener("load", () => {
      const nw = this.imgEl.naturalWidth || BASE_STAGE_W;
      const nh = this.imgEl.naturalHeight || 840;
      this.naturalW = nw;
      this.naturalH = nh;
      this.hasLoadedImage = true;
      this.placeholderEl.classList.add("hidden");
      this.stageEl.classList.remove("hidden");

      const baseH = Math.max(300, Math.round((nh / nw) * BASE_STAGE_W));
      const changedRatio = Math.abs(this.stageH - baseH) > 2;
      this.stageW = BASE_STAGE_W;
      this.stageH = baseH;

      this.maxZoom = Math.max(4.5, Math.min(8.0, (nw / BASE_STAGE_W) * 2.2));

      this._resizeHazeCanvases();
      const state = getMapState();
      const tabMeta = MAP_TAB_MAP[this.app.activeTab];
      this._updateNightFilter(this.app.activeTab, tabMeta?.supportsNight ? state.activeTime : "day");

      if (changedRatio || !this._initialFitDone) {
        this._initialFitDone = true;
        this.resetView();
      } else {
        this._applyTransform(true);
      }
      this.renderAllLayers();
    });

    this.imgEl.addEventListener("error", () => {
      if (this._pendingFallback) {
        const fb = this._pendingFallback;
        this._pendingFallback = null;
        this._usingFallbackDay = true;
        this.imgEl.src = fb;
        return;
      }
      this._showPlaceholder();
    });
  }

  _showPlaceholder() {
    this.hasLoadedImage = false;
    this.stageEl.classList.add("hidden");
    this.placeholderEl.classList.remove("hidden");
  }

  _updateNightFilter(tabId, timeMode) {
    const applyAutoNight = Boolean(tabId === "drakkenheim" && timeMode === "night" && this._usingFallbackDay);
    this.imgEl.classList.toggle("is-night-filter", applyAutoNight);
    this.nightTintEl?.classList.toggle("is-active", tabId === "drakkenheim" && timeMode === "night");
  }

  _resizeHazeCanvases() {
    const aspect = this.stageH / this.stageW;
    // Мягкий туман: повышенный буфер до 2048px для плавных краёв на HD-картах
    const hazeW = Math.min(2048, Math.max(BASE_STAGE_W, this.naturalW));
    const hazeH = Math.max(300, Math.round(hazeW * aspect));
    for (const c of [this.hazeCanvas, this._hazeNormCanvas, this._hazeDeepCanvas]) {
      if (c && (c.width !== hazeW || c.height !== hazeH)) {
        c.width = hazeW;
        c.height = hazeH;
      }
    }
    this._hazePattern = null;
  }

  // ---------------------------------------------------------------------------
  // КАМЕРА: НАТИВНЫЙ HD-ЗУМ + ПЛАВНЫЙ FLY-TO + GPU-ПАНОРАМИРОВАНИЕ
  // ---------------------------------------------------------------------------
  _cancelFly() {
    if (this._flyRaf) {
      cancelAnimationFrame(this._flyRaf);
      this._flyRaf = null;
    }
  }

  resetView() {
    this._cancelFly();
    if (!this.viewportEl) return;
    const rect = this.viewportEl.getBoundingClientRect();
    const vw = rect.width || 960;
    const vh = rect.height || 620;
    const fitScale = Math.min((vw - 24) / this.stageW, (vh - 24) / this.stageH);
    this.zoom = Math.max(MIN_ZOOM, Math.min(2.0, fitScale));
    this.tx = (vw - this.stageW * this.zoom) / 2;
    this.ty = (vh - this.stageH * this.zoom) / 2;
    this._applyTransform(true);
  }

  zoomBy(factor, clientX = null, clientY = null) {
    this._cancelFly();
    const rect = this.viewportEl.getBoundingClientRect();
    const cx = clientX !== null ? (clientX - rect.left) : rect.width / 2;
    const cy = clientY !== null ? (clientY - rect.top) : rect.height / 2;

    const prevZoom = this.zoom;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(this.maxZoom, prevZoom * factor));
    if (Math.abs(nextZoom - prevZoom) < 0.0005) return;

    const ratio = nextZoom / prevZoom;
    this.tx = cx - (cx - this.tx) * ratio;
    this.ty = cy - (cy - this.ty) * ratio;
    this.zoom = nextZoom;
    this._applyTransform(true);
  }

  flyTo(normX, normY, targetZoom = null) {
    if (!this.hasLoadedImage || !this.viewportEl) return;
    this._cancelFly();

    const rect = this.viewportEl.getBoundingClientRect();
    const vw = rect.width || 960;
    const vh = rect.height || 620;

    const startZoom = this.zoom;
    const endZoom = targetZoom !== null
      ? Math.max(MIN_ZOOM, Math.min(this.maxZoom, targetZoom))
      : Math.max(this.zoom, Math.min(this.maxZoom, 1.55));

    const startTx = this.tx;
    const startTy = this.ty;
    const endTx = vw / 2 - clamp01(normX) * this.stageW * endZoom;
    const endTy = vh / 2 - clamp01(normY) * this.stageH * endZoom;

    const duration = 380;
    const t0 = performance.now();

    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      const nextZoom = startZoom + (endZoom - startZoom) * ease;
      const zoomChanged = Math.abs(nextZoom - this.zoom) > 0.0005;
      this.zoom = nextZoom;
      this.tx = startTx + (endTx - startTx) * ease;
      this.ty = startTy + (endTy - startTy) * ease;
      this._applyTransform(zoomChanged);
      if (p < 1) {
        this._flyRaf = requestAnimationFrame(step);
      } else {
        this._flyRaf = null;
        this._applyTransform(true);
      }
    };

    this._flyRaf = requestAnimationFrame(step);
  }

  _applyTransform(zoomChanged = false) {
    if (zoomChanged || this._lastAppliedZoom !== this.zoom) {
      this._lastAppliedZoom = this.zoom;
      this.stageEl.style.width = `${Math.round(this.stageW * this.zoom)}px`;
      this.stageEl.style.height = `${Math.round(this.stageH * this.zoom)}px`;

      // Адаптивный масштаб пинов: не слипаются на отдалении и не гигантские при 600%
      const pinScale = Math.max(0.76, Math.min(1.12, 1 / Math.pow(this.zoom, 0.18)));
      this.stageEl.style.setProperty("--dm-pin-scale", pinScale.toFixed(3));

      if (this.zoomLabelEl) {
        this.zoomLabelEl.textContent = `${Math.round(this.zoom * 100)}%`;
      }
      this._updateBrushCursorSize();

      // Перерисовываем векторные SVG-слои под новый зум для бритвенной чёткости
      if (this.hasLoadedImage) {
        this.renderRegions();
        this.renderRoutes();
        if (this._rulerPoints.length) this.renderRuler();
      }
    }
    this.stageEl.style.transform = `translate3d(${Math.round(this.tx)}px, ${Math.round(this.ty)}px, 0)`;
  }

  clientToNorm(clientX, clientY) {
    const rect = this.viewportEl.getBoundingClientRect();
    const displayW = this.stageW * this.zoom;
    const displayH = this.stageH * this.zoom;
    const sx = clientX - rect.left - this.tx;
    const sy = clientY - rect.top - this.ty;
    return {
      x: clamp01(sx / displayW),
      y: clamp01(sy / displayH),
      inside: sx >= 0 && sx <= displayW && sy >= 0 && sy <= displayH
    };
  }

  // ---------------------------------------------------------------------------
  // ТАКТИЧЕСКИЙ ПИНГ НА КАРТЕ (SHIFT + ЛКМ)
  // ---------------------------------------------------------------------------
  spawnPing(ping) {
    if (!ping || !this.pingLayerEl || !this.hasLoadedImage) return;
    if (ping.tabId !== this.app.activeTab) return;

    const el = document.createElement("div");
    el.className = "dm-ping";
    el.style.left = `${clamp01(ping.x) * 100}%`;
    el.style.top = `${clamp01(ping.y) * 100}%`;
    el.style.setProperty("--ping-color", ping.color || "#f0cb7d");
    el.innerHTML = `
      <span class="dm-ping-ring ring-1"></span>
      <span class="dm-ping-ring ring-2"></span>
      <span class="dm-ping-core"></span>
      <span class="dm-ping-label">${escapeHtml(ping.userName || "Пинг")}</span>
    `;
    this.pingLayerEl.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  // ---------------------------------------------------------------------------
  // ОБРАБОТКА ВВОДА (ЗУМ, PAN, ПИНГ, РЕГИОНЫ, ЛИНЕЙКА, ПИНЫ, МАРШРУТЫ, ДЫМКА)
  // ---------------------------------------------------------------------------
  _initViewportEvents() {
    const vp = this.viewportEl;

    vp.addEventListener("contextmenu", (e) => {
      e.preventDefault();
    });

    vp.addEventListener("wheel", (e) => {
      if (!this.hasLoadedImage) return;
      if (e.target.closest?.(HUD_OVERLAY_SELECTOR)) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
      this.zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    vp.addEventListener("pointerdown", async (e) => {
      if (!this.hasLoadedImage) return;
      // Не перехватываем клики внутри плавающих карточек пина/региона, поиска и панели зума
      if (e.target.closest?.(HUD_OVERLAY_SELECTOR)) return;

      this._cancelFly();
      const tool = this.app.activeTool;
      const norm = this.clientToNorm(e.clientX, e.clientY);

      // 1) Редактирование углов выбранного региона (вершины и средние точки "+")
      const vertexHandle = e.target.closest?.("[data-vertex-idx]");
      if (vertexHandle && this.app.editingRegionId) {
        const regionId = vertexHandle.dataset.regionId;
        const vertexIdx = Number(vertexHandle.dataset.vertexIdx);
        const state = getMapState();
        const region = (state.regions?.[this.app.activeTab] || []).find((r) => r.id === regionId);
        if (!region) return;

        if (e.button === 2) {
          e.stopPropagation();
          if (region.points.length <= 3) {
            ui.notifications.warn("У региона должно оставаться минимум 3 угла.");
            return;
          }
          const nextPts = region.points.filter((_, idx) => idx !== vertexIdx);
          await dispatchMapAction("updateRegionGeometry", {
            tabId: this.app.activeTab,
            regionId,
            points: nextPts
          }, { silent: true });
          return;
        }

        if (e.button === 0) {
          e.stopPropagation();
          this._dragVertex = {
            regionId,
            vertexIdx,
            points: region.points.map((pt) => [...pt]),
            startX: e.clientX,
            startY: e.clientY,
            moved: false
          };
          vp.setPointerCapture(e.pointerId);
          return;
        }
      }

      const midHandle = e.target.closest?.("[data-insert-after]");
      if (midHandle && e.button === 0 && this.app.editingRegionId) {
        e.stopPropagation();
        const regionId = midHandle.dataset.regionId;
        const afterIdx = Number(midHandle.dataset.insertAfter);
        const state = getMapState();
        const region = (state.regions?.[this.app.activeTab] || []).find((r) => r.id === regionId);
        if (!region) return;
        const a = region.points[afterIdx];
        const b = region.points[(afterIdx + 1) % region.points.length];
        const midPt = [clamp01((a[0] + b[0]) * 0.5), clamp01((a[1] + b[1]) * 0.5)];
        const nextPts = [...region.points];
        nextPts.splice(afterIdx + 1, 0, midPt);
        await dispatchMapAction("updateRegionGeometry", {
          tabId: this.app.activeTab,
          regionId,
          points: nextPts
        }, { silent: true });
        return;
      }

      // 2) Тактический пинг по Shift + ЛКМ (на любой вкладке)
      if (e.button === 0 && e.shiftKey && norm.inside) {
        e.preventDefault();
        emitMapPing({ tabId: this.app.activeTab, x: norm.x, y: norm.y });
        return;
      }

      // 3) Панорамирование (СКМ, ПКМ, или ЛКМ в режиме Просмотр / Правка регионов)
      const clickedRegEl = e.target.closest?.("[data-region-id]");
      const isViewOrRegionEdit = tool === "view" || (tool === "region" && this.app.regionSubTool === "edit");
      if (e.button === 1 || e.button === 2 || (e.button === 0 && isViewOrRegionEdit)) {
        this._panning = true;
        this._panMoved = false;
        this._panButton = e.button;
        this._panClickedRegionId = (e.button === 0 && clickedRegEl)
          ? (clickedRegEl.getAttribute?.("data-region-id") || clickedRegEl.dataset?.regionId || null)
          : null;
        this._panStart = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
        vp.classList.add("is-panning");
        vp.setPointerCapture(e.pointerId);
        return;
      }

      if (e.button !== 0 || !norm.inside) return;

      // 4) Геометрическое построение региона по точкам
      if (tool === "region" && this.app.regionSubTool === "draw") {
        if (!MAP_TAB_MAP[this.app.activeTab]?.supportsRegions) return;
        if (!canEditRegions()) {
          ui.notifications.warn("Мастер отключил создание регионов для игроков.");
          return;
        }
        // Если уже ≥3 углов и клик рядом с первой точкой — замыкаем полигон
        if (this._draftRegionPoints.length >= 3) {
          const [fx, fy] = this._draftRegionPoints[0];
          const snapDist = 14 / Math.max(100, this.stageW * this.zoom);
          if (Math.hypot(norm.x - fx, norm.y - fy) <= snapDist) {
            this.finishRegionDraft();
            return;
          }
        }
        this._draftRegionPoints.push([norm.x, norm.y]);
        this.app.updateRegionDraftControls(true, this._draftRegionPoints.length);
        this.renderRegions();
        return;
      }

      // 5) Тактическая линейка
      if (tool === "ruler") {
        if (this._rulerLocked) {
          this._rulerPoints = [[norm.x, norm.y]];
          this._rulerLocked = false;
        } else {
          this._rulerPoints.push([norm.x, norm.y]);
        }
        this.renderRuler();
        return;
      }

      // 6) Постановка пина
      if (tool === "pin") {
        if (!canPlacePins()) {
          ui.notifications.warn("Мастер отключил создание пинов для игроков.");
          return;
        }
        if (this.app.pendingLibraryLocation) {
          const loc = this.app.pendingLibraryLocation;
          this.app.pendingLibraryLocation = null;
          this.app.updateToolbarUI();
          dispatchMapAction("upsertPin", {
            tabId: this.app.activeTab,
            pin: {
              canonicalId: loc.id,
              x: norm.x,
              y: norm.y,
              title: loc.name,
              icon: loc.icon,
              color: loc.color,
              publicNotes: loc.publicNotes,
              gmNotes: loc.gmNotes,
              hidden: true
            }
          });
        } else {
          this.app.openPinEditor({ x: norm.x, y: norm.y });
        }
        return;
      }

      // 7) Рисование маршрутов
      if (tool === "route") {
        if (!canDrawRoutes()) {
          ui.notifications.warn("Мастер отключил рисование маршрутов.");
          return;
        }
        const sub = this.app.routeSubTool;
        if (sub === "freehand") {
          this._drawingRoute = true;
          this._activeFreehand = {
            kind: "freehand",
            color: this.app.routeColor,
            width: this.app.routeWidth,
            points: [[norm.x, norm.y]]
          };
          vp.setPointerCapture(e.pointerId);
          this.renderRoutes();
        } else if (sub === "polyline") {
          if (!this._activePolyline) {
            this._activePolyline = {
              kind: "polyline",
              color: this.app.routeColor,
              width: this.app.routeWidth,
              points: [[norm.x, norm.y]]
            };
          } else {
            this._activePolyline.points.push([norm.x, norm.y]);
          }
          this.app.updatePolylineControls(Boolean(this._activePolyline));
          this.renderRoutes();
        } else if (sub === "erase") {
          const hitId = this._findRouteNear(norm.x, norm.y);
          if (hitId) {
            dispatchMapAction("deleteRoute", { tabId: this.app.activeTab, routeId: hitId }, { silent: true });
          }
        }
        return;
      }

      // 8) Слой Дымки (ГМ)
      if (tool === "haze" && game.user.isGM && this.app.activeTab === "drakkenheim") {
        this._paintingHaze = true;
        this._activeHazeStroke = {
          mode: this.app.hazeBrush,
          radius: this.app.hazeRadius,
          points: [[norm.x, norm.y]]
        };
        vp.setPointerCapture(e.pointerId);
        this.renderHaze();
      }
    });

    vp.addEventListener("pointermove", (e) => {
      if (!this.hasLoadedImage) return;
      const norm = this.clientToNorm(e.clientX, e.clientY);
      this._hoverNorm = norm.inside ? norm : null;

      if (this.coordsLabelEl && norm.inside) {
        this.coordsLabelEl.textContent = `X: ${Math.round(norm.x * 100)}% • Y: ${Math.round(norm.y * 100)}%`;
      }

      if (this.app.activeTool === "haze" && game.user.isGM && this.app.activeTab === "drakkenheim" && norm.inside) {
        const rect = vp.getBoundingClientRect();
        this.brushCursorEl.classList.remove("hidden");
        this.brushCursorEl.style.left = `${e.clientX - rect.left}px`;
        this.brushCursorEl.style.top = `${e.clientY - rect.top}px`;
        this._updateBrushCursorSize();
      } else {
        this.brushCursorEl.classList.add("hidden");
      }

      // Перетаскивание угла полигона региона
      if (this._dragVertex) {
        if (Math.hypot(e.clientX - this._dragVertex.startX, e.clientY - this._dragVertex.startY) > 2) {
          this._dragVertex.moved = true;
        }
        this._dragVertex.points[this._dragVertex.vertexIdx] = [norm.x, norm.y];
        this.renderRegions();
        return;
      }

      if (this._panning) {
        const dx = e.clientX - this._panStart.x;
        const dy = e.clientY - this._panStart.y;
        if (Math.hypot(dx, dy) > 6) this._panMoved = true;
        this.tx = this._panStart.tx + dx;
        this.ty = this._panStart.ty + dy;
        this._applyTransform(false);
        return;
      }

      if (this._dragPin) {
        const dx = e.clientX - this._dragPin.startX;
        const dy = e.clientY - this._dragPin.startY;
        if (Math.hypot(dx, dy) > 5) this._dragPin.moved = true;
        if (this._dragPin.moved) {
          this._dragPin.curNorm = norm;
          this._dragPin.el.style.left = `${norm.x * 100}%`;
          this._dragPin.el.style.top = `${norm.y * 100}%`;
        }
        return;
      }

      if (this._dragParty) {
        const dx = e.clientX - this._dragParty.startX;
        const dy = e.clientY - this._dragParty.startY;
        if (Math.hypot(dx, dy) > 4) this._dragParty.moved = true;
        if (this._dragParty.moved) {
          this._dragParty.curNorm = norm;
          this._dragParty.el.style.left = `${norm.x * 100}%`;
          this._dragParty.el.style.top = `${norm.y * 100}%`;
        }
        return;
      }

      // Предпросмотр построения полигона региона
      if (this._draftRegionPoints.length > 0) {
        this.renderRegions();
        return;
      }

      // Если курсор над плавающей карточкой/поиском (не в процессе перетаскивания), не подсвечиваем карту под ними
      if (
        !this._drawingRoute && !this._paintingHaze && !this._draftRegionPoints.length &&
        e.target.closest?.(HUD_OVERLAY_SELECTOR)
      ) {
        this.brushCursorEl.classList.add("hidden");
        if (this._hoverRegionId) {
          this._hoverRegionId = null;
          this.renderRegions();
        }
        return;
      }

      // Подсветка региона при наведении
      if ((this.app.activeTool === "view" || this.app.activeTool === "region") && MAP_TAB_MAP[this.app.activeTab]?.supportsRegions) {
        const hoverPoly = e.target.closest?.("[data-region-id]");
        const nextHoverId = hoverPoly
          ? (hoverPoly.getAttribute?.("data-region-id") || hoverPoly.dataset?.regionId || null)
          : null;
        if (nextHoverId !== this._hoverRegionId) {
          this._hoverRegionId = nextHoverId;
          this.renderRegions();
        }
      } else if (this._hoverRegionId) {
        this._hoverRegionId = null;
        this.renderRegions();
      }

      if (this.app.activeTool === "ruler" && this._rulerPoints.length > 0 && !this._rulerLocked) {
        this.renderRuler();
        return;
      }

      if (this._drawingRoute && this._activeFreehand) {
        const pts = this._activeFreehand.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(norm.x - last[0], norm.y - last[1]) >= 0.003) {
          pts.push([norm.x, norm.y]);
          this.renderRoutes();
        }
        return;
      }

      if (this._activePolyline) {
        this.renderRoutes();
        return;
      }

      if (this.app.activeTool === "route" && this.app.routeSubTool === "erase") {
        const near = norm.inside ? this._findRouteNear(norm.x, norm.y) : null;
        if (near !== this._hoverEraseRouteId) {
          this._hoverEraseRouteId = near;
          this.renderRoutes();
        }
        return;
      }

      if (this._paintingHaze && this._activeHazeStroke) {
        const pts = this._activeHazeStroke.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(norm.x - last[0], norm.y - last[1]) >= 0.004) {
          pts.push([norm.x, norm.y]);
          this.renderHaze();
        }
      }
    });

    vp.addEventListener("pointerleave", () => {
      this.brushCursorEl.classList.add("hidden");
      this._hoverNorm = null;
      if (this._hoverRegionId) {
        this._hoverRegionId = null;
        this.renderRegions();
      }
      if (this._rulerPoints.length && !this._rulerLocked) this.renderRuler();
    });

    vp.addEventListener("pointerup", async (e) => {
      if (this._dragVertex) {
        const dv = this._dragVertex;
        this._dragVertex = null;
        try { vp.releasePointerCapture(e.pointerId); } catch {}
        if (dv.moved) {
          await dispatchMapAction("updateRegionGeometry", {
            tabId: this.app.activeTab,
            regionId: dv.regionId,
            points: dv.points
          }, { silent: true });
        }
        this.renderRegions();
        return;
      }

      if (this._panning) {
        const wasRightClick = this._panButton === 2 && !this._panMoved;
        const wasCleanLeftClick = this._panButton === 0 && !this._panMoved;
        const clickedRegId = this._panClickedRegionId;
        this._panning = false;
        this._panClickedRegionId = null;
        vp.classList.remove("is-panning");
        try { vp.releasePointerCapture(e.pointerId); } catch {}

        if (wasRightClick) {
          if (this._draftRegionPoints.length >= 3) {
            this.finishRegionDraft();
          } else if (this._draftRegionPoints.length > 0) {
            this.cancelRegionDraft();
          } else if (this._activePolyline) {
            await this.finishPolyline();
          } else if (this.app.activeTool === "ruler" && this._rulerPoints.length) {
            if (!this._rulerLocked && this._rulerPoints.length >= 2) {
              this._rulerLocked = true;
              this.renderRuler();
            } else {
              this.clearRuler();
            }
          }
        } else if (wasCleanLeftClick && clickedRegId) {
          if (this.app.activeTool === "region" && this.app.regionSubTool === "edit") {
            this.app.startEditingRegion(clickedRegId);
          } else if (this.app.activeTool === "view") {
            this.app.openRegionViewer(clickedRegId);
          }
        }
        return;
      }

      if (this._dragPin) {
        const dp = this._dragPin;
        this._dragPin = null;
        dp.el.classList.remove("is-dragging");
        try { dp.el.releasePointerCapture(e.pointerId); } catch {}
        if (dp.moved && dp.curNorm) {
          await dispatchMapAction("movePin", {
            tabId: this.app.activeTab,
            pinId: dp.pinId,
            x: dp.curNorm.x,
            y: dp.curNorm.y
          }, { silent: true });
        } else {
          this.app.openPinViewer(dp.pinId);
        }
        return;
      }

      if (this._dragParty) {
        const dpa = this._dragParty;
        this._dragParty = null;
        dpa.el.classList.remove("is-dragging");
        try { dpa.el.releasePointerCapture(e.pointerId); } catch {}
        if (dpa.moved && dpa.curNorm) {
          await dispatchMapAction("updateParty", {
            tabId: this.app.activeTab,
            placed: true,
            x: dpa.curNorm.x,
            y: dpa.curNorm.y
          }, { silent: true });
        }
        return;
      }

      if (this._drawingRoute && this._activeFreehand) {
        const route = this._activeFreehand;
        this._drawingRoute = false;
        this._activeFreehand = null;
        try { vp.releasePointerCapture(e.pointerId); } catch {}
        if (route.points.length >= 2) {
          await dispatchMapAction("addRoute", { tabId: this.app.activeTab, route }, { silent: true });
        }
        this.renderRoutes();
        return;
      }

      if (this._paintingHaze && this._activeHazeStroke) {
        const stroke = this._activeHazeStroke;
        this._paintingHaze = false;
        this._activeHazeStroke = null;
        try { vp.releasePointerCapture(e.pointerId); } catch {}
        const state = getMapState();
        await dispatchMapAction("addHazeStroke", {
          timeMode: state.activeTime,
          stroke
        }, { silent: true });
        this.renderHaze();
      }
    });

    vp.addEventListener("dblclick", async (e) => {
      if (e.target.closest?.(HUD_OVERLAY_SELECTOR)) return;
      if (this._draftRegionPoints.length >= 3) {
        e.preventDefault();
        // Убираем дублирующуюся точку от второго клика dblclick
        if (this._draftRegionPoints.length >= 4) {
          const a = this._draftRegionPoints[this._draftRegionPoints.length - 1];
          const b = this._draftRegionPoints[this._draftRegionPoints.length - 2];
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.006) {
            this._draftRegionPoints.pop();
          }
        }
        this.finishRegionDraft();
      } else if (this._activePolyline) {
        e.preventDefault();
        await this.finishPolyline();
      } else if (this.app.activeTool === "ruler" && this._rulerPoints.length >= 2) {
        e.preventDefault();
        if (this._rulerPoints.length >= 3) {
          const a = this._rulerPoints[this._rulerPoints.length - 1];
          const b = this._rulerPoints[this._rulerPoints.length - 2];
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.005) {
            this._rulerPoints.pop();
          }
        }
        this._rulerLocked = true;
        this.renderRuler();
      }
    });
  }

  _initDragDropFromLibrary() {
    const vp = this.viewportEl;
    vp.addEventListener("dragover", (e) => {
      if (!game.user.isGM || !this.hasLoadedImage) return;
      e.preventDefault();
    });
    vp.addEventListener("drop", async (e) => {
      if (!game.user.isGM || !this.hasLoadedImage) return;
      let data = null;
      try {
        data = JSON.parse(e.dataTransfer?.getData("text/plain") || "null");
      } catch {
        return;
      }
      if (data?.type !== "DrakkenheimCanonicalLocation") return;
      e.preventDefault();
      const norm = this.clientToNorm(e.clientX, e.clientY);
      if (!norm.inside) return;
      await dispatchMapAction("upsertPin", {
        tabId: this.app.activeTab,
        pin: {
          canonicalId: data.id,
          x: norm.x,
          y: norm.y,
          title: data.name,
          icon: data.icon,
          color: data.color,
          publicNotes: data.publicNotes,
          gmNotes: data.gmNotes,
          hidden: true
        }
      });
    });
  }

  _onKeyDown(e) {
    if (!this.app.rendered || !this.app.element) return;
    const activeEl = document.activeElement;
    const insideMap = Boolean(activeEl && this.app.element.contains(activeEl));
    const isBody = !activeEl || activeEl === document.body;
    const isInput = ["INPUT", "TEXTAREA", "SELECT"].includes(activeEl?.tagName) || Boolean(activeEl?.isContentEditable);

    // Определяем, находится ли окно карты поверх других окон Foundry
    const appEl = this.app.element;
    const myZ = Number(getComputedStyle(appEl).zIndex) || 0;
    const higherOtherWin = [...document.querySelectorAll(".application, .app.window-app")]
      .some((w) => w !== appEl && (Number(getComputedStyle(w).zIndex) || 0) > myZ);
    const mapIsActive = insideMap || (isBody && !higherOtherWin);

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      if (!mapIsActive || (isInput && !insideMap)) return;
      e.preventDefault();
      this.app.toggleSearchPanel(true);
      return;
    }

    if (!mapIsActive) return;

    if (isInput) {
      if (e.key === "Escape" && this.app.searchOpen && insideMap) {
        this.app.toggleSearchPanel(false);
      }
      return;
    }
    if (e.key === "Escape") {
      if (this._draftRegionPoints.length) {
        this.cancelRegionDraft();
      } else if (this.app.editingRegionId) {
        this.app.stopEditingRegion();
      }
      if (this._activePolyline) {
        this._activePolyline = null;
        this.app.updatePolylineControls(false);
        this.renderRoutes();
      }
      if (this._rulerPoints.length) {
        this.clearRuler();
      }
      if (this.app.pendingLibraryLocation) {
        this.app.pendingLibraryLocation = null;
        this.app.updateToolbarUI();
      }
      if (this.app.searchOpen) {
        this.app.toggleSearchPanel(false);
      }
    } else if (e.key === "Enter") {
      if (this._draftRegionPoints.length >= 3) {
        e.preventDefault();
        this.finishRegionDraft();
      } else if (this._activePolyline) {
        e.preventDefault();
        this.finishPolyline();
      } else if (this.app.activeTool === "ruler" && this._rulerPoints.length >= 2 && !this._rulerLocked) {
        e.preventDefault();
        this._rulerLocked = true;
        this.renderRuler();
      }
    }
  }

  finishRegionDraft() {
    if (this._draftRegionPoints.length < 3) {
      ui.notifications.warn("Отметьте минимум 3 угла, чтобы замкнуть регион.");
      return;
    }
    const points = this._draftRegionPoints.map((pt) => [...pt]);
    this._draftRegionPoints = [];
    this.app.updateRegionDraftControls(false, 0);
    this.renderRegions();
    this.app.openRegionEditor({ points });
  }

  cancelRegionDraft() {
    this._draftRegionPoints = [];
    this.app.updateRegionDraftControls(false, 0);
    this.renderRegions();
  }

  async finishPolyline() {
    const poly = this._activePolyline;
    this._activePolyline = null;
    this.app.updatePolylineControls(false);
    if (poly && poly.points.length >= 2) {
      await dispatchMapAction("addRoute", { tabId: this.app.activeTab, route: poly }, { silent: true });
    }
    this.renderRoutes();
  }

  cancelPolyline() {
    this._activePolyline = null;
    this.app.updatePolylineControls(false);
    this.renderRoutes();
  }

  _updateBrushCursorSize() {
    if (!this.brushCursorEl) return;
    const dia = Math.max(8, this.app.hazeRadius * 2 * this.stageW * this.zoom);
    this.brushCursorEl.style.width = `${dia}px`;
    this.brushCursorEl.style.height = `${dia}px`;
    this.brushCursorEl.dataset.mode = this.app.hazeBrush;
  }

  // ---------------------------------------------------------------------------
  // ТАКТИЧЕСКАЯ ЛИНЕЙКА: РАСЧЁТ ДИСТАНЦИИ, ВРЕМЕНИ ПУТИ И ВЕКТОРНЫЙ РЕНДЕР
  // ---------------------------------------------------------------------------
  clearRuler() {
    this._rulerPoints = [];
    this._rulerLocked = false;
    this.renderRuler();
  }

  getRulerSummary() {
    const pts = [...this._rulerPoints];
    if (!this._rulerLocked && this._hoverNorm && pts.length >= 1) {
      pts.push([this._hoverNorm.x, this._hoverNorm.y]);
    }
    if (pts.length < 2) return null;

    const state = getMapState();
    const widthMiles = state.scales?.[this.app.activeTab] ?? DEFAULT_MAP_SCALES[this.app.activeTab] ?? 2.5;
    const aspect = this.stageH / this.stageW;

    const segments = [];
    let totalMiles = 0;

    for (let i = 1; i < pts.length; i++) {
      const dx = (pts[i][0] - pts[i - 1][0]);
      const dy = (pts[i][1] - pts[i - 1][1]) * aspect;
      const segMiles = Math.hypot(dx, dy) * widthMiles;
      totalMiles += segMiles;
      segments.push({ a: pts[i - 1], b: pts[i], miles: segMiles });
    }

    const paceObj = TRAVEL_PACES.find((p) => p.id === this.app.rulerPace) ?? TRAVEL_PACES[1];
    const ruinsMult = this.app.rulerRuins ? 0.5 : 1.0;
    const effMph = paceObj.mph * ruinsMult;
    const hours = totalMiles / Math.max(0.1, effMph);
    const totalMinutes = Math.round(hours * 60);

    return {
      pts,
      segments,
      totalMiles,
      totalFeet: Math.round(totalMiles * 5280),
      totalKm: totalMiles * 1.60934,
      totalMeters: Math.round(totalMiles * 1609.34),
      totalMinutes,
      paceObj,
      ruins: this.app.rulerRuins,
      widthMiles,
      locked: this._rulerLocked
    };
  }

  formatDistance(miles, compact = false) {
    if (this.app.rulerUnit === "metric") {
      const meters = Math.round(miles * 1609.34);
      if (meters < 1000) return `${meters} м`;
      const km = (miles * 1.60934).toFixed(2);
      return compact ? `${km} км` : `${km} км (${meters.toLocaleString("ru-RU")} м)`;
    }
    const feet = Math.round(miles * 5280);
    if (miles < 0.25) return `${feet.toLocaleString("ru-RU")} фт`;
    const mi = miles.toFixed(2);
    return compact ? `${mi} миль` : `${mi} миль (${feet.toLocaleString("ru-RU")} фт)`;
  }

  formatTravelTime(minutes) {
    if (minutes < 1) return "< 1 мин";
    if (minutes < 60) return `~${minutes} мин`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `~${h} ч ${m} мин` : `~${h} ч`;
  }

  async postRulerToChat() {
    const sum = this.getRulerSummary();
    if (!sum) {
      ui.notifications.warn("Сначала отметьте хотя бы 2 точки линейкой на карте.");
      return;
    }
    const tabName = MAP_TAB_MAP[this.app.activeTab]?.name || this.app.activeTab;
    const distText = this.formatDistance(sum.totalMiles, false);
    const timeText = this.formatTravelTime(sum.totalMinutes);

    await ChatMessage.create({
      speaker: { alias: "Тактическая карта — Линейка" },
      content: `
        <div style="
          border: 1px solid rgba(201,154,74,0.55);
          border-left: 4px solid #f0cb7d;
          background: linear-gradient(155deg, #131722, #0c0e15);
          color: #ece2cf;
          border-radius: 6px;
          padding: 9px 11px;
          font-size: 13px;
        ">
          <div style="font-family: Georgia, serif; font-weight: 700; color: #f0cb7d;">
            <i class="fa-solid fa-ruler-combined" style="margin-right:5px;"></i> Расчёт маршрута — ${escapeHtml(tabName)}
          </div>
          <div style="margin-top:5px; line-height:1.45;">
            <div>• <strong>Дистанция:</strong> ${escapeHtml(distText)} (${sum.segments.length} отр.)</div>
            <div>• <strong>Время в пути:</strong> <strong>${escapeHtml(timeText)}</strong></div>
            <div style="font-size:11.5px; color:#a89e8c;">Темп: ${escapeHtml(sum.paceObj.label)}${sum.ruins ? " + Руины/завалы (×0.5)" : ""} • Масштаб ширины: ${sum.widthMiles} миль</div>
          </div>
        </div>`
    });
  }

  renderRuler() {
    if (!this.rulerSvg) return;
    const sum = this.getRulerSummary();
    renderRulerSvg(this.rulerSvg, {
      stageW: this.stageW,
      stageH: this.stageH,
      zoom: this.zoom,
      summary: sum,
      singlePoint: this._rulerPoints.length === 1 ? this._rulerPoints[0] : null,
      formatDistance: (m, c) => this.formatDistance(m, c),
      formatTravelTime: (min) => this.formatTravelTime(min)
    });

    if (!this.rulerHudEl) return;
    if (!sum) {
      if (this.app.activeTool === "ruler" && this._rulerPoints.length === 1) {
        this.rulerHudEl.classList.remove("hidden");
        this.rulerHudEl.innerHTML = `<i class="fa-solid fa-ruler-combined"></i> Ведите курсор к следующей точке • ПКМ / двойной клик — зафиксировать`;
      } else {
        this.rulerHudEl.classList.add("hidden");
      }
      return;
    }

    this.rulerHudEl.classList.remove("hidden");
    this.rulerHudEl.innerHTML = `
      <i class="fa-solid fa-ruler-combined"></i>
      <span>Дистанция: <strong>${escapeHtml(this.formatDistance(sum.totalMiles, false))}</strong></span>
      <span class="dm-hud-sep">•</span>
      <span>В пути: <strong class="dm-hud-time">${escapeHtml(this.formatTravelTime(sum.totalMinutes))}</strong></span>
      <span class="dm-hud-sep">•</span>
      <span class="dm-muted">${sum.locked ? "Зафиксировано (ЛКМ — новый замер, Esc — сброс)" : "ЛКМ — точка, ПКМ/2×клик — зафиксировать"}</span>
    `;
  }

  // ---------------------------------------------------------------------------
  // РЕНДЕР ВСЕХ СЛОЁВ
  // ---------------------------------------------------------------------------
  renderAllLayers() {
    if (!this.hasLoadedImage) return;
    this.renderHaze();
    this.renderRegions();
    this.renderRoutes();
    this.renderRuler();
    this.renderPins();
    this.renderPartyMarker();
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ РЕГИОНОВ (ВЕКТОРНЫЙ SVG, ТОЛЬКО ДРАККЕНХЕЙМ)
  // ---------------------------------------------------------------------------
  renderRegions() {
    if (!this.regionsSvg) return;
    const tabMeta = MAP_TAB_MAP[this.app.activeTab];
    const showLayer = Boolean(tabMeta?.supportsRegions && this.app.layers.regions);
    const hasDraft = this._draftRegionPoints.length > 0;

    if (!showLayer && !hasDraft) {
      this.regionsSvg.classList.add("hidden");
      this.regionsSvg.replaceChildren();
      return;
    }
    this.regionsSvg.classList.remove("hidden");

    const state = getMapState();
    let regions = showLayer ? (state.regions?.[this.app.activeTab] || []) : [];

    // Если сейчас перетаскивается вершина, подставляем живые координаты
    if (this._dragVertex) {
      regions = regions.map((r) => (
        r.id === this._dragVertex.regionId
          ? { ...r, points: this._dragVertex.points }
          : r
      ));
    }

    const editingTarget = this.app.editingRegionId
      ? regions.find((r) => r.id === this.app.editingRegionId)
      : null;
    const canEditGeom = Boolean(
      editingTarget && (game.user.isGM || (editingTarget.authorId === game.user.id && canEditRegions()))
    );

    renderRegionsSvg(this.regionsSvg, {
      stageW: this.stageW,
      stageH: this.stageH,
      zoom: this.zoom,
      regions,
      isGM: game.user.isGM,
      colorMode: this.app.regionColorMode,
      resourceFilter: this.app.regionResourceFilter,
      activeTool: this.app.activeTool,
      selectedRegionId: this.app.openViewerRegionId,
      editingRegionId: canEditGeom ? this.app.editingRegionId : null,
      hoverRegionId: this._hoverRegionId,
      draftPoints: this._draftRegionPoints,
      hoverNorm: this._hoverNorm,
      canEditGeometry: canEditGeom
    });
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ ДЫМКИ (2-ПРОХОДНОЙ: ОБЫЧНАЯ + ГУСТАЯ С ТЕКСТУРОЙ И КОНТУРОМ)
  // ---------------------------------------------------------------------------
  _getDeepHazePattern(ctx) {
    if (this._hazePattern) return this._hazePattern;
    const tile = document.createElement("canvas");
    tile.width = 24;
    tile.height = 24;
    const tctx = tile.getContext("2d");
    tctx.fillStyle = "#731eaf";
    tctx.fillRect(0, 0, 24, 24);
    tctx.strokeStyle = "rgba(216, 180, 254, 0.22)";
    tctx.lineWidth = 1.5;
    tctx.beginPath();
    tctx.moveTo(0, 24);
    tctx.lineTo(24, 0);
    tctx.moveTo(-6, 6);
    tctx.lineTo(6, -6);
    tctx.moveTo(18, 30);
    tctx.lineTo(30, 18);
    tctx.stroke();
    tctx.fillStyle = "rgba(233, 213, 255, 0.28)";
    tctx.beginPath();
    tctx.arc(6, 7, 1.3, 0, Math.PI * 2);
    tctx.arc(18, 17, 1.1, 0, Math.PI * 2);
    tctx.fill();
    this._hazePattern = ctx.createPattern(tile, "repeat");
    return this._hazePattern;
  }

  _drawHazeStrokeOnCtx(ctx, stroke, w, h, colorOrStyle, isErase = false) {
    const pts = stroke.points;
    if (!pts?.length) return;
    const r = Math.max(4, stroke.radius * w);
    ctx.save();
    ctx.globalCompositeOperation = isErase ? "destination-out" : "source-over";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = r * 2;
    ctx.strokeStyle = isErase ? "rgba(0,0,0,1)" : colorOrStyle;
    ctx.fillStyle = isErase ? "rgba(0,0,0,1)" : colorOrStyle;

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0] * w, pts[0][1] * h, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  renderHaze() {
    const w = this.hazeCanvas.width;
    const h = this.hazeCanvas.height;
    const scaleRatio = w / BASE_STAGE_W;
    const ctx = this.hazeCanvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);

    const tabMeta = MAP_TAB_MAP[this.app.activeTab];
    if (!tabMeta?.supportsHaze || !this.app.layers.haze) {
      this.hazeCanvas.classList.add("hidden");
      return;
    }
    this.hazeCanvas.classList.remove("hidden");

    const state = getMapState();
    const maskKey = state.activeTime === "night" ? "night" : "day";
    const strokes = [...(state.haze?.[maskKey] || [])];
    if (this._activeHazeStroke) strokes.push(this._activeHazeStroke);
    if (!strokes.length) return;

    const nCtx = this._hazeNormCanvas.getContext("2d");
    const dCtx = this._hazeDeepCanvas.getContext("2d");
    nCtx.clearRect(0, 0, w, h);
    dCtx.clearRect(0, 0, w, h);

    const deepPattern = this._getDeepHazePattern(dCtx);

    for (const s of strokes) {
      if (s.mode === "normal") {
        this._drawHazeStrokeOnCtx(nCtx, s, w, h, "#9b69dc", false);
      } else if (s.mode === "deep") {
        this._drawHazeStrokeOnCtx(dCtx, s, w, h, deepPattern || "#731eaf", false);
      } else if (s.mode === "erase") {
        this._drawHazeStrokeOnCtx(nCtx, s, w, h, "#000", true);
        this._drawHazeStrokeOnCtx(dCtx, s, w, h, "#000", true);
      }
    }

    ctx.save();
    ctx.globalAlpha = 0.30;
    ctx.filter = `blur(${Math.round(9 * scaleRatio)}px)`;
    ctx.drawImage(this._hazeNormCanvas, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.56;
    ctx.shadowColor = "rgba(192, 132, 252, 0.95)";
    ctx.shadowBlur = Math.round(10 * scaleRatio);
    ctx.drawImage(this._hazeDeepCanvas, 0, 0);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ МАРШРУТОВ (ВЕКТОРНЫЙ SVG)
  // ---------------------------------------------------------------------------
  _findRouteNear(nx, ny) {
    const state = getMapState();
    const routes = state.routes[this.app.activeTab] || [];
    const threshold = 0.015 / Math.sqrt(this.zoom);
    let bestId = null;
    let bestDist = threshold;

    for (const r of routes) {
      if (!game.user.isGM && r.authorId !== game.user.id) continue;
      const pts = r.points || [];
      for (let i = 1; i < pts.length; i++) {
        const d = distToSegment(nx, ny, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
        if (d < bestDist) {
          bestDist = d;
          bestId = r.id;
        }
      }
    }
    return bestId;
  }

  renderRoutes() {
    if (!this.routeSvg) return;
    if (!this.app.layers.routes) {
      this.routeSvg.classList.add("hidden");
      this.routeSvg.replaceChildren();
      return;
    }
    this.routeSvg.classList.remove("hidden");

    const state = getMapState();
    const routes = state.routes[this.app.activeTab] || [];

    renderRoutesSvg(this.routeSvg, {
      stageW: this.stageW,
      stageH: this.stageH,
      zoom: this.zoom,
      routes,
      activeFreehand: this._activeFreehand,
      activePolyline: this._activePolyline,
      hoverNorm: this._hoverNorm,
      hoverEraseRouteId: this._hoverEraseRouteId,
      isEraseMode: Boolean(this.app.activeTool === "route" && this.app.routeSubTool === "erase")
    });
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ ПИНОВ
  // ---------------------------------------------------------------------------
  renderPins() {
    this.pinsLayerEl.replaceChildren();
    if (!this.app.layers.pins) return;

    const state = getMapState();
    const pins = state.pins[this.app.activeTab] || [];
    const isGM = game.user.isGM;

    for (const pin of pins) {
      if (pin.hidden && !isGM) continue;

      const colorHex = PIN_COLOR_MAP[pin.color]?.hex || "#d4a24c";
      const iconCls = PIN_ICON_MAP[pin.icon]?.icon || "fa-solid fa-star";
      const canDrag = isGM || (pin.authorId === game.user.id && canPlacePins());

      const el = document.createElement("div");
      el.className = `dm-pin ${pin.hidden ? "is-hidden-pin" : ""} ${canDrag ? "is-draggable" : ""}`;
      el.style.left = `${pin.x * 100}%`;
      el.style.top = `${pin.y * 100}%`;
      el.style.setProperty("--pin-color", colorHex);
      el.dataset.pinId = pin.id;

      el.innerHTML = `
        <div class="dm-pin-body">
          <i class="${iconCls}"></i>
          ${pin.hidden ? `<span class="dm-pin-eye" title="Скрыто от игроков"><i class="fa-solid fa-eye-slash"></i></span>` : ""}
        </div>
        <div class="dm-pin-tip">${escapeHtml(pin.title)}</div>
      `;

      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.shiftKey) return;
        if (["route", "haze", "ruler", "region"].includes(this.app.activeTool)) return;
        e.stopPropagation();

        if (canDrag) {
          this._dragPin = {
            pinId: pin.id,
            el,
            startX: e.clientX,
            startY: e.clientY,
            moved: false,
            curNorm: null
          };
          el.classList.add("is-dragging");
          el.setPointerCapture(e.pointerId);
        } else {
          this.app.openPinViewer(pin.id);
        }
      });

      this.pinsLayerEl.appendChild(el);
    }
  }

  // ---------------------------------------------------------------------------
  // МАРКЕР «ПОЗИЦИЯ ОТРЯДА»
  // ---------------------------------------------------------------------------
  renderPartyMarker() {
    this.partyLayerEl.replaceChildren();
    if (!this.app.layers.party) return;

    const state = getMapState();
    const party = state.party[this.app.activeTab];
    if (!party?.placed) return;
    if (!party.visibleToPlayers && !game.user.isGM) return;

    const el = document.createElement("div");
    el.className = `dm-party-marker ${!party.visibleToPlayers ? "is-hidden-party" : ""} ${game.user.isGM ? "is-gm-draggable" : ""}`;
    el.style.left = `${party.x * 100}%`;
    el.style.top = `${party.y * 100}%`;
    el.title = game.user.isGM
      ? `Позиция отряда (перетащите мышкой)${!party.visibleToPlayers ? " — скрыто от игроков" : ""}`
      : "Текущая позиция вашего отряда";

    el.innerHTML = `
      <div class="dm-party-pulse"></div>
      <div class="dm-party-badge">
        <i class="fa-solid fa-flag"></i>
        <span>Отряд</span>
        ${(!party.visibleToPlayers && game.user.isGM) ? `<i class="fa-solid fa-eye-slash dm-party-eye"></i>` : ""}
      </div>
    `;

    if (game.user.isGM) {
      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.shiftKey) return;
        if (["route", "haze", "ruler", "region"].includes(this.app.activeTool)) return;
        e.stopPropagation();
        this._dragParty = {
          el,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          curNorm: null
        };
        el.classList.add("is-dragging");
        el.setPointerCapture(e.pointerId);
      });
    }

    this.partyLayerEl.appendChild(el);
  }
}
