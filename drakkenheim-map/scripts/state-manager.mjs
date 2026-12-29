/**
 * Drakkenheim Tactical Map v2.0 — Хранилище состояния, безболезненная миграция v1→v2,
 * GM-авторитарные сокет-RPC (пины, регионы, маршруты, Дымка) и эфемерный тактический пинг.
 */

import {
  MODULE_ID,
  SOCKET_NAME,
  SCHEMA_VERSION,
  MAP_TABS,
  MAP_TAB_MAP,
  PIN_ICON_MAP,
  PIN_COLOR_MAP,
  REGION_STATUS_MAP,
  REGION_FACTION_MAP,
  REGION_HAZE_MAP,
  REGION_FILL_STYLE_MAP,
  REGION_RESOURCE_MAP,
  OFFICIAL_DRAKKENHEIM_REGIONS,
  CANONICAL_LOCATIONS,
  DEFAULT_MAP_SCALES,
  createDefaultMapState
} from "./constants.mjs";

import { clamp01, normalizePolygonPoints } from "./geometry.mjs";

export { clamp01 };

const pendingRpc = new Map();
const listeners = new Set();
const pingListeners = new Set();

export function escapeHtml(v) {
  return foundry.utils.escapeHTML(String(v ?? ""));
}

export function onMapStateChanged(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyMapStateChanged() {
  for (const fn of listeners) {
    try { fn(); } catch (err) { console.error(`${MODULE_ID}: listener error`, err); }
  }
}

export function onMapPing(fn) {
  pingListeners.add(fn);
  return () => pingListeners.delete(fn);
}

function notifyMapPing(ping) {
  for (const fn of pingListeners) {
    try { fn(ping); } catch (err) { console.error(`${MODULE_ID}: ping listener error`, err); }
  }
}

/**
 * Эфемерный тактический пинг на карте (Shift + ЛКМ).
 * Работает напрямую по сокету между всеми подключёнными клиентами (даже если ГМ оффлайн).
 */
export function emitMapPing({ tabId, x, y }) {
  if (!MAP_TAB_MAP[tabId]) return;
  const userColor = game.user?.color?.css ?? String(game.user?.color || "#f0cb7d");
  const ping = {
    action: "ping",
    tabId,
    x: clamp01(x),
    y: clamp01(y),
    userId: game.user?.id || "",
    userName: game.user?.name || "Игрок",
    color: /^#[0-9a-f]{3,8}$/i.test(userColor) ? userColor : "#f0cb7d",
    ts: Date.now()
  };
  notifyMapPing(ping);
  try {
    game.socket?.emit(SOCKET_NAME, ping);
  } catch (err) {
    console.warn(`${MODULE_ID}: ping socket emit error`, err);
  }
}

// =============================================================================
// ПРАВА И НАСТРОЙКИ
// =============================================================================

export function canPlacePins(user = game.user) {
  if (!user) return false;
  if (user.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowPlayerPins"));
}

export function canEditSharedNotes(user = game.user) {
  if (!user) return false;
  if (user.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowSharedPinNotes"));
}

export function canDrawRoutes(user = game.user) {
  if (!user) return false;
  if (user.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowPlayerRoutes"));
}

export function canEditRegions(user = game.user) {
  if (!user) return false;
  if (user.isGM) return true;
  try {
    return Boolean(game.settings.get(MODULE_ID, "allowPlayerRegions"));
  } catch {
    return false;
  }
}

export function getMapImagePaths() {
  return {
    drakkenheimDay:   String(game.settings.get(MODULE_ID, "mapDrakkenheimDay") || "").trim(),
    drakkenheimNight: String(game.settings.get(MODULE_ID, "mapDrakkenheimNight") || "").trim(),
    emberwood:        String(game.settings.get(MODULE_ID, "mapEmberwood") || "").trim(),
    outskirts:        String(game.settings.get(MODULE_ID, "mapOutskirts") || "").trim()
  };
}

export function getImageForTab(tabId, timeMode = "day") {
  const paths = getMapImagePaths();
  if (tabId === "drakkenheim") {
    if (timeMode === "night") {
      return {
        primary: paths.drakkenheimNight || paths.drakkenheimDay,
        fallbackDay: paths.drakkenheimDay,
        hasExplicitNight: Boolean(paths.drakkenheimNight)
      };
    }
    return { primary: paths.drakkenheimDay, fallbackDay: paths.drakkenheimDay, hasExplicitNight: false };
  }
  if (tabId === "emberwood") return { primary: paths.emberwood, fallbackDay: paths.emberwood, hasExplicitNight: false };
  if (tabId === "outskirts") return { primary: paths.outskirts, fallbackDay: paths.outskirts, hasExplicitNight: false };
  return { primary: "", fallbackDay: "", hasExplicitNight: false };
}

// =============================================================================
// НОРМАЛИЗАЦИЯ РЕГИОНОВ И ЗАЩИТА ОТ ДУБЛИКАТОВ ЛОКАЦИЙ
// =============================================================================

function sanitizeHexColor(hex, fallback = "#c99a4a") {
  const s = String(hex || "").trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
}

function clampOpacity(val, fallback = 0.22) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0.06, Math.min(0.60, Math.round(n * 100) / 100));
}

function sanitizeCustomResources(list) {
  if (typeof list === "string") {
    list = list.split(/[,;\n]+/);
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = String(item ?? "").trim().slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizeRegion(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pts = normalizePolygonPoints(raw.points);
  if (pts.length < 3) return null;

  const resources = Array.isArray(raw.resources)
    ? [...new Set(raw.resources.filter((id) => Boolean(REGION_RESOURCE_MAP[id])))]
    : [];

  return {
    id: String(raw.id || `reg_${foundry.utils.randomID(8)}`),
    presetId: raw.presetId ? String(raw.presetId) : null,
    name: String(raw.name || "Новый регион").trim().slice(0, 80) || "Новый регион",
    zone: String(raw.zone || "").trim().slice(0, 64),
    points: pts,
    hidden: Boolean(raw.hidden),
    status: REGION_STATUS_MAP[raw.status] ? raw.status : "unexplored",
    faction: REGION_FACTION_MAP[raw.faction] ? raw.faction : "none",
    hazeLevel: REGION_HAZE_MAP[raw.hazeLevel] ? raw.hazeLevel : "normal",
    color: sanitizeHexColor(raw.color, "#c99a4a"),
    fillStyle: REGION_FILL_STYLE_MAP[raw.fillStyle] ? raw.fillStyle : "solid",
    fillOpacity: clampOpacity(raw.fillOpacity, 0.22),
    resources,
    customResources: sanitizeCustomResources(raw.customResources),
    publicNotes: String(raw.publicNotes || "").trim(),
    gmNotes: String(raw.gmNotes || "").trim(),
    authorId: String(raw.authorId || ""),
    authorName: String(raw.authorName || ""),
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now()
  };
}

export function normalizeTitleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[«»"'`().,:;!?-]/g, " ")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
}

export function findExistingCanonicalPin(pins, loc) {
  if (!Array.isArray(pins) || !loc) return undefined;
  const candidateKeys = new Set([normalizeTitleKey(loc.name)]);
  if (Array.isArray(loc.aliases)) {
    for (const a of loc.aliases) {
      const k = normalizeTitleKey(a);
      if (k) candidateKeys.add(k);
    }
  }
  return pins.find((p) => {
    if (!p) return false;
    if (p.canonicalId && p.canonicalId === loc.id) return true;
    const pk = normalizeTitleKey(p.title);
    return pk && candidateKeys.has(pk);
  });
}

// =============================================================================
// ЧТЕНИЕ И БЕЗБОЛЕЗНЕННАЯ МИГРАЦИЯ СОСТОЯНИЯ (v1 → v2)
// =============================================================================

export function normalizeMapState(parsed) {
  const def = createDefaultMapState();
  if (!parsed || typeof parsed !== "object") return def;

  const state = {
    schemaVersion: SCHEMA_VERSION,
    activeTime: parsed.activeTime === "night" ? "night" : "day",
    scales: {},
    party: {},
    pins: {},
    routes: {},
    regions: {
      drakkenheim: []
    },
    haze: {
      day: Array.isArray(parsed.haze?.day) ? parsed.haze.day : [],
      night: Array.isArray(parsed.haze?.night) ? parsed.haze.night : []
    }
  };

  for (const tab of MAP_TABS) {
    const rawScale = Number(parsed.scales?.[tab.id]);
    state.scales[tab.id] = (Number.isFinite(rawScale) && rawScale > 0)
      ? Math.round(rawScale * 100) / 100
      : (DEFAULT_MAP_SCALES[tab.id] ?? 2.5);

    const p = parsed.party?.[tab.id] || def.party[tab.id];
    state.party[tab.id] = {
      placed: Boolean(p.placed),
      x: clamp01(p.x ?? 0.5),
      y: clamp01(p.y ?? 0.5),
      visibleToPlayers: p.visibleToPlayers !== false
    };

    state.pins[tab.id] = Array.isArray(parsed.pins?.[tab.id]) ? parsed.pins[tab.id] : [];
    state.routes[tab.id] = Array.isArray(parsed.routes?.[tab.id]) ? parsed.routes[tab.id] : [];

    if (tab.supportsRegions) {
      const rawList = Array.isArray(parsed.regions?.[tab.id]) ? parsed.regions[tab.id] : [];
      state.regions[tab.id] = rawList.map(sanitizeRegion).filter(Boolean);
    }
  }

  return state;
}

export function getMapState() {
  let parsed = null;
  try {
    const raw = game.settings.get(MODULE_ID, "mapState");
    if (raw && typeof raw === "string") parsed = JSON.parse(raw);
    else if (raw && typeof raw === "object") parsed = raw;
  } catch (err) {
    console.warn(`${MODULE_ID}: ошибка чтения mapState, используется дефолт.`, err);
  }
  return normalizeMapState(parsed);
}

async function saveMapStateAsGM(state) {
  if (!game.user.isGM) throw new Error("Только ГМ может сохранять world setting.");
  await game.settings.set(MODULE_ID, "mapState", JSON.stringify(state));
  return state;
}

async function announceRevealedPin(pin, tabId) {
  if (!game.settings.get(MODULE_ID, "announceRevealedPins")) return;
  const tabName = MAP_TAB_MAP[tabId]?.name || tabId;
  const col = PIN_COLOR_MAP[pin.color]?.hex || "#d4a24c";
  const ico = PIN_ICON_MAP[pin.icon]?.icon || "fa-solid fa-map-pin";
  await ChatMessage.create({
    speaker: { alias: "Тактическая карта" },
    content: `
      <div style="
        border: 1px solid ${col}66;
        border-left: 4px solid ${col};
        background: linear-gradient(155deg, #131722, #0c0e15);
        color: #ece2cf;
        border-radius: 6px;
        padding: 8px 10px;
        font-size: 13px;
      ">
        <div style="color:${col}; font-weight:700; font-family: Georgia, serif;">
          <i class="${ico}" style="margin-right:5px;"></i> На тактической карте отмечена новая точка: ${escapeHtml(pin.title)}
        </div>
        <div style="font-size:11px; color:#9e9584; margin-top:2px;">Карта: ${escapeHtml(tabName)}</div>
        ${pin.publicNotes ? `<div style="margin-top:5px; font-size:12px;">${escapeHtml(pin.publicNotes)}</div>` : ""}
      </div>`
  });
}

async function announceRevealedRegion(region, tabId) {
  if (!game.settings.get(MODULE_ID, "announceRevealedPins")) return;
  const tabName = MAP_TAB_MAP[tabId]?.name || tabId;
  const statusObj = REGION_STATUS_MAP[region.status] || REGION_STATUS_MAP.unexplored;
  const col = region.color || statusObj.hex || "#c99a4a";
  const resNames = [
    ...(region.resources || []).map((id) => REGION_RESOURCE_MAP[id]?.short).filter(Boolean),
    ...(region.customResources || [])
  ];
  await ChatMessage.create({
    speaker: { alias: "Тактическая карта — Разведданные" },
    content: `
      <div style="
        border: 1px solid ${col}66;
        border-left: 4px solid ${col};
        background: linear-gradient(155deg, #131722, #0c0e15);
        color: #ece2cf;
        border-radius: 6px;
        padding: 8px 10px;
        font-size: 13px;
      ">
        <div style="color:${col}; font-weight:700; font-family: Georgia, serif;">
          <i class="fa-solid fa-draw-polygon" style="margin-right:5px;"></i> Открыт регион на карте: ${escapeHtml(region.name)}
        </div>
        <div style="font-size:11px; color:#9e9584; margin-top:2px;">
          ${escapeHtml(tabName)} • Статус: ${escapeHtml(statusObj.label)}
        </div>
        ${resNames.length ? `<div style="margin-top:4px; font-size:11.5px; color:#f0cb7d;"><strong>Ресурсы:</strong> ${escapeHtml(resNames.join(", "))}</div>` : ""}
        ${region.publicNotes ? `<div style="margin-top:5px; font-size:12px;">${escapeHtml(region.publicNotes)}</div>` : ""}
      </div>`
  });
}

// =============================================================================
// ИСПОЛНЕНИЕ ДЕЙСТВИЙ НА СТОРОНЕ ГМ (АТОМАРНО)
// =============================================================================

async function executeAsGM(type, payload, senderUser) {
  const state = getMapState();
  const isGM = Boolean(senderUser?.isGM);
  const userId = senderUser?.id || "";
  const userName = senderUser?.name || "Игрок";

  switch (type) {
    // -------------------------------------------------------------------------
    // ПИНЫ
    // -------------------------------------------------------------------------
    case "upsertPin": {
      const tabId = payload.tabId;
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная вкладка карты." };
      const p = payload.pin;
      if (!p?.title?.trim()) return { ok: false, reason: "Укажите название метки." };

      const list = state.pins[tabId];
      const existingIdx = p.id ? list.findIndex((x) => x.id === p.id) : -1;

      if (existingIdx === -1) {
        if (!isGM && !canPlacePins(senderUser)) {
          return { ok: false, reason: "Мастер отключил создание пинов для игроков." };
        }
        const hidden = isGM ? Boolean(p.hidden) : false;
        const created = {
          id: `pin_${foundry.utils.randomID(8)}`,
          canonicalId: p.canonicalId ? String(p.canonicalId) : undefined,
          x: clamp01(p.x),
          y: clamp01(p.y),
          title: p.title.trim(),
          icon: PIN_ICON_MAP[p.icon] ? p.icon : "star",
          color: PIN_COLOR_MAP[p.color] ? p.color : "gold",
          publicNotes: String(p.publicNotes || "").trim(),
          gmNotes: isGM ? String(p.gmNotes || "").trim() : "",
          hidden,
          authorId: userId,
          authorName: userName,
          createdAt: Date.now()
        };
        list.push(created);
        await saveMapStateAsGM(state);
        if (isGM && !hidden && payload.announce) {
          await announceRevealedPin(created, tabId);
        }
        return { ok: true, pinId: created.id, message: `Метка «${created.title}» добавлена.` };
      }

      const old = list[existingIdx];
      const isOwner = old.authorId === userId;
      const canShared = !old.hidden && canEditSharedNotes(senderUser);

      if (!isGM && !isOwner && !canShared) {
        return { ok: false, reason: "Вы можете редактировать только свои метки." };
      }

      const wasHidden = Boolean(old.hidden);
      if (isGM || isOwner) {
        old.title = p.title.trim();
        old.icon = PIN_ICON_MAP[p.icon] ? p.icon : old.icon;
        old.color = PIN_COLOR_MAP[p.color] ? p.color : old.color;
        if (p.x !== undefined) old.x = clamp01(p.x);
        if (p.y !== undefined) old.y = clamp01(p.y);
      }
      old.publicNotes = String(p.publicNotes ?? old.publicNotes).trim();
      if (isGM) {
        old.gmNotes = String(p.gmNotes ?? old.gmNotes).trim();
        old.hidden = Boolean(p.hidden);
      }

      await saveMapStateAsGM(state);

      if (isGM && wasHidden && !old.hidden && payload.announce !== false) {
        await announceRevealedPin(old, tabId);
      }
      return { ok: true, pinId: old.id, message: `Метка «${old.title}» обновлена.` };
    }

    case "movePin": {
      const { tabId, pinId, x, y } = payload;
      const list = state.pins[tabId];
      const pin = list?.find((p) => p.id === pinId);
      if (!pin) return { ok: false, reason: "Метка не найдена." };
      if (!isGM && !(pin.authorId === userId && canPlacePins(senderUser))) {
        return { ok: false, reason: "Нельзя перемещать чужую метку." };
      }
      pin.x = clamp01(x);
      pin.y = clamp01(y);
      await saveMapStateAsGM(state);
      return { ok: true };
    }

    case "togglePinVisibility": {
      if (!isGM) return { ok: false, reason: "Видимость пинов меняет только ГМ." };
      const { tabId, pinId, announce } = payload;
      const pin = state.pins[tabId]?.find((p) => p.id === pinId);
      if (!pin) return { ok: false, reason: "Метка не найдена." };
      pin.hidden = !pin.hidden;
      await saveMapStateAsGM(state);
      if (!pin.hidden && announce !== false) {
        await announceRevealedPin(pin, tabId);
      }
      return { ok: true, message: pin.hidden ? `Метка «${pin.title}» скрыта от игроков.` : `Метка «${pin.title}» открыта игрокам!` };
    }

    case "deletePin": {
      const { tabId, pinId } = payload;
      const list = state.pins[tabId];
      const pin = list?.find((p) => p.id === pinId);
      if (!pin) return { ok: false, reason: "Метка не найдена." };
      if (!isGM && pin.authorId !== userId) {
        return { ok: false, reason: "Вы можете удалять только свои метки." };
      }
      state.pins[tabId] = list.filter((p) => p.id !== pinId);
      await saveMapStateAsGM(state);
      return { ok: true, message: `Метка «${pin.title}» удалена.` };
    }

    case "placeCanonicalPins": {
      if (!isGM) return { ok: false, reason: "Расстановку канонических локаций выполняет только ГМ." };
      const tabId = payload.tabId || "drakkenheim";
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная карта." };
      const mode = payload.mode || "starters";
      let targets = [];
      if (mode === "single") {
        const loc = CANONICAL_LOCATIONS.find((l) => l.id === payload.locationId);
        if (!loc) return { ok: false, reason: "Локация не найдена в библиотеке." };
        targets = [loc];
      } else if (mode === "starters") {
        targets = CANONICAL_LOCATIONS.filter((l) => l.isStarter);
      } else {
        targets = [...CANONICAL_LOCATIONS];
      }

      const list = state.pins[tabId];
      let added = 0;
      let skipped = 0;
      let lastPinId = null;

      for (const loc of targets) {
        const existing = findExistingCanonicalPin(list, loc);
        if (existing) {
          skipped++;
          lastPinId = existing.id;
          continue;
        }
        const created = {
          id: `pin_${foundry.utils.randomID(8)}`,
          canonicalId: loc.id,
          x: clamp01(loc.x),
          y: clamp01(loc.y),
          title: loc.name,
          icon: PIN_ICON_MAP[loc.icon] ? loc.icon : "star",
          color: PIN_COLOR_MAP[loc.color] ? loc.color : "gold",
          publicNotes: loc.publicNotes || "",
          gmNotes: loc.gmNotes || "",
          hidden: true,
          authorId: userId,
          authorName: userName,
          createdAt: Date.now()
        };
        list.push(created);
        lastPinId = created.id;
        added++;
      }

      if (added > 0) await saveMapStateAsGM(state);
      const msg = added > 0
        ? `Добавлено скрытых локаций: ${added}${skipped ? ` (пропущено уже существующих: ${skipped})` : ""}.`
        : "Все выбранные локации уже отмечены на карте (дубликаты не создавались).";
      return { ok: true, added, skipped, pinId: lastPinId, message: msg };
    }

    // -------------------------------------------------------------------------
    // РЕГИОНЫ ДРАККЕНХЕЙМА (v2.0)
    // -------------------------------------------------------------------------
    case "upsertRegion": {
      const tabId = payload.tabId || "drakkenheim";
      const tabMeta = MAP_TAB_MAP[tabId];
      if (!tabMeta?.supportsRegions) {
        return { ok: false, reason: "Регионы поддерживаются только на карте Драккенхейма." };
      }
      const r = payload.region;
      if (!r?.name?.trim()) return { ok: false, reason: "Укажите название региона." };

      const list = state.regions[tabId];
      const existingIdx = r.id ? list.findIndex((x) => x.id === r.id) : -1;

      if (existingIdx === -1) {
        if (!isGM && !canEditRegions(senderUser)) {
          return { ok: false, reason: "Мастер отключил создание регионов для игроков." };
        }
        const pts = normalizePolygonPoints(r.points);
        if (pts.length < 3) return { ok: false, reason: "Регион должен состоять минимум из 3 углов." };

        const hidden = isGM ? Boolean(r.hidden) : false;
        const created = sanitizeRegion({
          ...r,
          id: `reg_${foundry.utils.randomID(8)}`,
          presetId: r.presetId || null,
          points: pts,
          hidden,
          gmNotes: isGM ? (r.gmNotes || "") : "",
          authorId: userId,
          authorName: userName,
          createdAt: Date.now()
        });
        list.push(created);
        await saveMapStateAsGM(state);
        if (isGM && !hidden && payload.announce) {
          await announceRevealedRegion(created, tabId);
        }
        return { ok: true, regionId: created.id, message: `Регион «${created.name}» создан.` };
      }

      const old = list[existingIdx];
      const isOwner = old.authorId === userId && canEditRegions(senderUser);
      const canShared = !old.hidden && canEditSharedNotes(senderUser);

      if (!isGM && !isOwner && !canShared) {
        return { ok: false, reason: "У вас нет прав редактировать этот регион." };
      }

      const wasHidden = Boolean(old.hidden);
      if (isGM || isOwner) {
        old.name = r.name.trim().slice(0, 80);
        old.zone = String(r.zone ?? old.zone).trim().slice(0, 64);
        old.status = REGION_STATUS_MAP[r.status] ? r.status : old.status;
        old.faction = REGION_FACTION_MAP[r.faction] ? r.faction : old.faction;
        old.hazeLevel = REGION_HAZE_MAP[r.hazeLevel] ? r.hazeLevel : old.hazeLevel;
        old.color = sanitizeHexColor(r.color, old.color);
        old.fillStyle = REGION_FILL_STYLE_MAP[r.fillStyle] ? r.fillStyle : old.fillStyle;
        old.fillOpacity = clampOpacity(r.fillOpacity, old.fillOpacity);
        if (Array.isArray(r.resources)) {
          old.resources = [...new Set(r.resources.filter((id) => Boolean(REGION_RESOURCE_MAP[id])))];
        }
        if (r.customResources !== undefined) {
          old.customResources = sanitizeCustomResources(r.customResources);
        }
        if (Array.isArray(r.points)) {
          const pts = normalizePolygonPoints(r.points);
          if (pts.length >= 3) old.points = pts;
        }
      }
      old.publicNotes = String(r.publicNotes ?? old.publicNotes).trim();
      if (isGM) {
        old.gmNotes = String(r.gmNotes ?? old.gmNotes).trim();
        old.hidden = Boolean(r.hidden);
      }

      await saveMapStateAsGM(state);
      if (isGM && wasHidden && !old.hidden && payload.announce !== false) {
        await announceRevealedRegion(old, tabId);
      }
      return { ok: true, regionId: old.id, message: `Регион «${old.name}» обновлён.` };
    }

    case "updateRegionGeometry": {
      const tabId = payload.tabId || "drakkenheim";
      if (!MAP_TAB_MAP[tabId]?.supportsRegions) return { ok: false, reason: "Регионы недоступны на этой карте." };
      const region = state.regions[tabId]?.find((x) => x.id === payload.regionId);
      if (!region) return { ok: false, reason: "Регион не найден." };
      const isOwner = region.authorId === userId && canEditRegions(senderUser);
      if (!isGM && !isOwner) {
        return { ok: false, reason: "Изменять контур этого региона может только ГМ или его автор." };
      }
      const pts = normalizePolygonPoints(payload.points);
      if (pts.length < 3) return { ok: false, reason: "У региона должно оставаться минимум 3 угла." };
      region.points = pts;
      await saveMapStateAsGM(state);
      return { ok: true, regionId: region.id };
    }

    case "toggleRegionVisibility": {
      if (!isGM) return { ok: false, reason: "Видимость регионов меняет только ГМ." };
      const tabId = payload.tabId || "drakkenheim";
      const region = state.regions[tabId]?.find((x) => x.id === payload.regionId);
      if (!region) return { ok: false, reason: "Регион не найден." };
      region.hidden = !region.hidden;
      await saveMapStateAsGM(state);
      if (!region.hidden && payload.announce !== false) {
        await announceRevealedRegion(region, tabId);
      }
      return {
        ok: true,
        message: region.hidden
          ? `Регион «${region.name}» скрыт от игроков.`
          : `Регион «${region.name}» открыт игрокам!`
      };
    }

    case "deleteRegion": {
      const tabId = payload.tabId || "drakkenheim";
      const list = state.regions[tabId];
      const region = list?.find((x) => x.id === payload.regionId);
      if (!region) return { ok: false, reason: "Регион не найден." };
      const isOwner = region.authorId === userId && canEditRegions(senderUser);
      if (!isGM && !isOwner) {
        return { ok: false, reason: "Удалять можно только свои регионы." };
      }
      state.regions[tabId] = list.filter((x) => x.id !== payload.regionId);
      await saveMapStateAsGM(state);
      return { ok: true, message: `Регион «${region.name}» удалён.` };
    }

    case "loadOfficialRegions": {
      if (!isGM) return { ok: false, reason: "Загружать официальные районы может только ГМ." };
      const tabId = payload.tabId || "drakkenheim";
      if (!MAP_TAB_MAP[tabId]?.supportsRegions) return { ok: false, reason: "Неподдерживаемая вкладка." };
      const hidden = Boolean(payload.hidden);
      const list = state.regions[tabId];
      const existingPresets = new Set(list.map((r) => r.presetId).filter(Boolean));

      let added = 0;
      for (const preset of OFFICIAL_DRAKKENHEIM_REGIONS) {
        if (existingPresets.has(preset.presetId)) continue;
        const created = sanitizeRegion({
          ...preset,
          id: `reg_${foundry.utils.randomID(8)}`,
          hidden,
          authorId: userId,
          authorName: userName,
          createdAt: Date.now()
        });
        if (created) {
          list.push(created);
          added++;
        }
      }

      if (added > 0) await saveMapStateAsGM(state);
      return {
        ok: true,
        added,
        message: added > 0
          ? `Загружено официальных районов Драккенхейма: ${added} (существующие регионы сохранены).`
          : "Все 11 официальных районов Драккенхейма уже присутствуют на карте."
      };
    }

    // -------------------------------------------------------------------------
    // МАРШРУТЫ
    // -------------------------------------------------------------------------
    case "addRoute": {
      if (!isGM && !canDrawRoutes(senderUser)) {
        return { ok: false, reason: "Мастер отключил рисование маршрутов для игроков." };
      }
      const { tabId, route } = payload;
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная карта." };
      const pts = Array.isArray(route?.points)
        ? route.points
            .filter((pt) => Array.isArray(pt) && pt.length >= 2)
            .map(([px, py]) => [clamp01(px), clamp01(py)])
        : [];
      if (pts.length < 2) return { ok: false, reason: "Линия слишком короткая." };

      const entry = {
        id: `rt_${foundry.utils.randomID(8)}`,
        kind: route.kind === "polyline" ? "polyline" : "freehand",
        color: String(route.color || "#ffd43b"),
        width: Math.max(1, Math.min(12, Number(route.width) || 4)),
        points: pts,
        authorId: userId,
        authorName: userName
      };
      state.routes[tabId].push(entry);
      await saveMapStateAsGM(state);
      return { ok: true, routeId: entry.id };
    }

    case "deleteRoute": {
      const { tabId, routeId } = payload;
      const list = state.routes[tabId];
      const target = list?.find((r) => r.id === routeId);
      if (!target) return { ok: false, reason: "Линия не найдена." };
      if (!isGM && target.authorId !== userId) {
        return { ok: false, reason: "Ластиком можно стирать только свои линии маршрута." };
      }
      state.routes[tabId] = list.filter((r) => r.id !== routeId);
      await saveMapStateAsGM(state);
      return { ok: true };
    }

    case "clearRoutes": {
      const { tabId, scope } = payload;
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная карта." };
      if (scope === "all") {
        if (!isGM) return { ok: false, reason: "Очищать весь слой маршрутов может только ГМ." };
        state.routes[tabId] = [];
        await saveMapStateAsGM(state);
        return { ok: true, message: "Весь слой маршрутов очищен." };
      }
      const before = state.routes[tabId].length;
      state.routes[tabId] = state.routes[tabId].filter((r) => r.authorId !== userId);
      await saveMapStateAsGM(state);
      const removed = before - state.routes[tabId].length;
      return { ok: true, message: removed ? `Удалено ваших линий: ${removed}.` : "У вас нет линий на этой карте." };
    }

    // -------------------------------------------------------------------------
    // ВРЕМЯ СУТОК, ДЫМКА, ОТРЯД, МАСШТАБ, БЭКАП
    // -------------------------------------------------------------------------
    case "setTimeMode": {
      if (!isGM) return { ok: false, reason: "Время суток переключает только ГМ." };
      state.activeTime = payload.mode === "night" ? "night" : "day";
      await saveMapStateAsGM(state);
      return { ok: true, message: state.activeTime === "night" ? "Включён режим «Ночной рейд»." : "Включён дневной режим карты." };
    }

    case "addHazeStroke": {
      if (!isGM) return { ok: false, reason: "Слой Дымки редактирует только ГМ." };
      const maskKey = payload.timeMode === "night" ? "night" : "day";
      const st = payload.stroke;
      const pts = Array.isArray(st?.points)
        ? st.points.map(([px, py]) => [clamp01(px), clamp01(py)])
        : [];
      if (!pts.length) return { ok: false };
      state.haze[maskKey].push({
        id: `hz_${foundry.utils.randomID(6)}`,
        mode: ["normal", "deep", "erase"].includes(st.mode) ? st.mode : "normal",
        radius: Math.max(0.008, Math.min(0.22, Math.round((Number(st.radius) || 0.04) * 10000) / 10000)),
        points: pts
      });
      await saveMapStateAsGM(state);
      return { ok: true };
    }

    case "undoHazeStroke": {
      if (!isGM) return { ok: false, reason: "Только ГМ." };
      const maskKey = payload.timeMode === "night" ? "night" : "day";
      if (!state.haze[maskKey].length) return { ok: false, reason: "Маска Дымки уже пуста." };
      state.haze[maskKey].pop();
      await saveMapStateAsGM(state);
      return { ok: true, message: "Последний штрих Дымки отменён." };
    }

    case "clearHaze": {
      if (!isGM) return { ok: false, reason: "Только ГМ." };
      const maskKey = payload.timeMode === "night" ? "night" : "day";
      state.haze[maskKey] = [];
      await saveMapStateAsGM(state);
      return { ok: true, message: maskKey === "night" ? "Ночная маска Дымки очищена." : "Дневная маска Дымки очищена." };
    }

    case "syncHaze": {
      if (!isGM) return { ok: false, reason: "Только ГМ." };
      await saveMapStateAsGM(state);
      game.socket.emit(SOCKET_NAME, { action: "forceRefresh" });
      return { ok: true, message: "Слой Дымки синхронизирован со всеми игроками." };
    }

    case "updateParty": {
      if (!isGM) return { ok: false, reason: "Маркер отряда перемещает только ГМ." };
      const { tabId } = payload;
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная карта." };
      const cur = state.party[tabId];
      if (payload.placed !== undefined) cur.placed = Boolean(payload.placed);
      if (payload.x !== undefined) cur.x = clamp01(payload.x);
      if (payload.y !== undefined) cur.y = clamp01(payload.y);
      if (payload.visibleToPlayers !== undefined) cur.visibleToPlayers = Boolean(payload.visibleToPlayers);
      await saveMapStateAsGM(state);
      return { ok: true };
    }

    case "setMapScale": {
      if (!isGM) return { ok: false, reason: "Масштаб карты настраивает только ГМ." };
      const { tabId, widthMiles } = payload;
      if (!MAP_TAB_MAP[tabId]) return { ok: false, reason: "Неизвестная карта." };
      const val = Number(widthMiles);
      if (!Number.isFinite(val) || val <= 0 || val > 5000) {
        return { ok: false, reason: "Укажите корректную ширину карты (от 0.05 до 5000 миль)." };
      }
      state.scales[tabId] = Math.round(val * 100) / 100;
      await saveMapStateAsGM(state);
      return { ok: true, message: `Масштаб карты «${MAP_TAB_MAP[tabId].name}»: ширина ${state.scales[tabId]} миль.` };
    }

    case "importState": {
      if (!isGM) return { ok: false, reason: "Только ГМ может импортировать данные." };
      let obj;
      try {
        obj = typeof payload.jsonText === "string" ? JSON.parse(payload.jsonText) : payload.jsonText;
      } catch (err) {
        return { ok: false, reason: `Невалидный JSON: ${err.message}` };
      }
      if (!obj || typeof obj !== "object" || Array.isArray(obj) || !obj.pins || typeof obj.pins !== "object" || Array.isArray(obj.pins)) {
        return { ok: false, reason: "JSON не похож на бэкап Drakkenheim Tactical Map." };
      }
      const migrated = normalizeMapState(obj);
      await saveMapStateAsGM(migrated);
      return { ok: true, message: "Данные тактической карты успешно импортированы!" };
    }

    case "resetState": {
      if (!isGM) return { ok: false, reason: "Только ГМ." };
      await saveMapStateAsGM(createDefaultMapState());
      return { ok: true, message: "Данные карты сброшены." };
    }

    default:
      return { ok: false, reason: `Неизвестная команда: ${type}` };
  }
}

// =============================================================================
// ПУБЛИЧНЫЙ ДИСПЕТЧЕР + СОКЕТ-МОСТ
// =============================================================================

export async function dispatchMapAction(type, payload = {}, { silent = false } = {}) {
  if (game.user.isGM) {
    const res = await executeAsGM(type, payload, game.user);
    if (!silent && res.ok && res.message) ui.notifications.info(res.message);
    else if (!res.ok && res.reason) ui.notifications.warn(res.reason);
    return res;
  }

  if (!game.users.activeGM) {
    const res = { ok: false, reason: "Для сохранения изменений на карте Мастер должен быть в сети." };
    ui.notifications.warn(res.reason);
    return res;
  }

  const requestId = foundry.utils.randomID(12);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingRpc.delete(requestId);
      const res = { ok: false, reason: "Таймаут ответа от Мастера. Попробуйте снова." };
      ui.notifications.warn(res.reason);
      resolve(res);
    }, 10000);

    pendingRpc.set(requestId, (res) => {
      clearTimeout(timer);
      if (!silent && res.ok && res.message) ui.notifications.info(res.message);
      else if (!res.ok && res.reason) ui.notifications.warn(res.reason);
      resolve(res);
    });

    game.socket.emit(SOCKET_NAME, {
      action: "rpc",
      requestId,
      type,
      payload,
      senderId: game.user.id
    });
  });
}

