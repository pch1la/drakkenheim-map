/**
 * Drakkenheim Tactical Map — Интерактивный движок холста (Viewport Zoom/Pan,
 * 2-слойная Дымка, Векторные маршруты с ластиком, Пины и Маркер отряда).
 * Все координаты строго нормализованы (0.0 .. 1.0) относительно размеров карты.
 */

import {
  MAP_TAB_MAP,
  PIN_ICON_MAP,
  PIN_COLOR_MAP
} from "./constants.mjs";

import {
  escapeHtml,
  clamp01,
  getMapState,
  getImageForTab,
  canPlacePins,
  canDrawRoutes,
  dispatchMapAction
} from "./state-manager.mjs";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.0;

/**
 * Расстояние от точки (px, py) до отрезка (x1, y1)-(x2, y2).
 */
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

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
    this.routeCanvas   = rootEl.querySelector("[data-role='route-canvas']");
    this.pinsLayerEl   = rootEl.querySelector("[data-role='pins-layer']");
    this.partyLayerEl  = rootEl.querySelector("[data-role='party-layer']");
    this.placeholderEl = rootEl.querySelector("[data-role='placeholder']");
    this.brushCursorEl = rootEl.querySelector("[data-role='brush-cursor']");
    this.zoomLabelEl   = rootEl.querySelector("[data-role='zoom-label']");
    this.coordsLabelEl = rootEl.querySelector("[data-role='coords-label']");

    // Внеэкранные буферы для 2-проходной Дымки (чтобы штрихи не накладывали грязную альфу)
    this._hazeNormCanvas = document.createElement("canvas");
    this._hazeDeepCanvas = document.createElement("canvas");
    this._hazePattern = null;

    // Размеры «базового» холста изображения (при zoom = 1.0)
    this.stageW = 1200;
    this.stageH = 840;
    this.hasLoadedImage = false;
    this._loadedSrc = "";
    this._usingFallbackDay = false;

    // Камера (pan/zoom)
    this.zoom = 1.0;
    this.tx = 0;
    this.ty = 0;

    // Состояния интеракций
    this._panning = false;
    this._panStart = { x: 0, y: 0, tx: 0, ty: 0 };

    // Активное рисование маршрута
    this._drawingRoute = false;
    this._activeFreehand = null;    // { color, width, points: [[x,y], ...] }
    this._activePolyline = null;    // { color, width, points: [[x,y], ...] }
    this._hoverNorm = null;         // { x, y }
    this._hoverEraseRouteId = null;

    // Активное рисование Дымки
    this._paintingHaze = false;
    this._activeHazeStroke = null;  // { mode, radius, points: [[x,y], ...] }

    // Перетаскивание пина или маркера отряда
    this._dragPin = null;           // { pinId, el, startX, startY, moved, curNorm }
    this._dragParty = null;         // { el, startX, startY, moved, curNorm }

    this._boundKeyDown = this._onKeyDown.bind(this);
    this._boundResize = () => {
      if (this.hasLoadedImage) this._applyTransform();
    };

    this._initImageEvents();
    this._initViewportEvents();
    this._initDragDropFromLibrary();
    window.addEventListener("keydown", this._boundKeyDown);
    window.addEventListener("resize", this._boundResize);
  }

  destroy() {
    window.removeEventListener("keydown", this._boundKeyDown);
    window.removeEventListener("resize", this._boundResize);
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
      const nw = this.imgEl.naturalWidth || 1200;
      const nh = this.imgEl.naturalHeight || 840;
      this.hasLoadedImage = true;
      this.placeholderEl.classList.add("hidden");
      this.stageEl.classList.remove("hidden");

      // Масштабируем логический stage под удобную базу (ширина 1200px, пропорции оригинала 1:1)
      const baseW = 1200;
      const baseH = Math.max(300, Math.round((nh / nw) * baseW));
      const changedRatio = Math.abs(this.stageH - baseH) > 2;
      this.stageW = baseW;
      this.stageH = baseH;

      this.stageEl.style.width = `${this.stageW}px`;
      this.stageEl.style.height = `${this.stageH}px`;

      this._resizeCanvases();
      const state = getMapState();
      const tabMeta = MAP_TAB_MAP[this.app.activeTab];
      this._updateNightFilter(this.app.activeTab, tabMeta?.supportsNight ? state.activeTime : "day");

      if (changedRatio || !this._initialFitDone) {
        this._initialFitDone = true;
        this.resetView();
      } else {
        this._applyTransform();
      }
      this.renderAllLayers();
    });

    this.imgEl.addEventListener("error", () => {
      // Если не нашлась отдельная ночная карта — автоматически подгружаем дневную + ночной фильтр!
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

  _resizeCanvases() {
    const w = this.stageW;
    const h = this.stageH;
    for (const c of [this.hazeCanvas, this.routeCanvas, this._hazeNormCanvas, this._hazeDeepCanvas]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    this._hazePattern = null; // пересоздадим текстуру под текущий контекст
  }

  // ---------------------------------------------------------------------------
  // КАМЕРА: ЗУМ К КУРСОРУ, ПАНОРАМИРОВАНИЕ, СБРОС
  // ---------------------------------------------------------------------------
  resetView() {
    if (!this.viewportEl) return;
    const rect = this.viewportEl.getBoundingClientRect();
    const vw = rect.width || 960;
    const vh = rect.height || 620;
    const fitScale = Math.min((vw - 24) / this.stageW, (vh - 24) / this.stageH);
    this.zoom = Math.max(MIN_ZOOM, Math.min(2.0, fitScale));
    this.tx = (vw - this.stageW * this.zoom) / 2;
    this.ty = (vh - this.stageH * this.zoom) / 2;
    this._applyTransform();
  }

  zoomBy(factor, clientX = null, clientY = null) {
    const rect = this.viewportEl.getBoundingClientRect();
    const cx = clientX !== null ? (clientX - rect.left) : rect.width / 2;
    const cy = clientY !== null ? (clientY - rect.top) : rect.height / 2;

    const prevZoom = this.zoom;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
    if (Math.abs(nextZoom - prevZoom) < 0.0005) return;

    const ratio = nextZoom / prevZoom;
    this.tx = cx - (cx - this.tx) * ratio;
    this.ty = cy - (cy - this.ty) * ratio;
    this.zoom = nextZoom;
    this._applyTransform();
  }

  _applyTransform() {
    this.stageEl.style.transform = `translate3d(${this.tx}px, ${this.ty}px, 0) scale(${this.zoom})`;
    // Деликатное контр-масштабирование пинов, чтобы при 4x зуме они не становились гигантскими
    const pinScale = Math.max(0.55, Math.min(1.35, 1 / Math.pow(this.zoom, 0.72)));
    this.stageEl.style.setProperty("--dm-pin-scale", pinScale.toFixed(3));
    if (this.zoomLabelEl) {
      this.zoomLabelEl.textContent = `${Math.round(this.zoom * 100)}%`;
    }
    this._updateBrushCursorSize();
  }

  clientToNorm(clientX, clientY) {
    const rect = this.viewportEl.getBoundingClientRect();
    const sx = (clientX - rect.left - this.tx) / this.zoom;
    const sy = (clientY - rect.top - this.ty) / this.zoom;
    return {
      x: clamp01(sx / this.stageW),
      y: clamp01(sy / this.stageH),
      inside: sx >= 0 && sx <= this.stageW && sy >= 0 && sy <= this.stageH
    };
  }

  // ---------------------------------------------------------------------------
  // ОБРАБОТКА ВВОДА (ЗУМ, PAN, ПИНЫ, МАРШРУТЫ, ДЫМКА)
  // ---------------------------------------------------------------------------
  _initViewportEvents() {
    const vp = this.viewportEl;

    vp.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      // В режиме ломаной ПКМ завершает линию (если не было перетаскивания)
    });

    vp.addEventListener("wheel", (e) => {
      if (!this.hasLoadedImage) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : (1 / 1.14);
      this.zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    vp.addEventListener("pointerdown", (e) => {
      if (!this.hasLoadedImage) return;
      // Игнорируем клики по пинам / отряду — у них свои хендлеры
      if (e.target.closest(".dm-pin, .dm-party-marker")) return;

      const tool = this.app.activeTool;

      // Панорамирование: ПКМ / СКМ в любом режиме, либо ЛКМ в режиме Просмотра
      if (e.button === 1 || e.button === 2 || (e.button === 0 && tool === "view")) {
        this._panning = true;
        this._panMoved = false;
        this._panButton = e.button;
        this._panStart = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
        vp.classList.add("is-panning");
        vp.setPointerCapture(e.pointerId);
        return;
      }

      if (e.button !== 0) return;
      const norm = this.clientToNorm(e.clientX, e.clientY);
      if (!norm.inside) return;

      // Постановка пина (или заготовки из библиотеки 21 локации)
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

      // Рисование маршрутов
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

      // Слой Дымки (только ГМ на вкладке Драккенхейм)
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

      // Позиция кисти Дымки
      if (this.app.activeTool === "haze" && game.user.isGM && this.app.activeTab === "drakkenheim" && norm.inside) {
        const rect = vp.getBoundingClientRect();
        this.brushCursorEl.classList.remove("hidden");
        this.brushCursorEl.style.left = `${e.clientX - rect.left}px`;
        this.brushCursorEl.style.top = `${e.clientY - rect.top}px`;
        this._updateBrushCursorSize();
      } else {
        this.brushCursorEl.classList.add("hidden");
      }

      if (this._panning) {
        const dx = e.clientX - this._panStart.x;
        const dy = e.clientY - this._panStart.y;
        if (Math.hypot(dx, dy) > 4) this._panMoved = true;
        this.tx = this._panStart.tx + dx;
        this.ty = this._panStart.ty + dy;
        this._applyTransform();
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

      if (this._drawingRoute && this._activeFreehand) {
        const pts = this._activeFreehand.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(norm.x - last[0], norm.y - last[1]) >= 0.004) {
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
        if (Math.hypot(norm.x - last[0], norm.y - last[1]) >= 0.005) {
          pts.push([norm.x, norm.y]);
          this.renderHaze();
        }
      }
    });

    vp.addEventListener("pointerleave", () => {
      this.brushCursorEl.classList.add("hidden");
      this._hoverNorm = null;
    });

    vp.addEventListener("pointerup", async (e) => {
      if (this._panning) {
        const wasRightClick = this._panButton === 2 && !this._panMoved;
        this._panning = false;
        vp.classList.remove("is-panning");
        try { vp.releasePointerCapture(e.pointerId); } catch {}
        if (wasRightClick && this._activePolyline) {
          await this.finishPolyline();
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
      if (this._activePolyline) {
        e.preventDefault();
        await this.finishPolyline();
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
    if (!this.app.rendered) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.key === "Escape") {
      if (this._activePolyline) {
        this._activePolyline = null;
        this.app.updatePolylineControls(false);
        this.renderRoutes();
      }
      if (this.app.pendingLibraryLocation) {
        this.app.pendingLibraryLocation = null;
        this.app.updateToolbarUI();
      }
    } else if (e.key === "Enter" && this._activePolyline) {
      e.preventDefault();
      this.finishPolyline();
    }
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
  // РЕНДЕР ВСЕХ СЛОЁВ (БЕЗ ПЕРЕСОЗДАНИЯ DOM / ПОТЕРИ ЗУМА)
  // ---------------------------------------------------------------------------
  renderAllLayers() {
    if (!this.hasLoadedImage) return;
    this.renderHaze();
    this.renderRoutes();
    this.renderPins();
    this.renderPartyMarker();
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
    // Диагональная октариновая вуаль и кристаллические вкрапления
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
    const w = this.stageW;
    const h = this.stageH;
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

    // Проход 1: Обычная Дымка (мягкий размытый край, rgba(155, 105, 220, 0.28))
    ctx.save();
    ctx.globalAlpha = 0.30;
    ctx.filter = "blur(9px)";
    ctx.drawImage(this._hazeNormCanvas, 0, 0);
    ctx.restore();

    // Проход 2: Густая Дымка (плотная октариновая с контурным свечением, ~0.56)
    ctx.save();
    ctx.globalAlpha = 0.56;
    ctx.shadowColor = "rgba(192, 132, 252, 0.95)";
    ctx.shadowBlur = 10;
    ctx.drawImage(this._hazeDeepCanvas, 0, 0);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ МАРШРУТОВ (СВОБОДНАЯ ЛИНИЯ + ЛОМАНАЯ + ЛАСТИК)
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

  _drawSingleRoute(ctx, route, w, h, { isHoveredErase = false, isPreview = false } = {}) {
    const pts = route.points;
    if (!pts || pts.length < 2) return;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const lw = Math.max(1.5, Number(route.width) || 4);

    // Тёмная подложка для читаемости на любом участке карты
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
    ctx.strokeStyle = isHoveredErase ? "rgba(255, 60, 60, 0.9)" : "rgba(8, 10, 15, 0.72)";
    ctx.lineWidth = lw + 3.5;
    if (route.kind === "polyline") ctx.setLineDash([12, 7]);
    ctx.stroke();

    // Основная цветная линия
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
    ctx.strokeStyle = isHoveredErase ? "#ff4d6d" : (route.color || "#ffd43b");
    ctx.lineWidth = lw;
    if (isPreview) ctx.globalAlpha = 0.82;
    ctx.stroke();
    ctx.setLineDash([]);

    // Узловые точки и стрелка направления для ломаных маршрутов
    if (route.kind === "polyline") {
      ctx.fillStyle = isHoveredErase ? "#ff4d6d" : (route.color || "#ffd43b");
      ctx.strokeStyle = "#0b0d13";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < pts.length; i++) {
        ctx.beginPath();
        ctx.arc(pts[i][0] * w, pts[i][1] * h, Math.max(3.5, lw * 0.95), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Наконечник стрелки на последнем сегменте
      const a = pts[pts.length - 2];
      const b = pts[pts.length - 1];
      const ang = Math.atan2((b[1] - a[1]) * h, (b[0] - a[0]) * w);
      const headLen = Math.max(11, lw * 3.1);
      const bx = b[0] * w, by = b[1] * h;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - headLen * Math.cos(ang - 0.42), by - headLen * Math.sin(ang - 0.42));
      ctx.lineTo(bx - headLen * Math.cos(ang + 0.42), by - headLen * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  renderRoutes() {
    const w = this.stageW;
    const h = this.stageH;
    const ctx = this.routeCanvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);

    if (!this.app.layers.routes) {
      this.routeCanvas.classList.add("hidden");
      return;
    }
    this.routeCanvas.classList.remove("hidden");

    const state = getMapState();
    const routes = state.routes[this.app.activeTab] || [];

    for (const r of routes) {
      this._drawSingleRoute(ctx, r, w, h, {
        isHoveredErase: Boolean(this.app.activeTool === "route" && this.app.routeSubTool === "erase" && this._hoverEraseRouteId === r.id)
      });
    }

    if (this._activeFreehand) {
      this._drawSingleRoute(ctx, this._activeFreehand, w, h, { isPreview: true });
    }

    if (this._activePolyline) {
      const previewPts = [...this._activePolyline.points];
      if (this._hoverNorm) previewPts.push([this._hoverNorm.x, this._hoverNorm.y]);
      if (previewPts.length >= 2) {
        this._drawSingleRoute(ctx, { ...this._activePolyline, points: previewPts }, w, h, { isPreview: true });
      } else if (previewPts.length === 1) {
        ctx.save();
        ctx.fillStyle = this._activePolyline.color;
        ctx.beginPath();
        ctx.arc(previewPts[0][0] * w, previewPts[0][1] * h, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // СЛОЙ ПИНОВ (ИГРОКИ + СКРЫТЫЕ ПИНЫ ГМА + DRAG-AND-DROP)
  // ---------------------------------------------------------------------------
  renderPins() {
    this.pinsLayerEl.replaceChildren();
    if (!this.app.layers.pins) return;

    const state = getMapState();
    const pins = state.pins[this.app.activeTab] || [];
    const isGM = game.user.isGM;

    for (const pin of pins) {
      // Скрытые пины ПОЛНОСТЬЮ отсутствуют на карте у игроков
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
        if (e.button !== 0) return;
        // Если включено рисование маршрута или Дымки — не мешаем рисовать поверх
        if (this.app.activeTool === "route" || this.app.activeTool === "haze") return;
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
  // МАРКЕР «ПОЗИЦИЯ ОТРЯДА» (ТОЛЬКО ГМ ПЕРЕТАСКИВАЕТ, ВИДНО ИГРОКАМ ПО ФЛАГУ)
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
        if (e.button !== 0) return;
        if (this.app.activeTool === "route" || this.app.activeTool === "haze") return;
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
