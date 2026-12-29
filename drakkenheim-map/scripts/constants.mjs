/**
 * Drakkenheim Tactical Map v2.0 — Константы, иконки, палитры, каталоги регионов,
 * 11 официальных районов Драккенхейма, 26 канонических локаций (PDF стр. 211) и дефолтное состояние.
 * Совместимость: Foundry VTT v14.371
 */

export const MODULE_ID = "drakkenheim-map";
export const SOCKET_NAME = `module.${MODULE_ID}`;
export const SCHEMA_VERSION = 2;

export const MAP_TABS = [
  {
    id: "drakkenheim",
    name: "Драккенхейм",
    subtitle: "Руины города • Регионы • День/Ночь • Дымка",
    icon: "fa-solid fa-city",
    supportsNight: true,
    supportsHaze: true,
    supportsRegions: true,
    settingDay: "mapDrakkenheimDay",
    settingNight: "mapDrakkenheimNight",
    defaultDay: "modules/drakkenheim-map/assets/drakkenheim.webp",
    defaultNight: "modules/drakkenheim-map/assets/drakkenheim-night.webp"
  },
  {
    id: "emberwood",
    name: "Деревня Эмбервуд",
    subtitle: "Социальный хаб и лагеря фракций",
    icon: "fa-solid fa-campground",
    supportsNight: false,
    supportsHaze: false,
    supportsRegions: false,
    settingDay: "mapEmberwood",
    settingNight: null,
    defaultDay: "modules/drakkenheim-map/assets/emberwood.webp",
    defaultNight: null
  },
  {
    id: "outskirts",
    name: "Окрестности",
    subtitle: "Регион вокруг руин и тракты",
    icon: "fa-solid fa-mountain-sun",
    supportsNight: false,
    supportsHaze: false,
    supportsRegions: false,
    settingDay: "mapOutskirts",
    settingNight: null,
    defaultDay: "modules/drakkenheim-map/assets/outskirts.webp",
    defaultNight: null
  }
];

export const MAP_TAB_MAP = Object.fromEntries(MAP_TABS.map((t) => [t.id, t]));

export const PIN_ICONS = [
  { id: "skull",   label: "Опасность",     icon: "fa-solid fa-skull" },
  { id: "chest",   label: "Лут / Схрон",   icon: "fa-solid fa-box-open" },
  { id: "quest",   label: "Слух / Вопрос", icon: "fa-solid fa-question" },
  { id: "extract", label: "Точка выхода",  icon: "fa-solid fa-door-open" },
  { id: "flag",    label: "Фракция",       icon: "fa-solid fa-flag" },
  { id: "star",    label: "Квест / Цель",  icon: "fa-solid fa-star" },
  { id: "shield",  label: "Укрытие",       icon: "fa-solid fa-shield-halved" },
  { id: "crystal", label: "Делериум",      icon: "fa-solid fa-gem" },
  { id: "tower",   label: "Локация",       icon: "fa-solid fa-chess-rook" },
  { id: "camp",    label: "Лагерь / Хаб",  icon: "fa-solid fa-fire" }
];

export const PIN_ICON_MAP = Object.fromEntries(PIN_ICONS.map((i) => [i.id, i]));

export const PIN_COLORS = [
  { id: "gold",    label: "Золото (Латунь)",           hex: "#d4a24c" },
  { id: "lantern", label: "Зелёный (Капюшоны-Фонари)", hex: "#3fb96d" },
  { id: "academy", label: "Фиолетовый (Академия)",     hex: "#a855f7" },
  { id: "silver",  label: "Серебро (Серебряный Орден)", hex: "#94a3b8" },
  { id: "flame",   label: "Оранжевый (Падающий Огонь)", hex: "#f97316" },
  { id: "queen",   label: "Красный (Люди Королевы)",   hex: "#e11d48" },
  { id: "slate",   label: "Серый (Руины)",             hex: "#64748b" },
  { id: "ivory",   label: "Белый (Пергамент)",         hex: "#f1ebd8" }
];

export const PIN_COLOR_MAP = Object.fromEntries(PIN_COLORS.map((c) => [c.id, c]));

export const ROUTE_COLORS = [
  { id: "amber",   label: "Жёлтый (Основной)", hex: "#ffd43b" },
  { id: "cyan",    label: "Бирюзовый (Обход)", hex: "#22d3ee" },
  { id: "crimson", label: "Алый (Опасно)",     hex: "#ff4d6d" },
  { id: "lime",    label: "Лайм (Эвакуация)",  hex: "#4ade80" },
  { id: "white",   label: "Белый (Метки)",     hex: "#f8fafc" }
];

