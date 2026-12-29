/**
 * Drakkenheim Tactical Map v2.0 — HandlebarsApplicationMixin(ApplicationV2) окна:
 * 1) DrakkenheimMapApp — главное окно карты-планшета (Регионы, SVG-зум, Поиск/Фильтр, Линейка, Пинг)
 * 2) PinDialogApp — создание / редактирование пинов (с двойными заметками ГМа)
 * 3) RegionDialogApp — создание / редактирование геометрических регионов (заливка, ресурсы, фракция, разведка)
 * 4) MapImagesConfigApp — настройка 4 изображений карт через Foundry FilePicker
 * 5) MapBackupConfigApp — экспорт / импорт данных карты в JSON (совместим с v1 и v2)
 */

import {
  MODULE_ID,
  MAP_TABS,
  MAP_TAB_MAP,
  PIN_ICONS,
  PIN_ICON_MAP,
  PIN_COLORS,
  PIN_COLOR_MAP,
  ROUTE_COLORS,
  ROUTE_WIDTHS,
  REGION_STATUSES,
  REGION_STATUS_MAP,
  REGION_FACTIONS,
  REGION_FACTION_MAP,
  REGION_HAZE_LEVELS,
  REGION_HAZE_MAP,
  REGION_FILL_STYLES,
  REGION_FILL_STYLE_MAP,
  REGION_COLORS,
  REGION_RESOURCES,
  REGION_RESOURCE_MAP,
  REGION_COLOR_MODES,
  CANONICAL_LOCATIONS,
  DEFAULT_MAP_SCALES,
  TRAVEL_PACES
} from "./constants.mjs";

import { polygonVisualCenter } from "./geometry.mjs";

import {
  escapeHtml,
  getMapState,
  getMapImagePaths,
  getImageForTab,
  canPlacePins,
  canEditSharedNotes,
  canDrawRoutes,
  canEditRegions,
  findExistingCanonicalPin,
  dispatchMapAction
} from "./state-manager.mjs";

import { getRegionDisplayColor } from "./svg-layers.mjs";
import { MapViewportController } from "./map-canvas.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function openFoundryImagePicker(current, callback) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  const fp = new FP({
    type: "image",
    current: current || "",
    callback
  });
  fp.browse();
}

async function confirmDialog(title, contentHtml) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.confirm) {
    return await DialogV2.confirm({
      window: { title },
      content: contentHtml,
      yes: { label: "Подтвердить", icon: "fa-solid fa-check" },
      no: { label: "Отмена", icon: "fa-solid fa-xmark" },
      rejectClose: false
    });
  }
  return window.confirm(`${title}\n\n${contentHtml.replace(/<[^>]+>/g, " ")}`);
}

// =============================================================================
// 1. ГЛАВНОЕ ОКНО ТАКТИЧЕСКОЙ КАРТЫ (Handlebars + ApplicationV2)
// =============================================================================

