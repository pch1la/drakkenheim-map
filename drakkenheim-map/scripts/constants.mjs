/**
 * Drakkenheim Tactical Map — Константы, иконки, палитры, канонические локации и дефолтное состояние.
 * Совместимость: Foundry VTT v14.x
 */

export const MODULE_ID = "drakkenheim-map";
export const SOCKET_NAME = `module.${MODULE_ID}`;

export const MAP_TABS = [
  {
    id: "drakkenheim",
    name: "Драккенхейм",
    subtitle: "Руины города • День/Ночь • Дымка",
    icon: "fa-solid fa-city",
    supportsNight: true,
    supportsHaze: true,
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
    settingDay: "mapOutskirts",
    settingNight: null,
    defaultDay: "modules/drakkenheim-map/assets/outskirts.webp",
    defaultNight: null
  }
];

export const MAP_TAB_MAP = Object.fromEntries(MAP_TABS.map((t) => [t.id, t]));

export const PIN_ICONS = [
  { id: "skull",   label: "Опасность",    icon: "fa-solid fa-skull" },
  { id: "chest",   label: "Лут / Схрон",  icon: "fa-solid fa-box-open" },
  { id: "quest",   label: "Слух / Вопрос", icon: "fa-solid fa-question" },
  { id: "extract", label: "Точка выхода", icon: "fa-solid fa-door-open" },
  { id: "flag",    label: "Фракция",      icon: "fa-solid fa-flag" },
  { id: "star",    label: "Квест / Цель", icon: "fa-solid fa-star" },
  { id: "shield",  label: "Укрытие",      icon: "fa-solid fa-shield-halved" },
  { id: "crystal", label: "Делериум",     icon: "fa-solid fa-gem" },
  { id: "tower",   label: "Локация",      icon: "fa-solid fa-chess-rook" },
  { id: "camp",    label: "Лагерь / Хаб", icon: "fa-solid fa-fire" }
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

/**
 * 21 каноническая локация «Подземелий Драккенхейма» для быстрой расстановки ГМом.
 */
export const CANONICAL_LOCATIONS = [
  {
    id: "shepherds_gate",
    name: "Ворота Пастуха",
    zone: "Внешний город",
    icon: "extract",
    color: "lantern",
    publicNotes: "Главные восточные ворота во Внешний город со стороны Эмбервуда. Часто контролируются дозорами Капюшонов-Фонарей.",
    gmNotes: "Точка входа и досмотра. Можно проверять пропуска, брать пошлину или устраивать стычки с патрулями."
  },
  {
    id: "rats_nest",
    name: "Таверна «Крысиное Гнездо»",
    zone: "Внешний город",
    icon: "skull",
    color: "queen",
    publicNotes: "Заброшенная таверна в руинах Внешнего города, под которой зияет провал в глубокую нору.",
    gmNotes: "Логово стаи крысолюдов и Крысиного Принца. Отличная стартовая вылазка за осколками делериума."
  },
  {
    id: "st_brenna",
    name: "Часовня Св. Бренны",
    zone: "Внешний город",
    icon: "star",
    color: "silver",
    publicNotes: "Полуразрушенная часовня со склепом под алтарём. Место паломничества и поиска святых реликвий.",
    gmNotes: "В катакомбах хранится Скипетр Св. Витувио; фракции (Серебряный Орден и Падающий Огонь) охотятся за ним."
  },
  {
    id: "black_ivory_inn",
    name: "Трактир «Чёрная Слоновая Кость»",
    zone: "Внешний город",
    icon: "quest",
    color: "academy",
    publicNotes: "Странно уцелевший трактир, из окон которого иногда слышна музыка и приглушённый смех.",
    gmNotes: "Временная аномалия делериума (петля последнего вечера перед падением метеорита). Потайной ход контрабандистов в подвале."
  },
  {
    id: "buckledown_row",
    name: "Улица Баклдаун (Buckledown Row)",
    zone: "Внешний город",
    icon: "flag",
    color: "queen",
    publicNotes: "Криминальный район руин с нелегальными боями, подпольным рынком и логовами банд.",
    gmNotes: "Территория Людей Королевы Воров. Здесь можно сбывать лут без лишних вопросов или попасть в засаду."
  },
  {
    id: "smithy_on_the_scar",
    name: "Кузница на Шраме",
    zone: "Внешний город",
    icon: "crystal",
    color: "gold",
    publicNotes: "Разрушенная кузница у глубокого разлома земли, где находят редкое метеоритное железо.",
    gmNotes: "Охраняется железными и делериумными тварями / Железнорукими. Источник метеоритного железа для Т3-крафта."
  },
  {
    id: "market_square",
    name: "Рыночная площадь",
    zone: "Внешний город",
    icon: "chest",
    color: "gold",
    publicNotes: "Огромная заваленная обломками площадь, полная заброшенных лавок и брошенных повозок.",
    gmNotes: "Богатый лут (древесина, ткань, стекло), но открытое пространство и высокий риск встретить патрули мутантов."
  },
  {
    id: "red_lion_hotel",
    name: "Гостиница «Красный Лев»",
    zone: "Внешний город",
    icon: "shield",
    color: "slate",
    publicNotes: "Многоэтажное каменное здание у старого торгового квартала. Удобный ориентир и потенциальное укрытие.",
    gmNotes: "Внутри засели рейдеры или нежить; верхние этажи дают отличный обзор Внешнего города."
  },
  {
    id: "reed_manor",
    name: "Поместье Рид (Reed Manor)",
    zone: "Внешний город",
    icon: "tower",
    color: "academy",
    publicNotes: "Особняк с кованой оградой и заросшим двором, окутанный слабым октариновым сиянием.",
    gmNotes: "Резиденция Оскара Йорена — опального алхимика, варящего зелья и Воду Очищения за высокую цену."
  },
  {
    id: "kings_gate",
    name: "Королевские врата",
    zone: "Стена Внутреннего города",
    icon: "extract",
    color: "silver",
    publicNotes: "Массивные укреплённые ворота, ведущие к мосту во Внутренний город.",
    gmNotes: "Охраняются сильным гарнизоном или монстрами. Одна из главных точек прорыва во Внутренний город."
  },
  {
    id: "champions_gate",
    name: "Врата Чемпионов",
    zone: "Стена Внутреннего города",
    icon: "extract",
    color: "flame",
    publicNotes: "Южные ворота, ведущие в сторону Храмового квартала и Парка Королев.",
    gmNotes: "Через них часто проходят паломники Падающего Огня. Густая Дымка близко."
  },
  {
    id: "the_cistern",
    name: "Цистерна (Канализация)",
    zone: "Подземелья",
    icon: "skull",
    color: "lantern",
    publicNotes: "Гигантские затопленные коллекторы под городом — скрытый путь под стенами в обход ворот.",
    gmNotes: "Логово слизей, крысолюдов и Герцогини (аболета). Позволяет пробираться во Внутренний город в обход патрулей."
  },
  {
    id: "queens_park",
    name: "Парк Королев (Сады)",
    zone: "Внутренний город",
    icon: "crystal",
    color: "lantern",
    publicNotes: "Заросший мутировавшим плющом и октариновыми цветами королевский парк.",
    gmNotes: "Единственный надёжный источник Жутких лилий (eldritch_lily). Грот и мутировавшая флора крайне смертельны."
  },
  {
    id: "clocktower",
    name: "Башня с Часами",
    zone: "Внутренний город",
    icon: "tower",
    color: "lantern",
    publicNotes: "Высочайшая дозорная башня в центре города — идеальный ориентир в тумане Дымки.",
    gmNotes: "Охраняется гарпиями/крылатыми тварями; стратегический наблюдательный пункт для Капюшонов-Фонарей."
  },
  {
    id: "cathedral_vitruvio",
    name: "Собор Св. Витрувия",
    zone: "Внутренний город",
    icon: "flag",
    color: "silver",
    publicNotes: "Величественный полуразрушенный собор с осквернённым нефом и огромными витражами.",
    gmNotes: "Оплот борьбы Серебряного Ордена и Падающего Огня; внутри хранятся реликвии и могущественная нежить."
  },
  {
    id: "inscrutable_tower",
    name: "Бескрайняя Башня",
    zone: "Внутренний город",
    icon: "flag",
    color: "academy",
    publicNotes: "Цитадель Аметистовой Академии без видимых дверей, окружённая аномальными разрядами.",
    gmNotes: "Ключевая цель Аметистовой Академии. Внутри — магические конструкты, порталы и древние архивы."
  },
  {
    id: "slaughterstone_square",
    name: "Площадь Палача (Бойни)",
    zone: "Внутренний город",
    icon: "skull",
    color: "queen",
    publicNotes: "Мрачная площадь казней, по которой бродит исполинский Голем-Палач.",
    gmNotes: "В центре — неуязвимый страж-палач. Смертельная ловушка для неосторожных рейдеров."
  },
  {
    id: "st_selina",
    name: "Монастырь Св. Селины",
    zone: "Внутренний город",
    icon: "star",
    color: "flame",
    publicNotes: "Древний монастырь и кладбище, окутанные плотной пеленой Дымки.",
    gmNotes: "Обитель могущественных тварей и древних тайн веры Священного Пламени."
  },
  {
    id: "rose_theater",
    name: "Театр Роз (Двор Воров)",
    zone: "Внутренний город",
    icon: "flag",
    color: "queen",
    publicNotes: "Роскошный некогда театр, ставший тайной ставкой Королевы Воров.",
    gmNotes: "Вход по паролю или приглашению. Игры интриг, заложники и хранилище контрабанды."
  },
  {
    id: "castle_drakken",
    name: "Замок Драккен",
    zone: "Внутренний город",
    icon: "tower",
    color: "gold",
    publicNotes: "Королевская цитадель на утёсе над городом, в залах которой скрывается Трон Драккенхейма.",
    gmNotes: "Эндгейм-локация (11–16 ур.): Густая Дымка, королевские регалии, гаргульи и боссы кампании."
  },
  {
    id: "the_crater",
    name: "Кратер (Эпицентр)",
    zone: "Эпицентр",
    icon: "crystal",
    color: "academy",
    publicNotes: "Исполинская светящаяся воронка от метеорита — источник всей Дымки и гигантских жеод делериума.",
    gmNotes: "Смертельная Густая Дымка, аномалии и делериумные Жеоды (для выноса нужен Кейс для Жеоды из Убежища!)."
  }
];

export function createDefaultMapState() {
  return {
    schemaVersion: 1,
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
    // Две раздельные сохранённые маски Дымки (векторные нормализованные штрихи 0..1)
    haze: {
      day: [],
      night: []
    }
  };
}
