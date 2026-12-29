/**
 * Drakkenheim Tactical Map v2.0 — Точка входа, настройки модуля (FilePicker + права),
 * кнопка на Scene Controls, плавающий медальон карты и публичное API.
 */

import { MODULE_ID, createDefaultMapState } from "./constants.mjs";
import {
  getMapState,
  registerMapSocket,
  onMapStateChanged,
  notifyMapStateChanged,
  dispatchMapAction,
  emitMapPing
} from "./state-manager.mjs";
import {
  DrakkenheimMapApp,
  MapImagesConfigApp,
  MapBackupConfigApp
} from "./map-app.mjs";

const WIDGET_ID = "dm-floating-widget";
const POS_KEY = `${MODULE_ID}-widget-pos`;

let mapApp = null;

function getOrCreateApp() {
  if (!mapApp) mapApp = new DrakkenheimMapApp();
  return mapApp;
}

export function openMap(tabId = null) {
  const app = getOrCreateApp();
  app.openWithTab(tabId);
  return app;
}

// =============================================================================
// ПЛАВАЮЩАЯ КНОПКА КАРТЫ (УДОБНАЯ ТОЧКА ВХОДА ВДОБАВОК К SCENE CONTROLS)
// =============================================================================

function updateFloatingWidget() {
  const show = game.settings?.get(MODULE_ID, "showFloatingButton");
  if (!show) {
    document.getElementById(WIDGET_ID)?.remove();
    return;
  }

  let el = document.getElementById(WIDGET_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = WIDGET_ID;
    el.className = "dm-widget";
    el.innerHTML = `
      <div class="dm-widget-icon"><i class="fa-solid fa-map"></i></div>
      <div class="dm-widget-label">Карта</div>
    `;

    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) || "null");
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        el.style.left = `${saved.left}px`;
        el.style.top = `${saved.top}px`;
      } else {
        el.style.left = "110px";
        el.style.top = "282px";
      }
    } catch {
      el.style.left = "110px";
      el.style.top = "282px";
    }

    let dragging = false, moved = false;
    let sx = 0, sy = 0, ol = 0, ot = 0;

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      sx = e.clientX;
      sy = e.clientY;
      const r = el.getBoundingClientRect();
      ol = r.left;
      ot = r.top;
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (Math.hypot(dx, dy) > 5) moved = true;
      if (!moved) return;
      const maxL = window.innerWidth - el.offsetWidth - 6;
      const maxT = window.innerHeight - el.offsetHeight - 6;
      el.style.left = `${Math.max(6, Math.min(maxL, ol + dx))}px`;
      el.style.top = `${Math.max(6, Math.min(maxT, ot + dy))}px`;
    });

    el.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      try { el.releasePointerCapture(e.pointerId); } catch {}
      if (moved) {
        const r = el.getBoundingClientRect();
        localStorage.setItem(POS_KEY, JSON.stringify({ left: r.left, top: r.top }));
      } else {
        openMap();
      }
    });

    document.body.appendChild(el);
  }

  const state = getMapState();
  const isNight = state.activeTime === "night";
  el.classList.toggle("is-night", isNight);
  el.title = `Тактическая карта Драккенхейма\nРежим: ${isNight ? "Ночной рейд" : "День"}`;
}

// =============================================================================
// РЕГИСТРАЦИЯ НАСТРОЕК МОДУЛЯ (FILEPICKER + ПРАВА + МЕНЮ)
// =============================================================================