export class DrakkenheimMapApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "drakkenheim-tactical-map-app",
    classes: ["drakkenheim-map"],
    window: {
      title: "Тактическая карта Драккенхейма",
      icon: "fa-solid fa-map",
      resizable: true
    },
    position: {
      width: 1280,
      height: 820
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/map-app.hbs`
    }
  };

  constructor(options = {}) {
    super(options);
    this.activeTab = "drakkenheim";
    this.activeTool = "view";        // view | ruler | pin | route | region | haze
    this.routeSubTool = "freehand";  // freehand | polyline | erase
    this.routeColor = ROUTE_COLORS[0].hex;
    this.routeWidth = 4.0;
    this.hazeBrush = "normal";       // normal | deep | erase
    this.hazeRadius = 0.045;
    // Регионы Драккенхейма (v2.0)
    this.regionSubTool = "draw";     // draw | edit
    this.regionColorMode = localStorage.getItem(`${MODULE_ID}-region-color-mode`) || "status";
    this.regionResourceFilter = null;
    this.editingRegionId = null;
    this.openViewerRegionId = null;
    // Поиск и библиотека
    this.searchOpen = false;
    this.searchQuery = "";
    this.libraryFilter = "all";      // all | starters
    // Линейка
    this.rulerPace = "normal";       // stealth | normal | fast
    this.rulerRuins = false;
    this.rulerUnit = localStorage.getItem(`${MODULE_ID}-ruler-unit`) || "imperial";
    this.layers = {
      regions: true,
      pins: true,
      routes: true,
      haze: true,
      party: true
    };
    this.pendingLibraryLocation = null;
    this.openViewerPinId = null;
    this.viewportCtrl = null;
    this._didUnfurl = false;
  }

  _computeResponsiveSize() {
    const w = Math.max(760, Math.min(1480, Math.round(window.innerWidth * 0.88)));
    const h = Math.max(540, Math.min(940, Math.round(window.innerHeight * 0.88)));
    return { width: w, height: h };
  }

  openWithTab(tabId = null) {
    if (tabId && MAP_TAB_MAP[tabId]) {
      this.activeTab = tabId;
    }
    if (this.rendered) {
      this.bringToFront?.();
      this.switchTab(this.activeTab);
      return;
    }
    this._didUnfurl = false;
    const pos = this._computeResponsiveSize();
    this.render({ force: true, position: pos });
  }

  async _prepareContext() {
    const tabs = MAP_TABS.map((t) => ({
      ...t,
      active: t.id === this.activeTab
    }));
    const routeWidths = ROUTE_WIDTHS.map((w) => ({
      ...w,
      default: w.px === this.routeWidth
    }));
    const travelPaces = TRAVEL_PACES.map((p) => ({
      ...p,
      default: p.id === this.rulerPace
    }));
    const regionColorModes = REGION_COLOR_MODES.map((m) => ({
      ...m,
      default: m.id === this.regionColorMode
    }));
    const canonicalLocations = CANONICAL_LOCATIONS.map((loc) => ({
      ...loc,
      iconCls: PIN_ICON_MAP[loc.icon]?.icon || "fa-solid fa-star",
      colorHex: PIN_COLOR_MAP[loc.color]?.hex || "#d4a24c"
    }));

    return {
      isGM: game.user.isGM,
      canPlacePins: canPlacePins(),
      canDrawRoutes: canDrawRoutes(),
      canEditRegions: canEditRegions(),
      tabs,
      routeColors: ROUTE_COLORS,
      routeWidths,
      travelPaces,
      regionColorModes,
      regionResources: REGION_RESOURCES,
      canonicalLocations
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);

    // Плавная церемония развёртывания свитка (1.2с)
    if (!this._didUnfurl && this.element) {
      this._didUnfurl = true;
      this.element.classList.remove("dm-unfurl");
      void this.element.offsetWidth;
      this.element.classList.add("dm-unfurl");
      setTimeout(() => this.element?.classList.remove("dm-unfurl"), 1450);
    }

    if (this.viewportCtrl) {
      this.viewportCtrl.destroy();
      this.viewportCtrl = null;
    }
    const shell = this.element.querySelector("[data-role='map-shell']");
    if (!shell) return;

    this.viewportCtrl = new MapViewportController(this, shell);
    this._bindStaticControls(shell);
    this.syncFromState({ forceReloadImage: true });
  }

  _onClose(options) {
    super._onClose?.(options);
    if (this.viewportCtrl) {
      this.viewportCtrl.destroy();
      this.viewportCtrl = null;
    }
    this.openViewerPinId = null;
    this.openViewerRegionId = null;
    this.editingRegionId = null;
    this.pendingLibraryLocation = null;
  }

  // ---------------------------------------------------------------------------
  // ПРИВЯЗКА ВСЕХ КНОПОК ИНТЕРФЕЙСА
  // ---------------------------------------------------------------------------
  _bindStaticControls(shell) {
    // Вкладки 3 карт
    shell.querySelectorAll("[data-action='switch-tab']").forEach((btn) => {
      btn.addEventListener("click", () => this.switchTab(btn.dataset.tab));
    });

    // День / Ночь (ГМ)
    shell.querySelectorAll("[data-action='set-time']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!game.user.isGM) return;
        await dispatchMapAction("setTimeMode", { mode: btn.dataset.time });
      });
    });

    // Слои
    shell.querySelectorAll("[data-layer]").forEach((chk) => {
      chk.addEventListener("change", () => {
        this.layers[chk.dataset.layer] = chk.checked;
        this.viewportCtrl?.renderAllLayers();
      });
    });

    // ГМ: Позиция отряда
    shell.querySelector("[data-action='toggle-party-placed']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const state = getMapState();
      const cur = state.party[this.activeTab];
      const nextPlaced = !cur.placed;
      await dispatchMapAction("updateParty", {
        tabId: this.activeTab,
        placed: nextPlaced,
        x: cur.placed ? cur.x : 0.5,
        y: cur.placed ? cur.y : 0.5
      }, { silent: true });
      ui.notifications.info(nextPlaced ? "Флажок «Позиция отряда» выставлен на карту (перетаскивайте мышкой)." : "Маркер отряда убран с этой карты.");
    });

    shell.querySelector("[data-action='toggle-party-vis']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const state = getMapState();
      const cur = state.party[this.activeTab];
      const nextVis = !cur.visibleToPlayers;
      await dispatchMapAction("updateParty", {
        tabId: this.activeTab,
        visibleToPlayers: nextVis
      }, { silent: true });
      ui.notifications.info(nextVis ? "Позиция отряда видна игрокам." : "Позиция отряда скрыта от игроков.");
    });

    // ГМ: Карты и JSON
    shell.querySelector("[data-action='open-images']")?.addEventListener("click", () => {
      new MapImagesConfigApp().render({ force: true });
    });
    shell.querySelector("[data-action='open-backup']")?.addEventListener("click", () => {
      new MapBackupConfigApp().render({ force: true });
    });

    // Кнопка на заглушке
    shell.querySelector("[data-action='pick-current-image']")?.addEventListener("click", () => {
      if (!game.user.isGM) return;
      const state = getMapState();
      const tab = MAP_TAB_MAP[this.activeTab];
      const settingKey = (tab.supportsNight && state.activeTime === "night" && tab.settingNight)
        ? tab.settingNight
        : tab.settingDay;
      const curVal = game.settings.get(MODULE_ID, settingKey) || "";
      openFoundryImagePicker(curVal, async (pickedPath) => {
        await game.settings.set(MODULE_ID, settingKey, pickedPath);
        this.syncFromState({ forceReloadImage: true });
      });
    });

    // Главные инструменты
    shell.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => this.setTool(btn.dataset.tool));
    });

    // Подпанель РЕГИОНОВ (Драккенхейм)
    shell.querySelectorAll("[data-region-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.viewportCtrl?.cancelRegionDraft();
        this.regionSubTool = btn.dataset.regionTool;
        if (this.regionSubTool !== "edit") {
          this.editingRegionId = null;
        }
        this.updateToolbarUI();
        this.viewportCtrl?.renderRegions();
      });
    });

    shell.querySelector("[data-action='region-draft-finish']")?.addEventListener("click", () => {
      this.viewportCtrl?.finishRegionDraft();
    });
    shell.querySelector("[data-action='region-draft-cancel']")?.addEventListener("click", () => {
      this.viewportCtrl?.cancelRegionDraft();
    });
    shell.querySelector("[data-action='region-edit-done']")?.addEventListener("click", () => {
      this.stopEditingRegion();
    });

    shell.querySelectorAll("[data-region-color-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.regionColorMode = btn.dataset.regionColorMode;
        localStorage.setItem(`${MODULE_ID}-region-color-mode`, this.regionColorMode);
        this.updateToolbarUI();
        this.viewportCtrl?.renderRegions();
      });
    });

    shell.querySelector("[data-action='load-official-regions']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const ok = await confirmDialog(
        "Официальные районы Драккенхейма",
        `<p>Добавить на карту <strong>11 официальных районов Драккенхейма</strong> (Замок Драккен, Сады Парка Королев, Старый Город, Средний / Храмовый / Южный кварталы, Кратер, Кингсайд, Разрастание, Спицы, Холмы Каирн)?</p>
         <p style="font-size:12px; color:#9a9180;">Ваши существующие и отредактированные регионы не будут затронуты; уже добавленные официальные районы пропустятся.</p>`
      );
      if (ok) {
        this.layers.regions = true;
        const chk = shell.querySelector("[data-layer='regions']");
        if (chk) chk.checked = true;
        await dispatchMapAction("loadOfficialRegions", { tabId: "drakkenheim", hidden: false });
      }
    });

    // ПОИСК И ФИЛЬТР РЕСУРСОВ
    shell.querySelector("[data-action='toggle-search']")?.addEventListener("click", () => {
      this.toggleSearchPanel();
    });
    shell.querySelector("[data-action='close-search']")?.addEventListener("click", () => {
      this.toggleSearchPanel(false);
    });
    shell.querySelector("[data-action='clear-resource-filter']")?.addEventListener("click", () => {
      this.regionResourceFilter = null;
      this.updateToolbarUI();
      this.viewportCtrl?.renderRegions();
      if (this.searchOpen) this.refreshSearchResults();
    });
    shell.querySelector("[data-role='search-input']")?.addEventListener("input", (e) => {
      this.searchQuery = e.currentTarget.value || "";
      this.refreshSearchResults();
    });
    shell.querySelectorAll("[data-filter-resource]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const resId = btn.dataset.filterResource || null;
        this.regionResourceFilter = (this.regionResourceFilter === resId) ? null : resId;
        this.updateToolbarUI();
        this.viewportCtrl?.renderRegions();
        this.refreshSearchResults();
      });
    });

    // Подпанель ЛИНЕЙКИ
    shell.querySelectorAll("[data-ruler-pace]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.rulerPace = btn.dataset.rulerPace;
        this.updateToolbarUI();
        this.viewportCtrl?.renderRuler();
      });
    });

    shell.querySelector("[data-role='ruler-ruins']")?.addEventListener("change", (e) => {
      this.rulerRuins = e.currentTarget.checked;
      this.viewportCtrl?.renderRuler();
    });

    shell.querySelectorAll("[data-ruler-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.rulerUnit = btn.dataset.rulerUnit;
        localStorage.setItem(`${MODULE_ID}-ruler-unit`, this.rulerUnit);
        this.updateToolbarUI();
        this.viewportCtrl?.renderRuler();
      });
    });

    shell.querySelector("[data-action='ruler-save-scale']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const inp = shell.querySelector("[data-role='ruler-scale-input']");
      const val = Number(inp?.value);
      await dispatchMapAction("setMapScale", { tabId: this.activeTab, widthMiles: val });
      this.viewportCtrl?.renderRuler();
    });

    shell.querySelector("[data-action='ruler-to-chat']")?.addEventListener("click", () => {
      this.viewportCtrl?.postRulerToChat();
    });

    shell.querySelector("[data-action='ruler-clear']")?.addEventListener("click", () => {
      this.viewportCtrl?.clearRuler();
    });

    // Подпанель МАРШРУТОВ
    shell.querySelectorAll("[data-route-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.viewportCtrl?.cancelPolyline();
        this.routeSubTool = btn.dataset.routeTool;
        this.updateToolbarUI();
      });
    });

    shell.querySelectorAll("[data-route-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.routeColor = btn.dataset.routeColor;
        this.updateToolbarUI();
      });
    });

    shell.querySelectorAll("[data-route-width]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.routeWidth = Number(btn.dataset.routeWidth) || 4;
        this.updateToolbarUI();
      });
    });

    shell.querySelector("[data-action='poly-finish']")?.addEventListener("click", () => {
      this.viewportCtrl?.finishPolyline();
    });
    shell.querySelector("[data-action='poly-cancel']")?.addEventListener("click", () => {
      this.viewportCtrl?.cancelPolyline();
    });

    shell.querySelector("[data-action='clear-my-routes']")?.addEventListener("click", async () => {
      const ok = await confirmDialog("Очистить ваши маршруты", "<p>Удалить все нарисованные вами линии на текущей карте?</p>");
      if (ok) await dispatchMapAction("clearRoutes", { tabId: this.activeTab, scope: "mine" });
    });

    shell.querySelector("[data-action='clear-all-routes']")?.addEventListener("click", async () => {
      const ok = await confirmDialog("Очистить все маршруты", "<p>Удалить абсолютно все линии маршрутов всех игроков на текущей карте?</p>");
      if (ok) await dispatchMapAction("clearRoutes", { tabId: this.activeTab, scope: "all" });
    });

    // Подпанель ДЫМКИ (ГМ)
    shell.querySelectorAll("[data-haze-brush]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.hazeBrush = btn.dataset.hazeBrush;
        this.updateToolbarUI();
      });
    });

    shell.querySelector("[data-role='haze-size']")?.addEventListener("input", (e) => {
      this.hazeRadius = (Number(e.currentTarget.value) || 45) / 1000;
      this.viewportCtrl?._updateBrushCursorSize();
    });

    shell.querySelector("[data-action='haze-undo']")?.addEventListener("click", () => {
      const state = getMapState();
      dispatchMapAction("undoHazeStroke", { timeMode: state.activeTime });
    });

    shell.querySelector("[data-action='haze-clear']")?.addEventListener("click", async () => {
      const state = getMapState();
      const label = state.activeTime === "night" ? "Ночного рейда" : "Дневного режима";
      const ok = await confirmDialog("Очистить маску Дымки", `<p>Полностью очистить слой Дымки для <strong>${label}</strong>?</p>`);
      if (ok) await dispatchMapAction("clearHaze", { timeMode: state.activeTime });
    });

    shell.querySelector("[data-action='haze-sync']")?.addEventListener("click", () => {
      dispatchMapAction("syncHaze", {});
    });

    // Библиотека 26 локаций
    shell.querySelectorAll("[data-action='toggle-library']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const drawer = shell.querySelector("[data-role='library-drawer']");
        const libBtn = shell.querySelector("[data-role='btn-library']");
        if (!drawer) return;
        const hidden = drawer.classList.toggle("hidden");
        libBtn?.classList.toggle("is-active", !hidden);
        if (!hidden) this.refreshLibraryBadges();
      });
    });

    shell.querySelectorAll("[data-lib-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.libraryFilter = btn.dataset.libFilter;
        shell.querySelectorAll("[data-lib-filter]").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.libFilter === this.libraryFilter);
        });
        this._filterLibraryList(shell);
      });
    });

    shell.querySelector("[data-action='place-starter-locs']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const ok = await confirmDialog(
        "Расставить стартовые места (8)",
        `<p>Поставить <strong>8 стартовых локаций Внешнего города</strong> (из Главы 6 книги + Ворота Пастуха) скрытыми пинами на официальные места карты Драккенхейма?</p>
         <p style="font-size:12px; color:#9a9180;">Ваши существующие пины не удалятся и не будут продублированы.</p>`
      );
      if (ok) {
        if (this.activeTab !== "drakkenheim") this.switchTab("drakkenheim");
        await dispatchMapAction("placeCanonicalPins", { tabId: "drakkenheim", mode: "starters" });
      }
    });

    shell.querySelector("[data-action='place-all-locs']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      const ok = await confirmDialog(
        "Расставить все канонические локации (26)",
        `<p>Поставить все недостающие <strong>26 локаций со стр. 211 книги</strong> скрытыми пинами на карту Драккенхейма?</p>
         <p style="font-size:12px; color:#9a9180;">Уже отмеченные точки будут пропущены без дубликатов.</p>`
      );
      if (ok) {
        if (this.activeTab !== "drakkenheim") this.switchTab("drakkenheim");
        await dispatchMapAction("placeCanonicalPins", { tabId: "drakkenheim", mode: "all" });
      }
    });

    shell.querySelector("[data-role='lib-search']")?.addEventListener("input", () => {
      this._filterLibraryList(shell);
    });

    shell.querySelectorAll(".dm-lib-item").forEach((row) => {
      const loc = CANONICAL_LOCATIONS.find((l) => l.id === row.dataset.locId);
      if (!loc) return;

      row.querySelector("[data-action='place-canonical-single']")?.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!game.user.isGM) return;
        if (this.activeTab !== "drakkenheim") this.switchTab("drakkenheim");
        const res = await dispatchMapAction("placeCanonicalPins", {
          tabId: "drakkenheim",
          mode: "single",
          locationId: loc.id
        });
        if (res.ok) {
          this.viewportCtrl?.flyTo(loc.x, loc.y, 1.7);
          if (res.pinId) this.openPinViewer(res.pinId);
        }
      });

      row.addEventListener("click", () => {
        this.pendingLibraryLocation = loc;
        this.setTool("pin");
        this.updateToolbarUI();
      });
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", JSON.stringify({
          type: "DrakkenheimCanonicalLocation",
          ...loc
        }));
      });
    });

    shell.querySelector("[data-action='cancel-library-place']")?.addEventListener("click", () => {
      this.pendingLibraryLocation = null;
      this.updateToolbarUI();
    });

    // Зум
    shell.querySelector("[data-action='zoom-in']")?.addEventListener("click", () => this.viewportCtrl?.zoomBy(1.25));
    shell.querySelector("[data-action='zoom-out']")?.addEventListener("click", () => this.viewportCtrl?.zoomBy(1 / 1.25));
    shell.querySelector("[data-action='zoom-reset']")?.addEventListener("click", () => this.viewportCtrl?.resetView());
  }

  _filterLibraryList(shell) {
    const q = (shell.querySelector("[data-role='lib-search']")?.value || "").trim().toLowerCase();
    shell.querySelectorAll(".dm-lib-item").forEach((row) => {
      const isStarter = row.dataset.isStarter === "1";
      const matchFilter = this.libraryFilter !== "starters" || isStarter;
      const matchQuery = !q || row.textContent.toLowerCase().includes(q);
      row.classList.toggle("hidden", !(matchFilter && matchQuery));
    });
  }

  refreshLibraryBadges() {
    const shell = this.element?.querySelector("[data-role='map-shell']");
    if (!shell) return;
    const state = getMapState();
    const pins = state.pins.drakkenheim || [];
    shell.querySelectorAll(".dm-lib-item").forEach((row) => {
      const loc = CANONICAL_LOCATIONS.find((l) => l.id === row.dataset.locId);
      const badge = row.querySelector("[data-role='lib-placed-badge']");
      if (!loc || !badge) return;
      const exists = Boolean(findExistingCanonicalPin(pins, loc));
      badge.classList.toggle("hidden", !exists);
      row.classList.toggle("is-placed", exists);
    });
  }

  // ---------------------------------------------------------------------------
  // ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК, ИНСТРУМЕНТОВ И ПОИСКА
  // ---------------------------------------------------------------------------
  switchTab(tabId) {
    if (!MAP_TAB_MAP[tabId]) return;
    this.activeTab = tabId;
    this.openViewerPinId = null;
    this.openViewerRegionId = null;
    this.editingRegionId = null;
    this.pendingLibraryLocation = null;
    this.viewportCtrl?.cancelPolyline();
    this.viewportCtrl?.cancelRegionDraft();
    this.viewportCtrl?.clearRuler();
    this.closePinViewer();
    this.closeRegionViewer();

    if (this.activeTool === "haze" && !MAP_TAB_MAP[tabId].supportsHaze) {
      this.activeTool = "view";
    }
    if (this.activeTool === "region" && !MAP_TAB_MAP[tabId].supportsRegions) {
      this.activeTool = "view";
      this.regionResourceFilter = null;
    }
    this.syncFromState({ forceReloadImage: true });
  }

  setTool(tool) {
    if (tool === "haze" && (!game.user.isGM || !MAP_TAB_MAP[this.activeTab]?.supportsHaze)) return;
    if (tool === "region" && (!canEditRegions() || !MAP_TAB_MAP[this.activeTab]?.supportsRegions)) return;
    this.activeTool = tool;
    if (tool !== "pin") this.pendingLibraryLocation = null;
    if (tool !== "route") this.viewportCtrl?.cancelPolyline();
    if (tool !== "ruler") this.viewportCtrl?.clearRuler();
    if (tool !== "region") {
      this.viewportCtrl?.cancelRegionDraft();
      this.editingRegionId = null;
    }
    if (tool !== "view") {
      this.closePinViewer();
      this.closeRegionViewer();
    }
    this.updateToolbarUI();
    this.viewportCtrl?.renderRegions();
    this.viewportCtrl?.renderRoutes();
    this.viewportCtrl?.renderRuler();
  }

  startEditingRegion(regionId) {
    if (!MAP_TAB_MAP[this.activeTab]?.supportsRegions) return;
    const state = getMapState();
    const reg = (state.regions?.[this.activeTab] || []).find((r) => r.id === regionId);
    if (!reg) return;
    const canEdit = game.user.isGM || (reg.authorId === game.user.id && canEditRegions());
    if (!canEdit) {
      ui.notifications.warn("Изменять углы этого региона может только ГМ или его автор.");
      return;
    }
    this.activeTool = "region";
    this.regionSubTool = "edit";
    this.editingRegionId = regionId;
    this.closeRegionViewer();
    this.closePinViewer();
    this.updateToolbarUI();
    this.viewportCtrl?.renderRegions();
  }

  stopEditingRegion() {
    this.editingRegionId = null;
    this.updateToolbarUI();
    this.viewportCtrl?.renderRegions();
  }

  updatePolylineControls(active) {
    const el = this.element?.querySelector("[data-role='poly-actions']");
    el?.classList.toggle("hidden", !active);
  }

  updateRegionDraftControls(active, count = 0) {
    const el = this.element?.querySelector("[data-role='region-draft-actions']");
    el?.classList.toggle("hidden", !active);
    const lbl = this.element?.querySelector("[data-role='region-draft-count']");
    if (lbl) lbl.textContent = `Углов: ${count}`;
  }

  toggleSearchPanel(force = null) {
    const shell = this.element?.querySelector("[data-role='map-shell']");
    if (!shell) return;
    const panel = shell.querySelector("[data-role='search-panel']");
    if (!panel) return;
    this.searchOpen = force !== null ? Boolean(force) : !this.searchOpen;
    panel.classList.toggle("hidden", !this.searchOpen);
    shell.querySelector("[data-role='btn-search']")?.classList.toggle("is-active", this.searchOpen);
    if (this.searchOpen) {
      this.refreshSearchResults();
      const inp = shell.querySelector("[data-role='search-input']");
      inp?.focus();
    }
  }

  refreshSearchResults() {
    const shell = this.element?.querySelector("[data-role='map-shell']");
    const listEl = shell?.querySelector("[data-role='search-results']");
    if (!listEl) return;

    const state = getMapState();
    const isGM = game.user.isGM;
    const tabMeta = MAP_TAB_MAP[this.activeTab];
    const q = (this.searchQuery || "").trim().toLowerCase();
    const resFilter = tabMeta?.supportsRegions ? this.regionResourceFilter : null;

    const items = [];

    // 1) Регионы (на Драккенхейме)
    if (tabMeta?.supportsRegions) {
      const regions = (state.regions?.[this.activeTab] || []).filter((r) => isGM || !r.hidden);
      for (const reg of regions) {
        if (resFilter && !(reg.resources || []).includes(resFilter)) continue;
        const resNames = [
          ...(reg.resources || []).map((id) => REGION_RESOURCE_MAP[id]?.label || ""),
          ...(reg.customResources || [])
        ].join(" ");
        const hay = `${reg.name} ${reg.zone} ${reg.publicNotes} ${isGM ? reg.gmNotes : ""} ${resNames}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        const statusObj = REGION_STATUS_MAP[reg.status] || REGION_STATUS_MAP.unexplored;
        const col = getRegionDisplayColor(reg, this.regionColorMode);
        items.push({
          kind: "region",
          id: reg.id,
          title: reg.name,
          sub: `${statusObj.label}${reg.zone ? ` • ${reg.zone}` : ""}`,
          color: col,
          icon: "fa-solid fa-draw-polygon",
          hidden: reg.hidden,
          center: polygonVisualCenter(reg.points)
        });
      }
    }

    // 2) Пины текущей вкладки (если активен фильтр ресурсов регионов и строка поиска пуста, показываем сначала регионы)
    if (!resFilter || q) {
      const pins = (state.pins?.[this.activeTab] || []).filter((p) => isGM || !p.hidden);
      for (const pin of pins) {
        const hay = `${pin.title} ${pin.publicNotes} ${isGM ? pin.gmNotes : ""}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        items.push({
          kind: "pin",
          id: pin.id,
          title: pin.title,
          sub: pin.authorName ? `Пин • ${pin.authorName}` : "Пин",
          color: PIN_COLOR_MAP[pin.color]?.hex || "#d4a24c",
          icon: PIN_ICON_MAP[pin.icon]?.icon || "fa-solid fa-map-pin",
          hidden: pin.hidden,
          center: { x: pin.x, y: pin.y }
        });
      }
    }

    if (!items.length) {
      listEl.innerHTML = `<div class="dm-search-empty">Ничего не найдено на текущей карте.</div>`;
      return;
    }

    listEl.innerHTML = items.slice(0, 36).map((it) => `
      <button type="button" class="dm-search-row" data-sr-kind="${it.kind}" data-sr-id="${it.id}">
        <span class="dm-sr-ico" style="color:${it.color};"><i class="${it.icon}"></i></span>
        <span class="dm-sr-meta">
          <span class="dm-sr-title">${escapeHtml(it.title)}${it.hidden ? ` <i class="fa-solid fa-eye-slash dm-sr-hidden"></i>` : ""}</span>
          <span class="dm-sr-sub">${escapeHtml(it.sub)}</span>
        </span>
        <i class="fa-solid fa-location-crosshairs dm-sr-go"></i>
      </button>
    `).join("");

    listEl.querySelectorAll(".dm-search-row").forEach((btn) => {
      const hit = items.find((x) => x.kind === btn.dataset.srKind && x.id === btn.dataset.srId);
      if (!hit) return;
      btn.addEventListener("click", () => {
        this.toggleSearchPanel(false);
        this.viewportCtrl?.flyTo(hit.center.x, hit.center.y, hit.kind === "region" ? 1.35 : 1.75);
        if (hit.kind === "region") {
          this.layers.regions = true;
          const chk = shell.querySelector("[data-layer='regions']");
          if (chk) chk.checked = true;
          this.viewportCtrl?.renderRegions();
          this.openRegionViewer(hit.id);
        } else {
          this.layers.pins = true;
          const chk = shell.querySelector("[data-layer='pins']");
          if (chk) chk.checked = true;
          this.viewportCtrl?.renderPins();
          this.openPinViewer(hit.id);
        }
      });
    });
  }

  updateToolbarUI() {
    const shell = this.element?.querySelector("[data-role='map-shell']");
    if (!shell) return;
    const tabMeta = MAP_TAB_MAP[this.activeTab];

    shell.querySelectorAll("[data-action='switch-tab']").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tab === this.activeTab);
    });

    shell.querySelector("[data-role='time-wrap']")?.classList.toggle("hidden", !tabMeta.supportsNight);
    shell.querySelector("[data-role='layer-haze-wrap']")?.classList.toggle("hidden", !tabMeta.supportsHaze);
    shell.querySelector("[data-role='layer-regions-wrap']")?.classList.toggle("hidden", !tabMeta.supportsRegions);
    shell.querySelector("[data-role='btn-tool-haze']")?.classList.toggle("hidden", !tabMeta.supportsHaze);
    shell.querySelector("[data-role='btn-tool-region']")?.classList.toggle("hidden", !tabMeta.supportsRegions);
    shell.querySelector("[data-role='haze-legend']")?.classList.toggle("is-no-haze", !tabMeta.supportsHaze);
    shell.querySelector("[data-role='search-regions-controls']")?.classList.toggle("hidden", !tabMeta.supportsRegions);

    shell.querySelectorAll("[data-tool]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tool === this.activeTool);
    });

    shell.querySelector("[data-role='subbar-region']")?.classList.toggle("hidden", this.activeTool !== "region" || !tabMeta.supportsRegions);
    shell.querySelector("[data-role='subbar-ruler']")?.classList.toggle("hidden", this.activeTool !== "ruler");
    shell.querySelector("[data-role='subbar-route']")?.classList.toggle("hidden", this.activeTool !== "route");
    shell.querySelector("[data-role='subbar-haze']")?.classList.toggle("hidden", this.activeTool !== "haze");

    const vp = shell.querySelector("[data-role='viewport']");
    if (vp) vp.dataset.tool = this.activeTool;

    // Подпанель регионов
    shell.querySelectorAll("[data-region-tool]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.regionTool === this.regionSubTool);
    });
    shell.querySelectorAll("[data-region-color-mode]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.regionColorMode === this.regionColorMode);
    });
    shell.querySelector("[data-role='region-edit-actions']")?.classList.toggle("hidden", !this.editingRegionId);

    // Фильтр ресурсов в поиске + видимый индикатор активного фильтра при закрытом поиске
    shell.querySelectorAll("[data-filter-resource]").forEach((b) => {
      const val = b.dataset.filterResource || null;
      b.classList.toggle("is-active", val === this.regionResourceFilter);
    });
    const filterPill = shell.querySelector("[data-role='active-filter-pill']");
    const filterPillLabel = shell.querySelector("[data-role='active-filter-label']");
    const activeResObj = (tabMeta.supportsRegions && this.regionResourceFilter)
      ? REGION_RESOURCE_MAP[this.regionResourceFilter]
      : null;
    if (filterPill && filterPillLabel) {
      filterPill.classList.toggle("hidden", !activeResObj);
      if (activeResObj) {
        filterPill.style.setProperty("--res-color", activeResObj.hex);
        filterPillLabel.innerHTML = `<i class="${activeResObj.icon}"></i> Фильтр: ${escapeHtml(activeResObj.short)}`;
      }
    }

    // Подпанель линейки
    shell.querySelectorAll("[data-ruler-pace]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.rulerPace === this.rulerPace);
    });
    shell.querySelectorAll("[data-ruler-unit]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.rulerUnit === this.rulerUnit);
    });

    // Подпанель маршрутов
    shell.querySelectorAll("[data-route-tool]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.routeTool === this.routeSubTool);
    });
    shell.querySelectorAll("[data-route-color]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.routeColor === this.routeColor);
    });
    shell.querySelectorAll("[data-route-width]").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.routeWidth) === this.routeWidth);
    });

    // Подпанель Дымки
    shell.querySelectorAll("[data-haze-brush]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.hazeBrush === this.hazeBrush);
    });

    // Баннер постановки канонической локации
    const banner = shell.querySelector("[data-role='place-banner']");
    const bannerText = shell.querySelector("[data-role='place-banner-text']");
    if (banner && bannerText) {
      if (this.pendingLibraryLocation) {
        banner.classList.remove("hidden");
        bannerText.innerHTML = `Кликните по карте, чтобы разместить <strong>${escapeHtml(this.pendingLibraryLocation.name)}</strong> (ставится скрытым пином)`;
      } else {
        banner.classList.add("hidden");
      }
    }
  }

  // ---------------------------------------------------------------------------
  // СИНХРОНИЗАЦИЯ UI ИЗ СОСТОЯНИЯ
  // ---------------------------------------------------------------------------
  syncFromState({ forceReloadImage = false } = {}) {
    if (!this.rendered || !this.element) return;
    const shell = this.element.querySelector("[data-role='map-shell']");
    if (!shell) return;

    const state = getMapState();
    const tabMeta = MAP_TAB_MAP[this.activeTab];

    shell.querySelectorAll("[data-action='set-time']").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.time === state.activeTime);
    });
    const timeBadge = shell.querySelector("[data-role='time-badge']");
    if (timeBadge) {
      const isNight = state.activeTime === "night";
      timeBadge.classList.toggle("is-night", isNight);
      timeBadge.innerHTML = isNight
        ? `<i class="fa-solid fa-moon"></i> <span>Ночной рейд</span>`
        : `<i class="fa-solid fa-sun"></i> <span>День</span>`;
    }

    // Масштаб линейки в поле ГМа
    const scaleInp = shell.querySelector("[data-role='ruler-scale-input']");
    if (scaleInp && document.activeElement !== scaleInp) {
      scaleInp.value = state.scales?.[this.activeTab] ?? DEFAULT_MAP_SCALES[this.activeTab] ?? 2.5;
    }

    // Маркер Отряда (ГМ)
    const party = state.party[this.activeTab];
    const btnPlaced = shell.querySelector("[data-role='btn-party-placed']");
    const btnVis = shell.querySelector("[data-role='btn-party-vis']");
    if (btnPlaced && party) {
      btnPlaced.classList.toggle("is-active", party.placed);
    }
    if (btnVis && party) {
      btnVis.classList.toggle("is-hidden-state", !party.visibleToPlayers);
      btnVis.innerHTML = party.visibleToPlayers
        ? `<i class="fa-solid fa-eye"></i>`
        : `<i class="fa-solid fa-eye-slash"></i>`;
      btnVis.title = party.visibleToPlayers
        ? "Позиция отряда видна игрокам (нажмите, чтобы скрыть)"
        : "Позиция отряда скрыта от игроков (нажмите, чтобы показать)";
    }

    const phPath = shell.querySelector("[data-role='placeholder-path']");
    if (phPath) {
      const info = getImageForTab(this.activeTab, tabMeta.supportsNight ? state.activeTime : "day");
      phPath.textContent = info.primary || "(путь не указан)";
    }

    this.updateToolbarUI();
    this.viewportCtrl?.loadCurrentImage(forceReloadImage);
    this.viewportCtrl?.renderAllLayers();

    if (this.openViewerPinId) this.openPinViewer(this.openViewerPinId);
    if (this.openViewerRegionId) this.openRegionViewer(this.openViewerRegionId);
    if (this.searchOpen) this.refreshSearchResults();
    if (game.user.isGM) this.refreshLibraryBadges();
  }

  // ---------------------------------------------------------------------------
  // КАРТОЧКА ПРОСМОТРА ПИНА
  // ---------------------------------------------------------------------------
  openPinViewer(pinId) {
    this.closeRegionViewer();
    const card = this.element?.querySelector("[data-role='pin-card']");
    if (!card) return;
    const state = getMapState();
    const pin = (state.pins[this.activeTab] || []).find((p) => p.id === pinId);
    if (!pin || (pin.hidden && !game.user.isGM)) {
      this.closePinViewer();
      return;
    }

    this.openViewerPinId = pin.id;
    const isGM = game.user.isGM;
    const isOwner = pin.authorId === game.user.id;
    const canEdit = isGM || isOwner || canEditSharedNotes();
    const canDelete = isGM || isOwner;
    const colorHex = PIN_COLOR_MAP[pin.color]?.hex || "#d4a24c";
    const iconCls = PIN_ICON_MAP[pin.icon]?.icon || "fa-solid fa-star";

    const fmtNotes = (txt) => escapeHtml(txt || "").replace(/\n/g, "<br>");

    card.classList.remove("hidden");
    card.style.setProperty("--pin-color", colorHex);
    card.innerHTML = `
      <div class="dm-pc-head">
        <span class="dm-pc-icon"><i class="${iconCls}"></i></span>
        <div class="dm-pc-titles">
          <div class="dm-pc-name">${escapeHtml(pin.title)}</div>
          <div class="dm-pc-author">
            Отметил: ${escapeHtml(pin.authorName || "Неизвестно")}
            ${pin.hidden ? `<span class="dm-pc-hidden-tag"><i class="fa-solid fa-eye-slash"></i> Скрыто от игроков</span>` : ""}
          </div>
        </div>
        <button type="button" class="dm-icon-btn" data-pc-action="close" title="Закрыть"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="dm-pc-body">
        ${pin.publicNotes
          ? `<div class="dm-pc-notes">${fmtNotes(pin.publicNotes)}</div>`
          : `<div class="dm-muted">Заметок пока нет.</div>`}

        ${(isGM && pin.gmNotes) ? `
          <div class="dm-pc-secret">
            <div class="dm-pc-secret-head"><i class="fa-solid fa-user-secret"></i> Секретные заметки ГМа</div>
            <div>${fmtNotes(pin.gmNotes)}</div>
          </div>` : ""}
      </div>

      <div class="dm-pc-foot">
        ${isGM ? `
          <button type="button" class="dm-btn ${pin.hidden ? "btn-ok" : "btn-subtle"}" data-pc-action="toggle-vis">
            <i class="fa-solid ${pin.hidden ? "fa-eye" : "fa-eye-slash"}"></i>
            ${pin.hidden ? "Открыть игрокам" : "Скрыть"}
          </button>` : ""}
        ${canEdit ? `
          <button type="button" class="dm-btn btn-gold" data-pc-action="edit">
            <i class="fa-solid fa-pen"></i> ${(!isGM && !isOwner) ? "Дописать заметки" : "Изменить"}
          </button>` : ""}
        ${canDelete ? `
          <button type="button" class="dm-btn btn-danger" data-pc-action="delete" title="Удалить метку">
            <i class="fa-solid fa-trash"></i>
          </button>` : ""}
      </div>
    `;

    card.querySelector("[data-pc-action='close']")?.addEventListener("click", () => this.closePinViewer());
    card.querySelector("[data-pc-action='toggle-vis']")?.addEventListener("click", async () => {
      await dispatchMapAction("togglePinVisibility", { tabId: this.activeTab, pinId: pin.id });
    });
    card.querySelector("[data-pc-action='edit']")?.addEventListener("click", () => {
      this.openPinEditor(pin);
    });
    card.querySelector("[data-pc-action='delete']")?.addEventListener("click", async () => {
      const ok = await confirmDialog("Удалить метку", `<p>Удалить метку <strong>${escapeHtml(pin.title)}</strong> с карты?</p>`);
      if (ok) {
        this.closePinViewer();
        await dispatchMapAction("deletePin", { tabId: this.activeTab, pinId: pin.id });
      }
    });
  }

  closePinViewer() {
    this.openViewerPinId = null;
    this.element?.querySelector("[data-role='pin-card']")?.classList.add("hidden");
  }

  openPinEditor(pinOrCoords) {
    new PinDialogApp({
      tabId: this.activeTab,
      pin: pinOrCoords
    }).render({ force: true });
  }

  // ---------------------------------------------------------------------------
  // КАРТОЧКА ПРОСМОТРА РЕГИОНА (v2.0)
  // ---------------------------------------------------------------------------
  openRegionViewer(regionId) {
    this.closePinViewer();
    const card = this.element?.querySelector("[data-role='region-card']");
    if (!card) return;
    const state = getMapState();
    const reg = (state.regions?.[this.activeTab] || []).find((r) => r.id === regionId);
    if (!reg || (reg.hidden && !game.user.isGM)) {
      this.closeRegionViewer();
      return;
    }

    this.openViewerRegionId = reg.id;
    const isGM = game.user.isGM;
    const isOwner = reg.authorId === game.user.id && canEditRegions();
    const canEditCore = isGM || isOwner;
    const canEdit = canEditCore || (!reg.hidden && canEditSharedNotes());
    const statusObj = REGION_STATUS_MAP[reg.status] || REGION_STATUS_MAP.unexplored;
    const factionObj = REGION_FACTION_MAP[reg.faction] || REGION_FACTION_MAP.none;
    const hazeObj = REGION_HAZE_MAP[reg.hazeLevel] || REGION_HAZE_MAP.normal;
    const accentHex = getRegionDisplayColor(reg, this.regionColorMode);

    const fmtNotes = (txt) => escapeHtml(txt || "").replace(/\n/g, "<br>");

    const resBadges = [
      ...(reg.resources || []).map((id) => REGION_RESOURCE_MAP[id]).filter(Boolean).map((res) => `
        <span class="dm-rc-res-chip" style="--res-color:${res.hex};">
          <i class="${res.icon}"></i> ${escapeHtml(res.short)}
        </span>`),
      ...(reg.customResources || []).map((txt) => `
        <span class="dm-rc-res-chip is-custom" style="--res-color:#f0cb7d;">
          <i class="fa-solid fa-tag"></i> ${escapeHtml(txt)}
        </span>`)
    ].join("");

    card.classList.remove("hidden");
    card.style.setProperty("--reg-color", accentHex);
    card.innerHTML = `
      <div class="dm-pc-head">
        <span class="dm-pc-icon dm-rc-icon"><i class="fa-solid fa-draw-polygon"></i></span>
        <div class="dm-pc-titles">
          <div class="dm-pc-name">${escapeHtml(reg.name)}</div>
          <div class="dm-pc-author">
            ${escapeHtml(reg.zone || "Регион Драккенхейма")}
            ${reg.hidden ? `<span class="dm-pc-hidden-tag"><i class="fa-solid fa-eye-slash"></i> Скрыто</span>` : ""}
          </div>
        </div>
        <button type="button" class="dm-icon-btn" data-rc-action="close" title="Закрыть"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="dm-rc-pills">
        <span class="dm-rc-pill" style="--pill-col:${statusObj.hex};"><i class="${statusObj.icon}"></i> ${escapeHtml(statusObj.label)}</span>
        <span class="dm-rc-pill" style="--pill-col:${factionObj.hex};"><i class="${factionObj.icon}"></i> ${escapeHtml(factionObj.label)}</span>
        <span class="dm-rc-pill" style="--pill-col:${hazeObj.hex};"><i class="${hazeObj.icon}"></i> ${escapeHtml(hazeObj.label)}</span>
      </div>

      <div class="dm-pc-body">
        ${resBadges
          ? `<div class="dm-rc-res-wrap"><div class="dm-rc-subhead">Ресурсы и добыча</div><div class="dm-rc-res-list">${resBadges}</div></div>`
          : ""}

        ${reg.publicNotes
          ? `<div class="dm-pc-notes">${fmtNotes(reg.publicNotes)}</div>`
          : `<div class="dm-muted">Разведданных по этому району пока нет.</div>`}

        ${(isGM && reg.gmNotes) ? `
          <div class="dm-pc-secret">
            <div class="dm-pc-secret-head"><i class="fa-solid fa-user-secret"></i> Секретные заметки ГМа</div>
            <div>${fmtNotes(reg.gmNotes)}</div>
          </div>` : ""}
      </div>

      <div class="dm-pc-foot">
        ${isGM ? `
          <button type="button" class="dm-btn ${reg.hidden ? "btn-ok" : "btn-subtle"}" data-rc-action="toggle-vis" title="${reg.hidden ? "Открыть регион игрокам" : "Скрыть регион от игроков"}">
            <i class="fa-solid ${reg.hidden ? "fa-eye" : "fa-eye-slash"}"></i>
            ${reg.hidden ? "Открыть" : "Скрыть"}
          </button>` : ""}
        ${canEditCore ? `
          <button type="button" class="dm-btn btn-octarine" data-rc-action="edit-poly" title="Двигать и добавлять углы полигона прямо на карте">
            <i class="fa-solid fa-vector-square"></i> Контур
          </button>` : ""}
        ${canEdit ? `
          <button type="button" class="dm-btn btn-gold" data-rc-action="edit">
            <i class="fa-solid fa-pen"></i> ${!canEditCore ? "Заметки" : "Изменить"}
          </button>` : ""}
        ${canEditCore ? `
          <button type="button" class="dm-btn btn-danger" data-rc-action="delete" title="Удалить регион">
            <i class="fa-solid fa-trash"></i>
          </button>` : ""}
      </div>
    `;

    card.querySelector("[data-rc-action='close']")?.addEventListener("click", () => this.closeRegionViewer());
    card.querySelector("[data-rc-action='toggle-vis']")?.addEventListener("click", async () => {
      await dispatchMapAction("toggleRegionVisibility", { tabId: this.activeTab, regionId: reg.id });
    });
    card.querySelector("[data-rc-action='edit-poly']")?.addEventListener("click", () => {
      this.startEditingRegion(reg.id);
    });
    card.querySelector("[data-rc-action='edit']")?.addEventListener("click", () => {
      this.openRegionEditor(reg);
    });
    card.querySelector("[data-rc-action='delete']")?.addEventListener("click", async () => {
      const ok = await confirmDialog("Удалить регион", `<p>Удалить регион <strong>${escapeHtml(reg.name)}</strong> с карты Драккенхейма?</p>`);
      if (ok) {
        this.closeRegionViewer();
        await dispatchMapAction("deleteRegion", { tabId: this.activeTab, regionId: reg.id });
      }
    });

    this.viewportCtrl?.renderRegions();
  }

  closeRegionViewer() {
    const had = Boolean(this.openViewerRegionId);
    this.openViewerRegionId = null;
    this.element?.querySelector("[data-role='region-card']")?.classList.add("hidden");
    if (had) this.viewportCtrl?.renderRegions();
  }

  openRegionEditor(regionOrDraft) {
    new RegionDialogApp({
      tabId: this.activeTab,
      region: regionOrDraft
    }).render({ force: true });
  }
}

// =============================================================================
// 2. ДИАЛОГ СОЗДАНИЯ / РЕДАКТИРОВАНИЯ ПИНА
// =============================================================================

export class PinDialogApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "drakkenheim-map-pin-dialog",
    classes: ["drakkenheim-map", "dm-dialog-app"],
    window: {
      title: "Метка на тактической карте",
      icon: "fa-solid fa-map-pin",
      resizable: false
    },
    position: {
      width: 460,
      height: "auto"
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/pin-dialog.hbs`
    }
  };

  constructor({ tabId, pin = {} } = {}) {
    super();
    this.tabId = tabId;
    this.isNew = !pin.id;
    this.pin = {
      id: pin.id || "",
      canonicalId: pin.canonicalId || undefined,
      x: pin.x ?? 0.5,
      y: pin.y ?? 0.5,
      title: pin.title || "",
      icon: pin.icon || "star",
      color: pin.color || "gold",
      publicNotes: pin.publicNotes || "",
      gmNotes: pin.gmNotes || "",
      hidden: pin.id ? Boolean(pin.hidden) : Boolean(game.user.isGM),
      authorId: pin.authorId || game.user.id
    };
  }

  async _prepareContext() {
    const isGM = game.user.isGM;
    const isOwner = this.isNew || this.pin.authorId === game.user.id;
    return {
      isGM,
      canEditCore: isGM || isOwner,
      pin: this.pin,
      defaultAnnounce: Boolean(game.settings.get(MODULE_ID, "announceRevealedPins")),
      icons: PIN_ICONS.map((i) => ({ ...i, selected: i.id === this.pin.icon })),
      colors: PIN_COLORS.map((c) => ({ ...c, selected: c.id === this.pin.color }))
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;

    el.querySelectorAll("[data-pick-icon]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pin.icon = btn.dataset.pickIcon;
        el.querySelectorAll("[data-pick-icon]").forEach((b) => b.classList.toggle("is-active", b === btn));
      });
    });

    el.querySelectorAll("[data-pick-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pin.color = btn.dataset.pickColor;
        el.querySelectorAll("[data-pick-color]").forEach((b) => b.classList.toggle("is-active", b === btn));
      });
    });

    el.querySelector("[data-action='cancel']")?.addEventListener("click", () => this.close());

    el.querySelector("[data-action='save']")?.addEventListener("click", async () => {
      const titleInput = el.querySelector("[name='title']");
      const title = titleInput ? titleInput.value.trim() : this.pin.title;
      if (!title) {
        ui.notifications.warn("Введите название метки.");
        titleInput?.focus();
        return;
      }

      const payload = {
        tabId: this.tabId,
        announce: Boolean(el.querySelector("[name='announce']")?.checked),
        pin: {
          ...this.pin,
          title,
          publicNotes: el.querySelector("[name='publicNotes']")?.value || "",
          gmNotes: game.user.isGM ? (el.querySelector("[name='gmNotes']")?.value || "") : this.pin.gmNotes,
          hidden: game.user.isGM ? Boolean(el.querySelector("[name='hidden']")?.checked) : false
        }
      };

      const res = await dispatchMapAction("upsertPin", payload);
      if (res.ok) this.close();
    });
  }
}