export function registerMapSocket() {
  game.socket.on(SOCKET_NAME, async (msg, socketUserId) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.action === "rpc") {
      if (game.users.activeGM?.id !== game.user.id) return;
      const senderUser = game.users.get(socketUserId);
      if (!senderUser) return;
      let result;
      try {
        result = await executeAsGM(msg.type, msg.payload, senderUser);
      } catch (err) {
        console.error(`${MODULE_ID}: RPC error`, err);
        result = { ok: false, reason: `Ошибка: ${err.message}` };
      }
      game.socket.emit(SOCKET_NAME, {
        action: "rpcResult",
        requestId: msg.requestId,
        targetUserId: senderUser.id,
        result
      });
    }

    if (msg.action === "rpcResult" && msg.targetUserId === game.user.id) {
      const fn = pendingRpc.get(msg.requestId);
      if (fn) {
        pendingRpc.delete(msg.requestId);
        fn(msg.result);
      }
    }

    if (msg.action === "ping") {
      const sender = game.users.get(socketUserId);
      if (!sender || sender.id === game.user?.id) return;
      const senderColor = sender.color?.css ?? String(sender.color || "#f0cb7d");
      notifyMapPing({
        action: "ping",
        tabId: msg.tabId,
        x: clamp01(msg.x),
        y: clamp01(msg.y),
        userId: sender.id,
        userName: sender.name || "Игрок",
        color: sanitizeHexColor(msg.color, sanitizeHexColor(senderColor, "#f0cb7d")),
        ts: Date.now()
      });
    }

    if (msg.action === "forceRefresh") {
      notifyMapStateChanged();
    }
  });
}