export const ROUTE_WIDTHS = [
  { id: "thin",   label: "Тонкая",  px: 2.2 },
  { id: "medium", label: "Средняя", px: 4.0 },
  { id: "thick",  label: "Толстая", px: 7.0 }
];

// =============================================================================
// КАТАЛОГИ РЕГИОНОВ ДРАККЕНХЕЙМА (v2.0)
// =============================================================================

export const REGION_STATUSES = [
  { id: "unexplored", label: "Не разведан",         hex: "#64748b", icon: "fa-solid fa-eye-slash" },
  { id: "rumors",     label: "Есть слухи",          hex: "#eab308", icon: "fa-solid fa-ear-listen" },
  { id: "explored",   label: "Разведан",            hex: "#3fb96d", icon: "fa-solid fa-compass" },
  { id: "depleted",   label: "Истощён / Зачищен",   hex: "#78716c", icon: "fa-solid fa-box-archive" },
  { id: "deadly",     label: "Смертельно опасен",   hex: "#e11d48", icon: "fa-solid fa-skull-crossbones" }
];
export const REGION_STATUS_MAP = Object.fromEntries(REGION_STATUSES.map((s) => [s.id, s]));

export const REGION_FACTIONS = [
  { id: "none",     label: "Ничейная / Руины",     hex: "#94a3b8", icon: "fa-solid fa-landmark" },
  { id: "lantern",  label: "Капюшоны-Фонари",      hex: "#3fb96d", icon: "fa-solid fa-shield-halved" },
  { id: "academy",  label: "Аметистовая Академия", hex: "#a855f7", icon: "fa-solid fa-hat-wizard" },
  { id: "silver",   label: "Серебряный Орден",     hex: "#cbd5e1", icon: "fa-solid fa-sun" },
  { id: "flame",    label: "Падающий Огонь",       hex: "#f97316", icon: "fa-solid fa-fire-flame-curved" },
  { id: "queen",    label: "Люди Королевы",        hex: "#e11d48", icon: "fa-solid fa-masks-theater" },
  { id: "monsters", label: "Твари и мутанты",      hex: "#be123c", icon: "fa-solid fa-biohazard" }
];
export const REGION_FACTION_MAP = Object.fromEntries(REGION_FACTIONS.map((f) => [f.id, f]));

export const REGION_HAZE_LEVELS = [
  { id: "none",   label: "Без Дымки",     hex: "#64748b", icon: "fa-solid fa-wind" },
  { id: "normal", label: "Обычная Дымка", hex: "#a855f7", icon: "fa-solid fa-smog" },
  { id: "deep",   label: "Густая Дымка",  hex: "#c026d3", icon: "fa-solid fa-radiation" }
];
export const REGION_HAZE_MAP = Object.fromEntries(REGION_HAZE_LEVELS.map((h) => [h.id, h]));

export const REGION_FILL_STYLES = [
  { id: "solid",   label: "Сплошная",   icon: "fa-solid fa-square" },
  { id: "hatch",   label: "Штриховка",  icon: "fa-solid fa-grip-lines" },
  { id: "dots",    label: "Точки",      icon: "fa-solid fa-braille" },
  { id: "outline", label: "Контур",     icon: "fa-regular fa-square" }
];
export const REGION_FILL_STYLE_MAP = Object.fromEntries(REGION_FILL_STYLES.map((f) => [f.id, f]));

export const REGION_COLORS = [
  { id: "brass",   label: "Латунь",       hex: "#c99a4a" },
  { id: "emerald", label: "Изумруд",      hex: "#3fb96d" },
  { id: "octarine",label: "Октарин",      hex: "#a855f7" },
  { id: "crimson", label: "Алый",         hex: "#e11d48" },
  { id: "amber",   label: "Янтарь",       hex: "#f97316" },
  { id: "azure",   label: "Лазурь",       hex: "#38bdf8" },
  { id: "silver",  label: "Серебро",      hex: "#cbd5e1" },
  { id: "slate",   label: "Сланцевый",    hex: "#64748b" }
];