// =============================================================================
// 3. ДИАЛОГ СОЗДАНИЯ / РЕДАКТИРОВАНИЯ РЕГИОНА (v2.0)
// =============================================================================

export class RegionDialogApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "drakkenheim-map-region-dialog",
    classes: ["drakkenheim-map", "dm-dialog-app"],
    window: {
      title: "Регион на карте Драккенхейма",
      icon: "fa-solid fa-draw-polygon",
      resizable: false
    },
    position: {
      width: 540,
      height: "auto"
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/region-dialog.hbs`
    }
  };

  constructor({ tabId = "drakkenheim", region = {} } = {}) {
    super();
    this.tabId = tabId;
    this.isNew = !region.id;
    this.region = {
      id: region.id || "",
      presetId: region.presetId || null,
      name: region.name || "",
      zone: region.zone || "Внешний город",
      points: Array.isArray(region.points) ? region.points : [],
      status: region.status || "explored",
      faction: region.faction || "none",
      hazeLevel: region.hazeLevel || "normal",
      color: region.color || "#c99a4a",
      fillStyle: REGION_FILL_STYLE_MAP[region.fillStyle] ? region.fillStyle : "solid",
      fillOpacity: Number.isFinite(Number(region.fillOpacity)) ? Number(region.fillOpacity) : 0.22,
      resources: new Set(Array.isArray(region.resources) ? region.resources : []),
      customResources: Array.isArray(region.customResources) ? region.customResources : [],
      publicNotes: region.publicNotes || "",
      gmNotes: region.gmNotes || "",
      hidden: region.id ? Boolean(region.hidden) : false,
      authorId: region.authorId || game.user.id
    };
  }

  async _prepareContext() {
    const isGM = game.user.isGM;
    const isOwner = this.isNew || (this.region.authorId === game.user.id && canEditRegions());
    const opacityPercent = Math.round((this.region.fillOpacity || 0.22) * 100);
    return {
      isGM,
      canEditCore: isGM || isOwner,
      region: this.region,
      opacityPercent,
      customResourcesText: this.region.customResources.join(", "),
      defaultAnnounce: Boolean(game.settings.get(MODULE_ID, "announceRevealedPins")),
      statuses: REGION_STATUSES.map((s) => ({ ...s, selected: s.id === this.region.status })),
      factions: REGION_FACTIONS.map((f) => ({ ...f, selected: f.id === this.region.faction })),
      hazeLevels: REGION_HAZE_LEVELS.map((h) => ({ ...h, selected: h.id === this.region.hazeLevel })),
      fillStyles: REGION_FILL_STYLES.map((f) => ({ ...f, selected: f.id === this.region.fillStyle })),
      colors: REGION_COLORS.map((c) => ({ ...c, selected: c.hex.toLowerCase() === this.region.color.toLowerCase() })),
      resources: REGION_RESOURCES.map((r) => ({ ...r, selected: this.region.resources.has(r.id) }))
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;

    el.querySelectorAll("[data-pick-fill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.region.fillStyle = btn.dataset.pickFill;
        el.querySelectorAll("[data-pick-fill]").forEach((b) => b.classList.toggle("is-active", b === btn));
      });
    });

    const opacitySlider = el.querySelector("[name='fillOpacity']");
    const opacityLbl = el.querySelector("[data-role='opacity-label']");
    opacitySlider?.addEventListener("input", () => {
      const pct = Number(opacitySlider.value) || 22;
      this.region.fillOpacity = pct / 100;
      if (opacityLbl) opacityLbl.textContent = `${pct}%`;
    });

    const nativeColor = el.querySelector("[name='customColor']");
    el.querySelectorAll("[data-pick-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.region.color = btn.dataset.pickColor;
        if (nativeColor) nativeColor.value = this.region.color;
        el.querySelectorAll("[data-pick-color]").forEach((b) => b.classList.toggle("is-active", b === btn));
      });
    });
    nativeColor?.addEventListener("input", () => {
      this.region.color = nativeColor.value;
      el.querySelectorAll("[data-pick-color]").forEach((b) => b.classList.toggle("is-active", b.dataset.pickColor.toLowerCase() === nativeColor.value.toLowerCase()));
    });

    el.querySelectorAll("[data-toggle-resource]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.toggleResource;
        if (this.region.resources.has(id)) {
          this.region.resources.delete(id);
          btn.classList.remove("is-active");
        } else {
          this.region.resources.add(id);
          btn.classList.add("is-active");
        }
      });
    });

    el.querySelector("[data-action='cancel']")?.addEventListener("click", () => this.close());

    el.querySelector("[data-action='save']")?.addEventListener("click", async () => {
      const nameInput = el.querySelector("[name='name']");
      const name = nameInput ? nameInput.value.trim() : this.region.name;
      if (!name) {
        ui.notifications.warn("Введите название региона.");
        nameInput?.focus();
        return;
      }

      const payload = {
        tabId: this.tabId,
        announce: Boolean(el.querySelector("[name='announce']")?.checked),
        region: {
          id: this.region.id,
          presetId: this.region.presetId,
          points: this.region.points,
          name,
          zone: el.querySelector("[name='zone']")?.value ?? this.region.zone,
          status: el.querySelector("[name='status']")?.value ?? this.region.status,
          faction: el.querySelector("[name='faction']")?.value ?? this.region.faction,
          hazeLevel: el.querySelector("[name='hazeLevel']")?.value ?? this.region.hazeLevel,
          color: this.region.color,
          fillStyle: this.region.fillStyle,
          fillOpacity: this.region.fillOpacity,
          resources: [...this.region.resources],
          customResources: el.querySelector("[name='customResources']")?.value ?? this.region.customResources,
          publicNotes: el.querySelector("[name='publicNotes']")?.value ?? "",
          gmNotes: game.user.isGM ? (el.querySelector("[name='gmNotes']")?.value ?? "") : this.region.gmNotes,
          hidden: game.user.isGM ? Boolean(el.querySelector("[name='hidden']")?.checked) : false
        }
      };

      const res = await dispatchMapAction("upsertRegion", payload);
      if (res.ok) this.close();
    });
  }
}

// =============================================================================
// 4. НАСТРОЙКА ИЗОБРАЖЕНИЙ КАРТ
// =============================================================================

export class MapImagesConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "drakkenheim-map-images-config",
    classes: ["drakkenheim-map", "dm-dialog-app"],
    window: {
      title: "Настройка изображений тактической карты",
      icon: "fa-solid fa-image",
      resizable: false
    },
    position: {
      width: 580,
      height: "auto"
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/images-config.hbs`
    }
  };

  async _prepareContext() {
    const p = getMapImagePaths();
    return {
      fields: [
        {
          key: "mapDrakkenheimDay",
          label: "Драккенхейм — Дневная карта",
          value: p.drakkenheimDay,
          placeholder: "modules/drakkenheim-map/assets/drakkenheim.webp",
          hint: "Основная карта города Драккенхейм."
        },
        {
          key: "mapDrakkenheimNight",
          label: "Драккенхейм — Ночная карта (опционально)",
          value: p.drakkenheimNight,
          placeholder: "modules/drakkenheim-map/assets/drakkenheim-night.webp",
          hint: "Если оставить пустым — автоматически применяется атмосферный ночной фильтр поверх дневной карты."
        },
        {
          key: "mapEmberwood",
          label: "Деревня Эмбервуд",
          value: p.emberwood,
          placeholder: "modules/drakkenheim-map/assets/emberwood.webp",
          hint: "Карта социального хаба и стоянок фракций."
        },
        {
          key: "mapOutskirts",
          label: "Окрестности",
          value: p.outskirts,
          placeholder: "modules/drakkenheim-map/assets/outskirts.webp",
          hint: "Региональная карта вокруг Драккенхейма."
        }
      ]
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;

    el.querySelectorAll("[data-action='browse']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.target;
        const input = el.querySelector(`[name='${key}']`);
        const row = btn.closest(".dm-img-row");
        const img = row?.querySelector(".dm-img-thumb img");
        openFoundryImagePicker(input?.value || "", (picked) => {
          if (input) input.value = picked;
          if (img) {
            img.style.opacity = "1";
            img.src = picked;
          }
        });
      });
    });

    el.querySelector("[data-action='cancel']")?.addEventListener("click", () => this.close());

    el.querySelector("[data-action='save']")?.addEventListener("click", async () => {
      if (!game.user.isGM) return;
      for (const key of ["mapDrakkenheimDay", "mapDrakkenheimNight", "mapEmberwood", "mapOutskirts"]) {
        const val = el.querySelector(`[name='${key}']`)?.value?.trim() || "";
        await game.settings.set(MODULE_ID, key, val);
      }
      ui.notifications.info("Пути к изображениям карт сохранены!");
      this.close();
    });
  }
}

