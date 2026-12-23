/**
 * Drakkenheim Tactical Map — HandlebarsApplicationMixin(ApplicationV2) окна:
 * 1) DrakkenheimMapApp — главное окно карты-планшета (с анимацией развёртывания свитка)
 * 2) PinDialogApp — создание / редактирование пинов (с двойными заметками ГМа)
 * 3) MapImagesConfigApp — настройка 4 изображений карт через Foundry FilePicker
 * 4) MapBackupConfigApp — экспорт / импорт данных карты в JSON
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
  CANONICAL_LOCATIONS
} from "./constants.mjs";

import {
  escapeHtml,
  getMapState,
  getMapImagePaths,
  getImageForTab,
  canPlacePins,
  canEditSharedNotes,
  canDrawRoutes,
  dispatchMapAction
} from "./state-manager.mjs";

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
    this.activeTool = "view";        // view | pin | route | haze
    this.routeSubTool = "freehand";  // freehand | polyline | erase
    this.routeColor = ROUTE_COLORS[0].hex;
    this.routeWidth = 4.0;
    this.hazeBrush = "normal";       // normal | deep | erase
    this.hazeRadius = 0.045;         // нормализованный радиус (0.015 .. 0.14)
    this.layers = {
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
    const canonicalLocations = CANONICAL_LOCATIONS.map((loc) => ({
      ...loc,
      iconCls: PIN_ICON_MAP[loc.icon]?.icon || "fa-solid fa-star",
      colorHex: PIN_COLOR_MAP[loc.color]?.hex || "#d4a24c"
    }));

    return {
      isGM: game.user.isGM,
      canPlacePins: canPlacePins(),
      canDrawRoutes: canDrawRoutes(),
      tabs,
      routeColors: ROUTE_COLORS,
      routeWidths,
      canonicalLocations
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);

    // Анимация развёртывания свитка при первом открытии окна
    if (!this._didUnfurl && this.element) {
      this._didUnfurl = true;
      this.element.classList.remove("dm-unfurl");
      void this.element.offsetWidth;
      this.element.classList.add("dm-unfurl");
      setTimeout(() => this.element?.classList.remove("dm-unfurl"), 680);
    }

    // Инициализируем движок холста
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
    this.pendingLibraryLocation = null;
  }

  // ---------------------------------------------------------------------------
  // ПРИВЯЗКА ВСЕХ КНОПОК ИНТЕРФЕЙСА (ОДИН РАЗ ПРИ ОТКРЫТИИ ОКНА)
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

    // Слои (чекбоксы)
    shell.querySelectorAll("[data-layer]").forEach((chk) => {
      chk.addEventListener("change", () => {
        this.layers[chk.dataset.layer] = chk.checked;
        this.viewportCtrl?.renderAllLayers();
      });
    });

    // ГМ: Позиция отряда (поставить/убрать + глазик видимости)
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

    // ГМ: Окно настройки изображений и Экспорт/Импорт JSON
    shell.querySelector("[data-action='open-images']")?.addEventListener("click", () => {
      new MapImagesConfigApp().render({ force: true });
    });
    shell.querySelector("[data-action='open-backup']")?.addEventListener("click", () => {
      new MapBackupConfigApp().render({ force: true });
    });

    // Кнопка на заглушке «Выбрать изображение карты»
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

    // Главные инструменты (Просмотр, Пин, Маршрут, Дымка)
    shell.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => this.setTool(btn.dataset.tool));
    });

    // Подпанель маршрутов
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

    // Подпанель Дымки (ГМ)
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

    // Библиотека 21 локации Драккенхейма (ГМ)
    shell.querySelectorAll("[data-action='toggle-library']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const drawer = shell.querySelector("[data-role='library-drawer']");
        const libBtn = shell.querySelector("[data-role='btn-library']");
        if (!drawer) return;
        const hidden = drawer.classList.toggle("hidden");
        libBtn?.classList.toggle("is-active", !hidden);
      });
    });

    shell.querySelector("[data-role='lib-search']")?.addEventListener("input", (e) => {
      const q = e.currentTarget.value.trim().toLowerCase();
      shell.querySelectorAll(".dm-lib-item").forEach((row) => {
        const text = row.textContent.toLowerCase();
        row.classList.toggle("hidden", Boolean(q && !text.includes(q)));
      });
    });

    shell.querySelectorAll(".dm-lib-item").forEach((row) => {
      const loc = CANONICAL_LOCATIONS.find((l) => l.id === row.dataset.locId);
      if (!loc) return;

      // Клик по локации -> режим постановки одним кликом
      row.addEventListener("click", () => {
        this.pendingLibraryLocation = loc;
        this.setTool("pin");
        this.updateToolbarUI();
      });

      // Drag-and-drop локации прямо на карту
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

    // Контролы зума
    shell.querySelector("[data-action='zoom-in']")?.addEventListener("click", () => this.viewportCtrl?.zoomBy(1.25));
    shell.querySelector("[data-action='zoom-out']")?.addEventListener("click", () => this.viewportCtrl?.zoomBy(1 / 1.25));
    shell.querySelector("[data-action='zoom-reset']")?.addEventListener("click", () => this.viewportCtrl?.resetView());
  }

  // ---------------------------------------------------------------------------
  // ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК И ИНСТРУМЕНТОВ
  // ---------------------------------------------------------------------------
  switchTab(tabId) {
    if (!MAP_TAB_MAP[tabId]) return;
    this.activeTab = tabId;
    this.openViewerPinId = null;
    this.pendingLibraryLocation = null;
    this.viewportCtrl?.cancelPolyline();

    // Если перешли с Драккенхейма на другую карту в режиме кисти Дымки — возвращаем Просмотр
    if (this.activeTool === "haze" && !MAP_TAB_MAP[tabId].supportsHaze) {
      this.activeTool = "view";
    }
    this.syncFromState({ forceReloadImage: true });
  }

  setTool(tool) {
    if (tool === "haze" && (!game.user.isGM || this.activeTab !== "drakkenheim")) return;
    this.activeTool = tool;
    if (tool !== "pin") this.pendingLibraryLocation = null;
    if (tool !== "route") this.viewportCtrl?.cancelPolyline();
    if (tool !== "view") this.closePinViewer();
    this.updateToolbarUI();
    this.viewportCtrl?.renderRoutes();
  }

  updatePolylineControls(active) {
    const el = this.element?.querySelector("[data-role='poly-actions']");
    el?.classList.toggle("hidden", !active);
  }

  updateToolbarUI() {
    const shell = this.element?.querySelector("[data-role='map-shell']");
    if (!shell) return;
    const tabMeta = MAP_TAB_MAP[this.activeTab];

    // Активная вкладка
    shell.querySelectorAll("[data-action='switch-tab']").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tab === this.activeTab);
    });

    // Видимость инструментов Дымки / День-Ночь только для Драккенхейма
    shell.querySelector("[data-role='time-wrap']")?.classList.toggle("hidden", !tabMeta.supportsNight);
    shell.querySelector("[data-role='layer-haze-wrap']")?.classList.toggle("hidden", !tabMeta.supportsHaze);
    shell.querySelector("[data-role='btn-tool-haze']")?.classList.toggle("hidden", !tabMeta.supportsHaze);
    shell.querySelector("[data-role='haze-legend']")?.classList.toggle("is-no-haze", !tabMeta.supportsHaze);

    // Активный инструмент
    shell.querySelectorAll("[data-tool]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tool === this.activeTool);
    });

    // Подпанели
    shell.querySelector("[data-role='subbar-route']")?.classList.toggle("hidden", this.activeTool !== "route");
    shell.querySelector("[data-role='subbar-haze']")?.classList.toggle("hidden", this.activeTool !== "haze");

    // Курсор вьюпорта
    const vp = shell.querySelector("[data-role='viewport']");
    if (vp) vp.dataset.tool = this.activeTool;

    // Подпанель маршрутов: активные кнопки
    shell.querySelectorAll("[data-route-tool]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.routeTool === this.routeSubTool);
    });
    shell.querySelectorAll("[data-route-color]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.routeColor === this.routeColor);
    });
    shell.querySelectorAll("[data-route-width]").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.routeWidth) === this.routeWidth);
    });

    // Подпанель Дымки: активная кисть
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
  // СИНХРОНИЗАЦИЯ UI ИЗ СОСТОЯНИЯ (ВЫЗЫВАЕТСЯ ПРИ ЛЮБОМ ОБНОВЛЕНИИ / СОКЕТЕ)
  // ---------------------------------------------------------------------------
  syncFromState({ forceReloadImage = false } = {}) {
    if (!this.rendered || !this.element) return;
    const shell = this.element.querySelector("[data-role='map-shell']");
    if (!shell) return;

    const state = getMapState();
    const tabMeta = MAP_TAB_MAP[this.activeTab];

    // Обновление День/Ночь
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

    // Обновление кнопок маркера Отряда (ГМ)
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

    // Обновление пути на заглушке
    const phPath = shell.querySelector("[data-role='placeholder-path']");
    if (phPath) {
      const info = getImageForTab(this.activeTab, tabMeta.supportsNight ? state.activeTime : "day");
      phPath.textContent = info.primary || "(путь не указан)";
    }

    this.updateToolbarUI();
    this.viewportCtrl?.loadCurrentImage(forceReloadImage);
    this.viewportCtrl?.renderAllLayers();

    // Если открыта карточка пина — обновим её содержимое (или закроем, если пин удалён/скрыт)
    if (this.openViewerPinId) {
      this.openPinViewer(this.openViewerPinId);
    }
  }

  // ---------------------------------------------------------------------------
  // КАРТОЧКА ПРОСМОТРА ПИНА И ДИАЛОГ РЕДАКТИРОВАНИЯ
  // ---------------------------------------------------------------------------
  openPinViewer(pinId) {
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
}

// =============================================================================
// 2. ДИАЛОГ СОЗДАНИЯ / РЕДАКТИРОВАНИЯ ПИНА (Handlebars + ApplicationV2)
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
// 3. НАСТРОЙКА ИЗОБРАЖЕНИЙ КАРТ (ГМ + FOUNDRY FILEPICKER)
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
// 4. ЭКСПОРТ / ИМПОРТ ДАННЫХ КАРТЫ (JSON БЭКАП)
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
      const ok = await confirmDialog("Сбросить данные карты", "<p><strong>Внимание!</strong> Все пины, маршруты, маски Дымки и позиции отряда будут удалены. Продолжить?</p>");
      if (ok) {
        const res = await dispatchMapAction("resetState", {});
        if (res.ok) this.render({ force: false });
      }
    });

    el.querySelector("[data-action='cancel']")?.addEventListener("click", () => this.close());
  }
}