Hooks.once("init", () => {
  const onStateOrPathChange = () => {
    notifyMapStateChanged();
    updateFloatingWidget();
  };

  // Скрытое world-level хранилище всех данных карты (сохраняет ключ из v1!)
  game.settings.register(MODULE_ID, "mapState", {
    scope: "world",
    config: false,
    type: String,
    default: JSON.stringify(createDefaultMapState()),
    onChange: onStateOrPathChange
  });

  // 4 пути к изображениям карт (Foundry FilePicker)
  game.settings.register(MODULE_ID, "mapDrakkenheimDay", {
    name: "DRAKKENHEIM_MAP.Settings.DrakkenheimDayName",
    hint: "DRAKKENHEIM_MAP.Settings.DrakkenheimDayHint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "image",
    default: "modules/drakkenheim-map/assets/drakkenheim.webp",
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "mapDrakkenheimNight", {
    name: "DRAKKENHEIM_MAP.Settings.DrakkenheimNightName",
    hint: "DRAKKENHEIM_MAP.Settings.DrakkenheimNightHint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "image",
    default: "modules/drakkenheim-map/assets/drakkenheim-night.webp",
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "mapEmberwood", {
    name: "DRAKKENHEIM_MAP.Settings.EmberwoodName",
    hint: "DRAKKENHEIM_MAP.Settings.EmberwoodHint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "image",
    default: "modules/drakkenheim-map/assets/emberwood.webp",
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "mapOutskirts", {
    name: "DRAKKENHEIM_MAP.Settings.OutskirtsName",
    hint: "DRAKKENHEIM_MAP.Settings.OutskirtsHint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "image",
    default: "modules/drakkenheim-map/assets/outskirts.webp",
    onChange: onStateOrPathChange
  });

  // Права и поведение
  game.settings.register(MODULE_ID, "allowPlayerPins", {
    name: "DRAKKENHEIM_MAP.Settings.AllowPlayerPinsName",
    hint: "DRAKKENHEIM_MAP.Settings.AllowPlayerPinsHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "allowSharedPinNotes", {
    name: "DRAKKENHEIM_MAP.Settings.AllowSharedNotesName",
    hint: "DRAKKENHEIM_MAP.Settings.AllowSharedNotesHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "allowPlayerRoutes", {
    name: "DRAKKENHEIM_MAP.Settings.AllowPlayerRoutesName",
    hint: "DRAKKENHEIM_MAP.Settings.AllowPlayerRoutesHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "allowPlayerRegions", {
    name: "DRAKKENHEIM_MAP.Settings.AllowPlayerRegionsName",
    hint: "DRAKKENHEIM_MAP.Settings.AllowPlayerRegionsHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: onStateOrPathChange
  });

  game.settings.register(MODULE_ID, "announceRevealedPins", {
    name: "DRAKKENHEIM_MAP.Settings.AnnounceRevealName",
    hint: "DRAKKENHEIM_MAP.Settings.AnnounceRevealHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, "showFloatingButton", {
    name: "DRAKKENHEIM_MAP.Settings.ShowFloatingName",
    hint: "DRAKKENHEIM_MAP.Settings.ShowFloatingHint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => updateFloatingWidget()
  });

  // Кнопки-меню в настройках модуля
  game.settings.registerMenu(MODULE_ID, "imagesMenu", {
    name: "DRAKKENHEIM_MAP.Settings.ImagesMenuName",
    label: "DRAKKENHEIM_MAP.Settings.ImagesMenuLabel",
    hint: "DRAKKENHEIM_MAP.Settings.ImagesMenuHint",
    icon: "fa-solid fa-image",
    type: MapImagesConfigApp,
    restricted: true
  });

  game.settings.registerMenu(MODULE_ID, "backupMenu", {
    name: "DRAKKENHEIM_MAP.Settings.BackupMenuName",
    label: "DRAKKENHEIM_MAP.Settings.BackupMenuLabel",
    hint: "DRAKKENHEIM_MAP.Settings.BackupMenuHint",
    icon: "fa-solid fa-file-code",
    type: MapBackupConfigApp,
    restricted: true
  });
});

// =============================================================================
// КНОПКА НА ПАНЕЛИ ИНСТРУМЕНТОВ СЦЕНЫ (v14 OBJECT + LEGACY ARRAY)
// =============================================================================

Hooks.on("getSceneControlButtons", (controls) => {
  const toolDef = {
    name: "drakkenheim-tactical-map",
    title: "Тактическая карта Драккенхейма",
    icon: "fa-solid fa-map",
    button: true,
    visible: true,
    onChange: () => openMap(),
    onClick: () => openMap()
  };

  if (Array.isArray(controls)) {
    const tokenCtrl = controls.find((c) => c.name === "token" || c.name === "tokens");
    if (tokenCtrl?.tools) {
      if (Array.isArray(tokenCtrl.tools)) tokenCtrl.tools.push(toolDef);
      else tokenCtrl.tools["drakkenheim-tactical-map"] = toolDef;
    }
  } else if (controls && typeof controls === "object") {
    const tokenGroup = controls.tokens ?? controls.token ?? Object.values(controls)[0];
    if (tokenGroup?.tools) {
      if (Array.isArray(tokenGroup.tools)) tokenGroup.tools.push(toolDef);
      else tokenGroup.tools["drakkenheim-tactical-map"] = toolDef;
    }
  }
});

// =============================================================================
// READY: СОКЕТЫ, СИНХРОНИЗАЦИЯ И ПУБЛИЧНЫЙ API
// =============================================================================

Hooks.once("ready", () => {
  registerMapSocket();

  onMapStateChanged(() => {
    if (mapApp?.rendered) {
      mapApp.syncFromState({ forceReloadImage: false });
    }
  });

  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = {
      openMap: (tabId = null) => openMap(tabId),
      openImagesConfig: () => new MapImagesConfigApp().render({ force: true }),
      openBackup: () => new MapBackupConfigApp().render({ force: true }),
      setTimeMode: (mode) => dispatchMapAction("setTimeMode", { mode }),
      ping: (tabId, x, y) => emitMapPing({ tabId: tabId || "drakkenheim", x, y }),
      getState: () => getMapState()
    };
  }

  updateFloatingWidget();
});