// =============================================================================
// 5. ЭКСПОРТ / ИМПОРТ ДАННЫХ КАРТЫ (JSON БЭКАП, v1 И v2)
// =============================================================================

export class MapBackupConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "drakkenheim-map-backup-config",
    classes: ["drakkenheim-map", "dm-dialog-app"],
    window: {
      title: "Экспорт / Импорт данных карты (JSON)",
      icon: "fa-solid fa-file-code",
      resizable: true
    },
    position: {
      width: 600,
      height: "auto"
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/backup-config.hbs`
    }
  };

  async _prepareContext() {
    return {
      jsonPretty: JSON.stringify(getMapState(), null, 2)
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const el = this.element;
    const ta = el.querySelector("[name='jsonText']");

    el.querySelector("[data-action='download']")?.addEventListener("click", () => {
      const blob = new Blob([ta.value], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `drakkenheim-map-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    el.querySelector("[data-action='copy']")?.addEventListener("click", async () => {
      await navigator.clipboard.writeText(ta.value);
      ui.notifications.info("JSON карты скопирован в буфер обмена.");
    });

    el.querySelector("[data-action='upload']")?.addEventListener("change", async (e) => {
      const f = e.currentTarget.files?.[0];
      if (!f) return;
      ta.value = await f.text();
      ui.notifications.info("Файл загружен. Нажмите «Импортировать» для применения.");
    });

    el.querySelector("[data-action='import']")?.addEventListener("click", async () => {
      const res = await dispatchMapAction("importState", { jsonText: ta.value });
      if (res.ok) this.close();
    });

    el.querySelector("[data-action='reset']")?.addEventListener("click", async () => {
      const ok = await confirmDialog("Сбросить данные карты", "<p><strong>Внимание!</strong> Все пины, регионы, маршруты, маски Дымки и позиции отряда будут удалены. Продолжить?</p>");
      if (ok) {
        const res = await dispatchMapAction("resetState", {});
        if (res.ok) this.render({ force: false });
      }
    });

    el.querySelector("[data-action='cancel']")?.addEventListener("click", () => this.close());
  }
}