export const REGION_RESOURCES = [
  { id: "meds",       label: "Медикаменты и травы", short: "Медикаменты", icon: "fa-solid fa-kit-medical",   hex: "#4ade80", glyph: "+" },
  { id: "provisions", label: "Провизия и вода",     short: "Провизия",    icon: "fa-solid fa-wheat-awn",     hex: "#eab308", glyph: "П" },
  { id: "alchemy",    label: "Спирт и алхимия",     short: "Алхимия",     icon: "fa-solid fa-flask",         hex: "#38bdf8", glyph: "А" },
  { id: "craft",      label: "Стройматериалы",      short: "Стройка",     icon: "fa-solid fa-hammer",        hex: "#c89b54", glyph: "С" },
  { id: "metal",      label: "Металл и свинец",     short: "Металл",      icon: "fa-solid fa-cubes-stacked", hex: "#94a3b8", glyph: "М" },
  { id: "glass",      label: "Стекло и механизмы",  short: "Стекло",      icon: "fa-solid fa-gears",         hex: "#60a5fa", glyph: "З" },
  { id: "delerium",   label: "Делериум",            short: "Делериум",    icon: "fa-solid fa-gem",           hex: "#c084fc", glyph: "Д" },
  { id: "meteoric",   label: "Метеоритное железо",  short: "Мет. железо", icon: "fa-solid fa-meteor",        hex: "#f97316", glyph: "Ж" },
  { id: "lily",       label: "Жуткие лилии",        short: "Лилии",       icon: "fa-solid fa-seedling",      hex: "#a855f7", glyph: "Л" },
  { id: "trophies",   label: "Трофеи тварей",       short: "Трофеи",      icon: "fa-solid fa-skull",         hex: "#f43f5e", glyph: "Т" },
  { id: "relics",     label: "Реликвии / Артефакты",short: "Реликвии",    icon: "fa-solid fa-crown",         hex: "#facc15", glyph: "Р" }
];
export const REGION_RESOURCE_MAP = Object.fromEntries(REGION_RESOURCES.map((r) => [r.id, r]));

export const REGION_COLOR_MODES = [
  { id: "status",  label: "По разведке" },
  { id: "faction", label: "По фракциям" },
  { id: "custom",  label: "Свой цвет" }
];

/**
 * 11 официальных районов Драккенхейма (калибровка по официальной карте 2000×2000).
 */
