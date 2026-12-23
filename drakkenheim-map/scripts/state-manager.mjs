/**
 * Drakkenheim Tactical Map — Хранилище состояния и сокет-синхронизация в реальном времени.
 */

import {
  MODULE_ID,
  SOCKET_NAME,
  MAP_TABS,
  MAP_TAB_MAP,
  PIN_ICON_MAP,
  PIN_COLOR_MAP,
  createDefaultMapState
} from "./constants.mjs";

const pendingRpc = new Map();
const listeners = new Set();

export function escapeHtml(v) {
  return foundry.utils.escapeHTML(String(v ?? ""));
}

export function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, Math.round(n * 10000) / 10000));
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

// =============================================================================
// ПРАВА И НАСТРОЙКИ
// =============================================================================

export function canPlacePins(user = game.user) {
  if (user?.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowPlayerPins"));
}

export function canEditSharedNotes(user = game.user) {
  if (user?.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowSharedPinNotes"));
}

export function canDrawRoutes(user = game.user) {
  if (user?.isGM) return true;
  return Boolean(game.settings.get(MODULE_ID, "allowPlayerRoutes"));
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
// ЧТЕНИЕ И НОРМАЛИЗАЦИЯ СОСТОЯНИЯ
// =============================================================================

export function getMapState() {
  const def = createDefaultMapState();
  let parsed = null;
  try {
    const raw = game.settings.get(MODULE_ID, "mapState");
    if (raw && typeof raw === "string") parsed = JSON.parse(raw);
    else if (raw && typeof raw === "object") parsed = raw;
  } catch (err) {
    console.warn(`${MODULE_ID}: ошибка чтения mapState, используется дефолт.`, err);
  }
  if (!parsed || typeof parsed !== "object") return def;

  const state = {
    schemaVersion: 1,
    activeTime: parsed.activeTime === "night" ? "night" : "day",
    party: {},
    pins: {},
    routes: {},
    haze: {
      day: Array.isArray(parsed.haze?.day) ? parsed.haze.day : [],
      night: Array.isArray(parsed.haze?.night) ? parsed.haze.night : []
    }
  };

  for (const tab of MAP_TABS) {
    const p = parsed.party?.[tab.id] || def.party[tab.id];
    state.party[tab.id] = {
      placed: Boolean(p.placed),
      x: clamp01(p.x ?? 0.5),
      y: clamp01(p.y ?? 0.5),
      visibleToPlayers: p.visibleToPlayers !== false
    };
    state.pins[tab.id] = Array.isArray(parsed.pins?.[tab.id]) ? parsed.pins[tab.id] : [];
    state.routes[tab.id] = Array.isArray(parsed.routes?.[tab.id]) ? parsed.routes[tab.id] : [];
  }

  return state;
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

// =============================================================================
// ИСПОЛНЕНИЕ ДЕЙСТВИЙ НА СТОРОНЕ ГМ (АТОМАРНО)
// =============================================================================

async function executeAsGM(type, payload, senderUser) {
  const state = getMapState();
  const isGM = Boolean(senderUser?.isGM);
  const userId = senderUser?.id || "";
  const userName = senderUser?.name || "Игрок";

  switch (type) {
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

      // Редактирование существующего пина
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

    case "importState": {
      if (!isGM) return { ok: false, reason: "Только ГМ может импортировать данные." };
      let obj;
      try {
        obj = typeof payload.jsonText === "string" ? JSON.parse(payload.jsonText) : payload.jsonText;
      } catch (err) {
        return { ok: false, reason: `Невалидный JSON: ${err.message}` };
      }
      if (!obj || typeof obj !== "object" || !obj.pins) {
        return { ok: false, reason: "JSON не похож на бэкап Drakkenheim Tactical Map." };
      }
      await saveMapStateAsGM(obj);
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
  game.socket.on(SOCKET_NAME, async (msg) => {
    if (!msg) return;

    if (msg.action === "rpc") {
      if (game.users.activeGM?.id !== game.user.id) return;
      const senderUser = game.users.get(msg.senderId);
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
        targetUserId: msg.senderId,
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

    if (msg.action === "forceRefresh") {
      notifyMapStateChanged();
    }
  });
}