export const OFFICIAL_DRAKKENHEIM_REGIONS = [
  {
    presetId: "castle_drakken",
    name: "Замок Драккен",
    zone: "Внутренний город • Цитадель",
    status: "deadly",
    faction: "monsters",
    hazeLevel: "deep",
    color: "#c99a4a",
    fillStyle: "hatch",
    fillOpacity: 0.24,
    resources: ["relics", "delerium"],
    customResources: [],
    publicNotes: "Королевская цитадель на утёсе над городом. Окутана плотной октариновой Дымкой.",
    gmNotes: "Эндгейм-зона (11–16 ур.). Трон Драккенхейма, королевские регалии, гаргульи и боссы кампании.",
    points: [
      [0.486, 0.215], [0.556, 0.158], [0.628, 0.188],
      [0.644, 0.270], [0.592, 0.296], [0.500, 0.285], [0.474, 0.248]
    ]
  },
  {
    presetId: "queens_park_garden",
    name: "Сады Парка Королев",
    zone: "Внутренний город",
    status: "unexplored",
    faction: "monsters",
    hazeLevel: "deep",
    color: "#3fb96d",
    fillStyle: "solid",
    fillOpacity: 0.22,
    resources: ["lily", "meds"],
    customResources: [],
    publicNotes: "Заросший мутировавшей флорой и октариновым плющом королевский парк на северо-западе Внутреннего города.",
    gmNotes: "Главный источник Жутких лилий. Внутри Грот и смертоносная растительность.",
    points: [
      [0.366, 0.300], [0.474, 0.248], [0.500, 0.285],
      [0.494, 0.376], [0.418, 0.398], [0.354, 0.354]
    ]
  },
  {
    presetId: "old_town",
    name: "Старый Город",
    zone: "Внутренний город",
    status: "unexplored",
    faction: "none",
    hazeLevel: "normal",
    color: "#a855f7",
    fillStyle: "solid",
    fillOpacity: 0.20,
    resources: ["delerium", "relics", "glass"],
    customResources: [],
    publicNotes: "Древние кварталы знати под стенами Замка Драккен. Узкие улочки и полуразрушенные особняки.",
    gmNotes: "Здесь находятся Площадь Резни, Усадьба Кляйнберга и вход в Цистерну Старого Города.",
    points: [
      [0.500, 0.285], [0.592, 0.296], [0.644, 0.270], [0.688, 0.352],
      [0.668, 0.392], [0.572, 0.402], [0.504, 0.430], [0.494, 0.376]
    ]
  },
  {
    presetId: "middle_ward",
    name: "Средний квартал",
    zone: "Внутренний город",
    status: "unexplored",
    faction: "none",
    hazeLevel: "normal",
    color: "#c99a4a",
    fillStyle: "solid",
    fillOpacity: 0.20,
    resources: ["craft", "glass", "metal"],
    customResources: [],
    publicNotes: "Бывший торговый и ремесленный центр города у Врат Пастуха и Рыночной площади.",
    gmNotes: "Гарнизон Драккенхейма, Рыночная площадь, Башня с Часами и Театр Розы.",
    points: [
      [0.314, 0.326], [0.366, 0.300], [0.354, 0.354], [0.418, 0.398],
      [0.494, 0.376], [0.504, 0.430], [0.520, 0.468], [0.445, 0.482],
      [0.368, 0.492], [0.285, 0.484], [0.268, 0.425]
    ]
  },
  {
    presetId: "temple_ward",
    name: "Храмовый квартал",
    zone: "Внутренний город",
    status: "unexplored",
    faction: "silver",
    hazeLevel: "normal",
    color: "#cbd5e1",
    fillStyle: "solid",
    fillOpacity: 0.20,
    resources: ["relics", "meds"],
    customResources: [],
    publicNotes: "Юго-западный квартал Внутреннего города вокруг величественного Собора Св. Витрувия.",
    gmNotes: "Зона интересов Серебряного Ордена и Падающего Огня. Внутри Собор Св. Витрувия.",
    points: [
      [0.285, 0.484], [0.368, 0.492], [0.445, 0.482], [0.496, 0.488],
      [0.465, 0.568], [0.422, 0.642], [0.348, 0.602], [0.300, 0.548]
    ]
  },
  {
    presetId: "south_ward",
    name: "Южный квартал",
    zone: "Внутренний город",
    status: "unexplored",
    faction: "none",
    hazeLevel: "normal",
    color: "#38bdf8",
    fillStyle: "solid",
    fillOpacity: 0.20,
    resources: ["provisions", "alchemy", "craft"],
    customResources: [],
    publicNotes: "Заречный квартал Внутреннего города на восточном берегу реки Дранн рядом с Кратером.",
    gmNotes: "Здесь расположен Монастырь Святой Селины и выходы к Вратам Чемпионов.",
    points: [
      [0.504, 0.488], [0.576, 0.456], [0.582, 0.568], [0.548, 0.602],
      [0.458, 0.662], [0.432, 0.635], [0.474, 0.565]
    ]
  },
  {
    presetId: "the_crater_zone",
    name: "Кратер (Эпицентр)",
    zone: "Эпицентр",
    status: "deadly",
    faction: "monsters",
    hazeLevel: "deep",
    color: "#c026d3",
    fillStyle: "hatch",
    fillOpacity: 0.28,
    resources: ["delerium", "meteoric"],
    customResources: ["Жеоды делериума"],
    publicNotes: "Гигантская светящаяся воронка от падения метеорита. Смертельная Густая Дымка и нестабильная магия.",
    gmNotes: "Крайне высокий риск заражения. Источник крупнейших кристаллов и жеод делериума.",
    points: [
      [0.576, 0.456], [0.668, 0.448], [0.718, 0.498],
      [0.712, 0.574], [0.642, 0.598], [0.582, 0.568]
    ]
  },
  {
    presetId: "kingside",
    name: "Кингсайд",
    zone: "Внешний город",
    status: "unexplored",
    faction: "none",
    hazeLevel: "normal",
    color: "#f97316",
    fillStyle: "solid",
    fillOpacity: 0.19,
    resources: ["provisions", "alchemy", "craft"],
    customResources: [],
    publicNotes: "Северо-восточное предместье вдоль Королевской дороги за северным берегом реки Дранн.",
    gmNotes: "Трактир «Чёрный бивень» (временная петля делериума) и дорога к Королевским вратам.",
    points: [
      [0.644, 0.270], [0.735, 0.228], [0.908, 0.282],
      [0.790, 0.348], [0.668, 0.392], [0.688, 0.352]
    ]
  },
  {
    presetId: "the_sprawl",
    name: "Разрастание (The Sprawl)",
    zone: "Внешний город",
    status: "rumors",
    faction: "lantern",
    hazeLevel: "normal",
    color: "#3fb96d",
    fillStyle: "solid",
    fillOpacity: 0.19,
    resources: ["craft", "meds", "provisions"],
    customResources: [],
    publicNotes: "Обширные западные трущобы и пригороды за стенами. Частая зона стартовых вылазок и патрулей.",
    gmNotes: "Здесь находятся Таверна «Крысиное Гнездо», Поместье Рид (севернее), Переправа Стика (южнее) и подходы к Вратам Пастуха.",
    points: [
      [0.140, 0.336], [0.314, 0.326], [0.268, 0.425], [0.285, 0.484],
      [0.348, 0.602], [0.422, 0.642], [0.398, 0.745],
      [0.245, 0.720], [0.135, 0.578], [0.095, 0.448]
    ]
  },
  {
    presetId: "the_spokes",
    name: "Спицы (The Spokes)",
    zone: "Внешний город",
    status: "rumors",
    faction: "queen",
    hazeLevel: "normal",
    color: "#e11d48",
    fillStyle: "solid",
    fillOpacity: 0.19,
    resources: ["metal", "delerium", "trophies"],
    customResources: [],
    publicNotes: "Юго-восточные предместья вдоль Пути Чемпионов — главный путь со стороны деревни Эмбервуд.",
    gmNotes: "Часовня Св. Бренны, Кузница на Шраме, Улица Баклдаун (Прогнутый Ряд). Высокая активность банд Королевы Воров.",
    points: [
      [0.548, 0.602], [0.582, 0.568], [0.642, 0.598], [0.712, 0.574],
      [0.718, 0.498], [0.668, 0.448], [0.878, 0.395], [0.912, 0.488],
      [0.818, 0.708], [0.642, 0.792], [0.452, 0.768], [0.458, 0.662]
    ]
  },
  {
    presetId: "cairn_hills",
    name: "Холмы Каирн",
    zone: "Окраины",
    status: "unexplored",
    faction: "none",
    hazeLevel: "none",
    color: "#64748b",
    fillStyle: "dots",
    fillOpacity: 0.20,
    resources: ["meds", "trophies"],
    customResources: [],
    publicNotes: "Каменистые холмы к северо-западу от города на пути к Мельнице Эккермана. Дымка здесь почти рассеивается.",
    gmNotes: "Удобные высоты для наблюдения и обходных маршрутов; встречаются стаи тварей и патрули.",
    points: [
      [0.082, 0.200], [0.355, 0.200], [0.366, 0.300],
      [0.314, 0.326], [0.140, 0.336], [0.082, 0.355]
    ]
  }
];

/**
 * 26 канонических локаций «Подземелий Драккенхейма» (калибровка по PDF стр. 211 и карте 2000×2000).
 * Сохранены все 21 ID из v1.0.3 + добавлены 5 официальных точек со стр. 211.
 * 8 стартовых точек отмечены isStarter: true.
 */
export const CANONICAL_LOCATIONS = [
  // --- 8 СТАРТОВЫХ ТОЧЕК ВНЕШНЕГО ГОРОДА (ГЛАВА 6 + ВРАТА ПАСТУХА) ---
  {
    id: "shepherds_gate",
    name: "Ворота Пастуха",
    aliases: ["Врата Пастуха"],
    zone: "Стена Внутреннего города",
    isStarter: true,
    x: 0.268,
    y: 0.425,
    icon: "extract",
    color: "lantern",
    publicNotes: "Западные ворота во Внутренний город на Пути Пастуха. Часто контролируются дозорами Капюшонов-Фонарей.",
    gmNotes: "Точка входа и досмотра (#05 на карте книги). Можно проверять пропуска, брать пошлину или устраивать стычки с патрулями."
  },
  {
    id: "rats_nest",
    name: "Таверна «Крысиное Гнездо»",
    aliases: ["Таверна Гнездо Крыс", "Крысиное Гнездо"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.208,
    y: 0.462,
    icon: "skull",
    color: "queen",
    publicNotes: "Заброшенная таверна в Разрастании у Пути Пастуха, под которой зияет провал в глубокую нору.",
    gmNotes: "Логово стаи крысолюдов и Крысиного Принца (#06). Идеальная стартовая вылазка за осколками делериума."
  },
  {
    id: "st_brenna",
    name: "Часовня Св. Бренны",
    aliases: ["Часовня Святой Бренны"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.628,
    y: 0.745,
    icon: "star",
    color: "silver",
    publicNotes: "Полуразрушенная часовня в Спицах со склепом под алтарём. Место паломничества и поиска святых реликвий.",
    gmNotes: "В катакомбах хранится Скипетр Св. Витувио (#20); Серебряный Орден и Падающий Огонь охотятся за ним."
  },
  {
    id: "reed_manor",
    name: "Поместье Рид (Заросший Особняк)",
    aliases: ["Поместье Рид (Reed Manor)", "Поместье Рид", "Заросший Особняк"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.310,
    y: 0.242,
    icon: "tower",
    color: "academy",
    publicNotes: "Особняк с кованой оградой и заросшим двором к северу от Дороги Академии, окутанный слабым октариновым сиянием.",
    gmNotes: "Резиденция Оскара Йорена (#07) — опального алхимика, варящего зелья и Воду Очищения за высокую цену."
  },
  {
    id: "sticks_ferry",
    name: "Переправа Стика",
    aliases: ["Stick's Ferry"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.394,
    y: 0.692,
    icon: "extract",
    color: "gold",
    publicNotes: "Обветшалый причал и паромная переправа через реку Дранн на южной окраине Разрастания.",
    gmNotes: "Опасная переправа (#08), позволяющая обойти мосты Внутреннего города. Возможны встречи с контрабандистами и тварями из реки."
  },
  {
    id: "black_ivory_inn",
    name: "Трактир «Чёрный бивень»",
    aliases: ["Трактир «Чёрная Слоновая Кость»", "Таверна Черный Бивень", "Гостиница «Чёрный бивень»"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.785,
    y: 0.322,
    icon: "quest",
    color: "academy",
    publicNotes: "Странно уцелевший трактир в Кингсайде, из окон которого иногда слышна музыка и приглушённый смех.",
    gmNotes: "Временная аномалия делериума (#17 — петля последнего вечера перед падением метеорита). Потайной ход контрабандистов в подвале."
  },
  {
    id: "buckledown_row",
    name: "Улица Баклдаун (Прогнутый Ряд)",
    aliases: ["Улица Баклдаун (Buckledown Row)", "Прогнутый Ряд", "Улица Баклдаун"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.785,
    y: 0.475,
    icon: "flag",
    color: "queen",
    publicNotes: "Криминальный район руин в Спицах с нелегальными боями, подпольным рынком и логовами банд.",
    gmNotes: "Территория Людей Королевы Воров (#18). Здесь можно сбывать лут без лишних вопросов или попасть в засаду."
  },
  {
    id: "smithy_on_the_scar",
    name: "Кузница на Шраме",
    aliases: ["Smithy on the Scar"],
    zone: "Внешний город • Стартовая",
    isStarter: true,
    x: 0.690,
    y: 0.605,
    icon: "crystal",
    color: "gold",
    publicNotes: "Разрушенная кузница у глубокого разлома земли в Спицах, где находят редкое метеоритное железо.",
    gmNotes: "Охраняется железными и делериумными тварями / Железнорукими (#19). Источник метеоритного железа для Т3-крафта."
  },

  // --- ОСТАЛЬНЫЕ ГОРОДСКИЕ ВРАТА ---
  {
    id: "college_gate",
    name: "Колледжные ворота",
    aliases: ["Врата Академии"],
    zone: "Стена Внутреннего города",
    isStarter: false,
    x: 0.314,
    y: 0.326,
    icon: "extract",
    color: "academy",
    publicNotes: "Северо-западные ворота на Дороге Академии, ведущие к Парку Королев и Бескрайней Башне.",
    gmNotes: "Врата #01. Часто используются магами Аметистовой Академии или закрыты магическими печатями."
  },
  {
    id: "kings_gate",
    name: "Королевские врата",
    aliases: ["Ворота Короля"],
    zone: "Стена Внутреннего города",
    isStarter: false,
    x: 0.688,
    y: 0.352,
    icon: "extract",
    color: "silver",
    publicNotes: "Массивные укреплённые ворота на Королевской дороге, ведущие из Кингсайда в Старый Город.",
    gmNotes: "Врата #02. Охраняются сильным гарнизоном или монстрами. Одна из главных точек прорыва во Внутренний город."
  },
  {
    id: "champions_gate",
    name: "Врата Чемпионов",
    aliases: ["Ворота Чампионов", "Ворота Чемпионов"],
    zone: "Стена Внутреннего города",
    isStarter: false,
    x: 0.548,
    y: 0.592,
    icon: "extract",
    color: "flame",
    publicNotes: "Южные ворота на Пути Чемпионов, ведущие в сторону Южного квартала и Кратера.",
    gmNotes: "Врата #03. Через них часто проходят паломники Падающего Огня. Густая Дымка совсем рядом."
  },
  {
    id: "temple_gate",
    name: "Храмовые врата",
    aliases: ["Храмовые Ворота"],
    zone: "Стена Внутреннего города",
    isStarter: false,
    x: 0.348,
    y: 0.602,
    icon: "extract",
    color: "silver",
    publicNotes: "Юго-западные ворота в стене, открывающие путь прямо в Храмовый квартал.",
    gmNotes: "Врата #04. Ключевой проход для экспедиций к Собору Св. Витрувия."
  },

  // --- ПРОЧИЕ ЛОКАЦИИ ВНЕШНЕГО И ВНУТРЕННЕГО ГОРОДА ---
  {
    id: "red_lion_hotel",
    name: "Гостиница «Красный Лев»",
    aliases: ["Красный Лев"],
    zone: "Внешний город",
    isStarter: false,
    x: 0.258,
    y: 0.538,
    icon: "shield",
    color: "slate",
    publicNotes: "Многоэтажное каменное здание у старого торгового квартала Разрастания. Удобный ориентир и потенциальное укрытие.",
    gmNotes: "Внутри засели рейдеры или нежить; верхние этажи дают отличный обзор Внешнего города."
  },
  {
    id: "drakkenheim_garrison",
    name: "Гарнизон Драккенхейма",
    aliases: ["Казармы гарнизона"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.304,
    y: 0.398,
    icon: "flag",
    color: "lantern",
    publicNotes: "Укреплённые казармы городской стражи сразу за западной стеной в Среднем квартале.",
    gmNotes: "Укрепление фракции (#09) — оплот Капюшонов-Фонарей внутри стен города."
  },
  {
    id: "market_square",
    name: "Рыночная площадь",
    aliases: ["Рынок"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.452,
    y: 0.435,
    icon: "chest",
    color: "gold",
    publicNotes: "Огромная заваленная обломками площадь в Среднем квартале, полная заброшенных лавок и повозок.",
    gmNotes: "Богатый лут (#15: древесина, ткань, стекло), но открытое пространство и высокий риск встретить патрули мутантов."
  },
  {
    id: "clocktower",
    name: "Башня с Часами",
    aliases: ["Часовая Башня", "Космологическая Часовая Башня"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.520,
    y: 0.440,
    icon: "tower",
    color: "lantern",
    publicNotes: "Высочайшая дозорная башня у главного моста через реку Дранн — идеальный ориентир в тумане Дымки.",
    gmNotes: "Охраняется гарпиями/крылатыми тварями (#12); стратегический наблюдательный пункт для Капюшонов-Фонарей."
  },
  {
    id: "rose_theater",
    name: "Театр Роз (Двор Воров)",
    aliases: ["Театр Розы", "Театр Роз"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.312,
    y: 0.502,
    icon: "flag",
    color: "queen",
    publicNotes: "Роскошный некогда театр в западной части Внутреннего города, ставший тайной ставкой Королевы Воров.",
    gmNotes: "Вход по паролю или приглашению (#21). Игры интриг, заложники и хранилище контрабанды."
  },
  {
    id: "cathedral_vitruvio",
    name: "Собор Св. Витрувия",
    aliases: ["Собор Святого Витрувио", "Собор Св. Витрувио"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.392,
    y: 0.495,
    icon: "flag",
    color: "silver",
    publicNotes: "Величественный полуразрушенный собор в центре Храмового квартала с огромными витражами.",
    gmNotes: "Оплот борьбы Серебряного Ордена и Падающего Огня (#11); внутри хранятся реликвии и могущественная нежить."
  },
  {
    id: "st_selina",
    name: "Монастырь Св. Селины",
    aliases: ["Монастырь Святой Селины"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.478,
    y: 0.612,
    icon: "star",
    color: "flame",
    publicNotes: "Древний монастырь и кладбище в Южном квартале на берегу реки Дранн, окутанные плотной пеленой Дымки.",
    gmNotes: "Укрепление фракции (#13). Обитель могущественных тварей и древних тайн веры Священного Пламени."
  },
  {
    id: "inscrutable_tower",
    name: "Бескрайняя Башня",
    aliases: ["Непостижимая Башня"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.388,
    y: 0.338,
    icon: "flag",
    color: "academy",
    publicNotes: "Цитадель Аметистовой Академии без видимых дверей у Парка Королев, окружённая аномальными разрядами.",
    gmNotes: "Ключевая цель Аметистовой Академии (#10). Внутри — магические конструкты, порталы и древние архивы."
  },
  {
    id: "queens_park",
    name: "Парк Королев (Сады)",
    aliases: ["Сад Парка Королев", "Сады Парка Королев"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.435,
    y: 0.340,
    icon: "crystal",
    color: "lantern",
    publicNotes: "Заросший мутировавшим плющом и октариновыми цветами королевский парк.",
    gmNotes: "Единственный надёжный источник Жутких лилий. Грот и мутировавшая флора крайне смертельны."
  },
  {
    id: "the_cistern",
    name: "Цистерна (Канализация)",
    aliases: ["Цистерна Старого Города"],
    zone: "Подземелья",
    isStarter: false,
    x: 0.565,
    y: 0.405,
    icon: "skull",
    color: "lantern",
    publicNotes: "Гигантские затопленные коллекторы под Старым Городом — скрытый путь под стенами в обход ворот.",
    gmNotes: "Логово слизей, крысолюдов и Герцогини (аболета). Позволяет пробираться во Внутренний город в обход патрулей."
  },
  {
    id: "slaughterstone_square",
    name: "Площадь Палача (Бойни)",
    aliases: ["Площадь Резни"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.595,
    y: 0.372,
    icon: "skull",
    color: "queen",
    publicNotes: "Мрачная площадь казней в Старом Городе, по которой бродит исполинский Голем-Палач.",
    gmNotes: "В центре — неуязвимый страж-палач (#14). Смертельная ловушка для неосторожных рейдеров."
  },
  {
    id: "kleinberg_estate",
    name: "Усадьба Кляйнберга",
    aliases: ["Усадьба Кляйнберг"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.602,
    y: 0.295,
    icon: "tower",
    color: "academy",
    publicNotes: "Роскошное некогда поместье дворян в северной части Старого Города под самым утёсом Замка.",
    gmNotes: "Опасная локация Старого Города (#16), искажённая магией делериума."
  },
  {
    id: "castle_drakken",
    name: "Замок Драккен",
    aliases: ["Castle Drakken"],
    zone: "Внутренний город",
    isStarter: false,
    x: 0.562,
    y: 0.212,
    icon: "tower",
    color: "gold",
    publicNotes: "Королевская цитадель на утёсе над городом, в залах которой скрывается Трон Драккенхейма.",
    gmNotes: "Эндгейм-локация (11–16 ур.): Густая Дымка, королевские регалии, гаргульи и боссы кампании."
  },
  {
    id: "the_crater",
    name: "Кратер (Эпицентр)",
    aliases: ["Кратер"],
    zone: "Эпицентр",
    isStarter: false,
    x: 0.640,
    y: 0.515,
    icon: "crystal",
    color: "academy",
    publicNotes: "Исполинская светящаяся воронка от метеорита — источник всей Дымки и гигантских жеод делериума.",
    gmNotes: "Смертельная Густая Дымка, аномалии и делериумные Жеоды (для выноса нужен Кейс для Жеоды из Убежища!)."
  }
];

export const DEFAULT_MAP_SCALES = {
  drakkenheim: 2.5,  // ширина карты города в милях (калибруется ГМом под масштаб)
  emberwood:   0.5,  // ширина карты деревни Эмбервуд в милях
  outskirts:   18.0  // ширина региональной карты окрестностей в милях
};

export const TRAVEL_PACES = [
  { id: "stealth", label: "Скрытно / Осторожно", mph: 2, hint: "2 мили/ч (можно использовать Скрытность)" },
  { id: "normal",  label: "Обычный шаг",         mph: 3, hint: "3 мили/ч (стандартный темп D&D)" },
  { id: "fast",    label: "Ускоренный марш",     mph: 4, hint: "4 мили/ч (−5 к Пассивной Внимательности)" }
];

export function createDefaultMapState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    scales: { ...DEFAULT_MAP_SCALES },
    activeTime: "day", // "day" | "night" (применяется к Драккенхейму)
    party: {
      drakkenheim: { placed: false, x: 0.72, y: 0.56, visibleToPlayers: true },
      emberwood:   { placed: false, x: 0.50, y: 0.50, visibleToPlayers: true },
      outskirts:   { placed: false, x: 0.50, y: 0.50, visibleToPlayers: true }
    },
    pins: {
      drakkenheim: [],
      emberwood: [],
      outskirts: []
    },
    routes: {
      drakkenheim: [],
      emberwood: [],
      outskirts: []
    },
    regions: {
      drakkenheim: []
    },
    // Две раздельные сохранённые маски Дымки (векторные нормализованные штрихи 0..1)
    haze: {
      day: [],
      night: []
    }
  };
}
