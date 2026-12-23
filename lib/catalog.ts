// Справочник брендов, моделей, деталей и городов.
// Чтобы добавить модель — просто допишите её в нужный список.

export const OTHER_MODEL = 'Другая модель';
export const OTHER_BRAND = 'Другой бренд';
export const PHONE_FOR_PARTS = 'Телефон на разбор';

const iphones = [
  'iPhone 18 Pro Max', 'iPhone 18 Pro', 'iPhone Duo',
  'iPhone 17 Pro Max', 'iPhone 17 Pro', 'iPhone Air', 'iPhone 17',
  'iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 16 Plus', 'iPhone 16', 'iPhone 16e',
  'iPhone 15 Pro Max', 'iPhone 15 Pro', 'iPhone 15 Plus', 'iPhone 15',
  'iPhone 14 Pro Max', 'iPhone 14 Pro', 'iPhone 14 Plus', 'iPhone 14',
  'iPhone 13 Pro Max', 'iPhone 13 Pro', 'iPhone 13', 'iPhone 13 mini',
  'iPhone 12 Pro Max', 'iPhone 12 Pro', 'iPhone 12', 'iPhone 12 mini',
  'iPhone 11 Pro Max', 'iPhone 11 Pro', 'iPhone 11',
  'iPhone SE (2022)', 'iPhone SE (2020)',
  'iPhone XS Max', 'iPhone XS', 'iPhone XR', 'iPhone X',
  'iPhone 8 Plus', 'iPhone 8', 'iPhone 7 Plus', 'iPhone 7',
  'iPhone 6s Plus', 'iPhone 6s', 'iPhone 6 Plus', 'iPhone 6', 'iPhone SE (2016)',
  'iPad Pro 13"', 'iPad Pro 12.9"', 'iPad Pro 11"', 'iPad Air', 'iPad mini', 'iPad (10-го пок.)', 'iPad (9-го пок.)',
  'Apple Watch Ultra', 'Apple Watch Series 10', 'Apple Watch Series 9', 'Apple Watch Series 8',
  'Apple Watch Series 7', 'Apple Watch SE', 'Apple Watch Series 6',
];

const samsung = [
  'Galaxy S25 Ultra', 'Galaxy S25+', 'Galaxy S25', 'Galaxy S24 Ultra', 'Galaxy S24+', 'Galaxy S24', 'Galaxy S24 FE',
  'Galaxy S23 Ultra', 'Galaxy S23+', 'Galaxy S23', 'Galaxy S23 FE', 'Galaxy S22 Ultra', 'Galaxy S22+', 'Galaxy S22',
  'Galaxy S21 Ultra', 'Galaxy S21+', 'Galaxy S21', 'Galaxy S21 FE', 'Galaxy S20 Ultra', 'Galaxy S20+', 'Galaxy S20', 'Galaxy S20 FE',
  'Galaxy Note 20 Ultra', 'Galaxy Note 20', 'Galaxy Note 10+', 'Galaxy Note 10',
  'Galaxy Z Fold 6', 'Galaxy Z Fold 5', 'Galaxy Z Fold 4', 'Galaxy Z Flip 6', 'Galaxy Z Flip 5', 'Galaxy Z Flip 4',
  'Galaxy A56', 'Galaxy A55', 'Galaxy A54', 'Galaxy A53', 'Galaxy A52', 'Galaxy A51', 'Galaxy A50',
  'Galaxy A36', 'Galaxy A35', 'Galaxy A34', 'Galaxy A33', 'Galaxy A32', 'Galaxy A31', 'Galaxy A30',
  'Galaxy A26', 'Galaxy A25', 'Galaxy A24', 'Galaxy A23', 'Galaxy A22', 'Galaxy A21s',
  'Galaxy A16', 'Galaxy A15', 'Galaxy A14', 'Galaxy A13', 'Galaxy A12', 'Galaxy A05s', 'Galaxy A05', 'Galaxy A04', 'Galaxy A03',
  'Galaxy M34', 'Galaxy M14',
  // старые модели — их ещё много в ремонте и в прайсах поставщиков
  'Galaxy S10+', 'Galaxy S10', 'Galaxy S10e', 'Galaxy S9+', 'Galaxy S9', 'Galaxy S8+', 'Galaxy S8', 'Galaxy Note 9', 'Galaxy Note 8',
  'Galaxy A72', 'Galaxy A71', 'Galaxy A70', 'Galaxy A41', 'Galaxy A40', 'Galaxy A21', 'Galaxy A20s', 'Galaxy A20', 'Galaxy A11',
  'Galaxy A10s', 'Galaxy A10', 'Galaxy A04s', 'Galaxy A02s', 'Galaxy A02', 'Galaxy A01', 'Galaxy A7 (2018)', 'Galaxy A7',
  'Galaxy Tab A 8.0', 'Galaxy Tab A7', 'Galaxy Tab S6 Lite',
];

const xiaomi = [
  'Xiaomi 15 Ultra', 'Xiaomi 15', 'Xiaomi 14T Pro', 'Xiaomi 14T', 'Xiaomi 14 Ultra', 'Xiaomi 14',
  'Xiaomi 13T Pro', 'Xiaomi 13T', 'Xiaomi 13', 'Xiaomi 12T Pro', 'Xiaomi 12T', 'Xiaomi 12', 'Xiaomi 11T Pro', 'Xiaomi 11T',
  'Redmi Note 14 Pro+', 'Redmi Note 14 Pro', 'Redmi Note 14', 'Redmi Note 13 Pro+', 'Redmi Note 13 Pro', 'Redmi Note 13',
  'Redmi Note 12 Pro', 'Redmi Note 12', 'Redmi Note 11 Pro', 'Redmi Note 11', 'Redmi Note 10 Pro', 'Redmi Note 10', 'Redmi Note 9 Pro', 'Redmi Note 9', 'Redmi Note 8',
  'Redmi 14C', 'Redmi 13C', 'Redmi 13', 'Redmi 12C', 'Redmi 12', 'Redmi 10C', 'Redmi 10', 'Redmi 9C', 'Redmi 9A', 'Redmi 9', 'Redmi A3', 'Redmi A2',
  'Poco X7 Pro', 'Poco X7', 'Poco X6 Pro', 'Poco X6', 'Poco X5 Pro', 'Poco X5', 'Poco X3 Pro', 'Poco F6', 'Poco F5', 'Poco M6 Pro', 'Poco M5', 'Poco C65',
  'Xiaomi Mi 11', 'Xiaomi Mi 10 Pro', 'Xiaomi Mi 10 Lite', 'Xiaomi Mi 10', 'Xiaomi Mi Note 10 Pro', 'Xiaomi Mi Note 10', 'Xiaomi Mi 9',
  'Xiaomi Mi 8', 'Xiaomi Mi 6', 'Xiaomi Mi 5S', 'Xiaomi Mi Max 3', 'Xiaomi Mi Max', 'Xiaomi Mi Mix 3', 'Xiaomi Mi A2 Lite', 'Xiaomi Mi A2',
  'Redmi Note 8 Pro', 'Redmi Note 7', 'Redmi Note 6 Pro', 'Redmi Note 5', 'Redmi Note 4X', 'Redmi Note 4', 'Redmi Note 3',
  'Redmi 8', 'Redmi 7A', 'Redmi 7', 'Redmi 6A', 'Redmi 5A', 'Redmi 4 Pro', 'Redmi Go',
];

const huawei = [
  'Huawei P60 Pro', 'Huawei P50 Pro', 'Huawei P40 Pro', 'Huawei P40', 'Huawei P30 Pro', 'Huawei P30', 'Huawei P30 Lite',
  'Huawei Mate 60 Pro', 'Huawei Mate 50 Pro', 'Huawei Mate 40 Pro', 'Huawei Nova 12', 'Huawei Nova 11', 'Huawei Nova 10', 'Huawei Nova Y70',
  'Honor 200', 'Honor 90', 'Honor X9b', 'Honor X9a', 'Honor X8b', 'Honor X8a', 'Honor X7b', 'Honor X7a', 'Honor X6', 'Honor Magic 6 Pro', 'Honor 50',
  'Huawei P50', 'Huawei P20 Pro', 'Huawei P20', 'Huawei P8 Lite', 'Huawei P8', 'Huawei Mate 20 Pro', 'Huawei Mate 10 Pro', 'Huawei Mate 9 Pro',
  'Huawei Nova 8 Pro', 'Huawei Nova 8', 'Huawei Nova 7', 'Huawei Nova 6', 'Huawei Nova 5 Pro', 'Huawei Nova 5', 'Huawei Nova 2 Plus', 'Huawei Nova 2',
  'Huawei Y9', 'Huawei Y7', 'Huawei Y6 Prime', 'Huawei Y6', 'Huawei Y5', 'Huawei Y3', 'Honor 10', 'Honor 20',
];

const oppo = ['Oppo Reno 12', 'Oppo Reno 11', 'Oppo Reno 10', 'Oppo Reno 8', 'Oppo A98', 'Oppo A78', 'Oppo A58', 'Oppo A38', 'Oppo A18', 'Oppo A17', 'Oppo Find X5',
  'Oppo Reno 6', 'Oppo Reno 5', 'Oppo Reno 4', 'Oppo A77', 'Oppo A72', 'Oppo A71', 'Oppo A57', 'Oppo A37', 'Oppo A33', 'Oppo A15', 'Oppo A5', 'Oppo A3', 'Oppo A1K', 'Oppo R9 Plus'];
const vivo = ['Vivo V30', 'Vivo V29', 'Vivo V27', 'Vivo V25', 'Vivo Y36', 'Vivo Y27', 'Vivo Y22', 'Vivo Y17s', 'Vivo Y16', 'Vivo Y03',
  'Vivo V20 SE', 'Vivo Y91', 'Vivo Y55s', 'Vivo Y55', 'Vivo Y53', 'Vivo Y51', 'Vivo Y30'];
const realme = ['Realme 12 Pro+', 'Realme 12', 'Realme 11 Pro', 'Realme 11', 'Realme 10', 'Realme C67', 'Realme C55', 'Realme C53', 'Realme C35', 'Realme C30', 'Realme Note 50', 'Realme 8', 'Realme 7 Pro', 'Realme 7'];
const google = ['Pixel 9 Pro', 'Pixel 9', 'Pixel 8 Pro', 'Pixel 8', 'Pixel 7 Pro', 'Pixel 7', 'Pixel 6 Pro', 'Pixel 6', 'Pixel 4 XL', 'Pixel 4'];
const oneplus = ['OnePlus 12', 'OnePlus 11', 'OnePlus 10 Pro', 'OnePlus 9 Pro', 'OnePlus 9', 'OnePlus 8 Pro', 'OnePlus 8', 'OnePlus 7 Pro', 'OnePlus 6', 'OnePlus 5T', 'OnePlus 5', 'OnePlus 3'];
const tecno = [
  'Tecno Spark 20 Pro', 'Tecno Spark 20', 'Tecno Spark 10 Pro', 'Tecno Spark 10', 'Tecno Spark 9T', 'Tecno Spark 8 Pro', 'Tecno Spark 7', 'Tecno Spark 6', 'Tecno Spark 4',
  'Tecno Pova 6 Pro', 'Tecno Pova 5', 'Tecno Pova 4 Pro', 'Tecno Pova 4', 'Tecno Pova Neo', 'Tecno Camon 20', 'Tecno Camon 17', 'Tecno Camon 16',
];
const infinix = ['Infinix Note 40', 'Infinix Note 30', 'Infinix Hot 40', 'Infinix Hot 30', 'Infinix Hot 20', 'Infinix Smart 8', 'Infinix Smart 7'];
const nokia = ['Nokia G21', 'Nokia 6.1', 'Nokia 5.1'];
const lenovo = ['Lenovo Tab M10 Plus', 'Lenovo Tab M10', 'Lenovo Tab M8'];
const asus = ['Asus ZenFone Go', 'Asus ZenFone Max Pro M1', 'Asus ZenFone 5'];

export const BRANDS: { name: string; models: string[] }[] = [
  { name: 'Apple', models: iphones },
  { name: 'Samsung', models: samsung },
  { name: 'Xiaomi / Redmi / Poco', models: xiaomi },
  { name: 'Huawei / Honor', models: huawei },
  { name: 'Oppo', models: oppo },
  { name: 'Vivo', models: vivo },
  { name: 'Realme', models: realme },
  { name: 'Google', models: google },
  { name: 'OnePlus', models: oneplus },
  { name: 'Tecno', models: tecno },
  { name: 'Infinix', models: infinix },
  { name: 'Nokia', models: nokia },
  { name: 'Lenovo', models: lenovo },
  { name: 'Asus', models: asus },
  { name: OTHER_BRAND, models: [] },
];

export const PARTS: { name: string; aliases: string[] }[] = [
  { name: 'Дисплей', aliases: ['экран', 'модуль', 'display', 'lcd', 'oled', 'тачскрин', 'тач'] },
  { name: 'Аккумулятор', aliases: ['акб', 'батарея', 'батарейка', 'battery'] },
  { name: 'Основная камера', aliases: ['камера', 'camera', 'задняя камера'] },
  { name: 'Фронтальная камера', aliases: ['камера', 'фронталка', 'селфи'] },
  { name: 'Корпус', aliases: ['housing', 'средняя часть'] },
  { name: 'Задняя крышка', aliases: ['крышка', 'стекло задней крышки', 'back'] },
  { name: 'Рамка', aliases: ['рама', 'frame'] },
  { name: 'Плата', aliases: ['материнская плата', 'мат плата', 'материнка', 'board'] },
  { name: 'Нижняя плата', aliases: ['плата зарядки', 'нижняя плата'] },
  { name: 'Шлейф', aliases: ['flex', 'шлейф'] },
  { name: 'Разъём зарядки', aliases: ['разъем', 'гнездо', 'зарядка', 'lightning', 'type-c', 'usb'] },
  { name: 'Динамик', aliases: ['speaker', 'полифон', 'слуховой'] },
  { name: 'Микрофон', aliases: ['mic', 'микро'] },
  { name: 'Кнопки', aliases: ['кнопка', 'power', 'громкость'] },
  { name: 'Вибромотор', aliases: ['taptic', 'taptic engine', 'вибро'] },
  { name: 'Face ID', aliases: ['фейс', 'faceid', 'точечный проектор'] },
  { name: 'Touch ID', aliases: ['тач айди', 'отпечаток', 'сканер отпечатка'] },
  { name: 'Стекло', aliases: ['стекло дисплея', 'glass'] },
  { name: 'Антенна', aliases: ['антена'] },
  { name: 'Беспроводная зарядка', aliases: ['magsafe', 'nfc', 'катушка'] },
  { name: 'Другая деталь', aliases: [] },
  { name: PHONE_FOR_PARTS, aliases: ['разбор', 'донор', 'на запчасти', 'телефон'] },
];

export const CONDITIONS = ['Новый', 'Б/у', 'Восстановленный', 'Нерабочий'];
export const QUALITIES = ['Оригинал', 'Оригинал (переклей)', 'Копия высокого качества', 'Копия'];

/** Гарантия в объявлении, дней (0 — без гарантии). */
export const WARRANTIES = [0, 7, 14, 30, 90];

export const CITIES = [
  'Алматы', 'Астана', 'Шымкент', 'Караганда', 'Актобе', 'Тараз', 'Павлодар', 'Усть-Каменогорск', 'Семей',
  'Атырау', 'Костанай', 'Кызылорда', 'Уральск', 'Петропавловск', 'Актау', 'Талдыкорган', 'Туркестан',
  'Кокшетау', 'Экибастуз', 'Темиртау', 'Жезказган', 'Конаев', 'Другой город',
];

export const COMPLAINT_REASONS = [
  'Мошенничество',
  'Поддельная запчасть',
  'Товар не соответствует описанию',
  'Продавец исчез',
  'Работа с крадеными устройствами',
  'Спам',
  'Другое',
];

export function listingTitle(part: string, model: string) {
  return part === PHONE_FOR_PARTS ? `${model} на разбор` : `${part} ${model}`;
}

// Синонимы, которые мастера пишут в поиске
const QUERY_ALIASES: Record<string, string> = {
  'айфон': 'iphone', 'айфона': 'iphone', 'iphon': 'iphone', 'ifone': 'iphone',
  'айпад': 'ipad', 'вотч': 'watch', 'часы': 'watch',
  'самсунг': 'samsung', 'галакси': 'galaxy', 'сяоми': 'xiaomi', 'ксиоми': 'xiaomi', 'ксяоми': 'xiaomi',
  'редми': 'redmi', 'поко': 'poco', 'хуавей': 'huawei', 'хонор': 'honor', 'оппо': 'oppo', 'виво': 'vivo', 'реалми': 'realme',
  'про': 'pro', 'макс': 'max', 'мини': 'mini', 'плюс': 'plus', 'ультра': 'ultra',
  'экран': 'дисплей', 'дисплея': 'дисплей', 'экрана': 'дисплей', 'модуль': 'дисплей',
  'акб': 'аккумулятор', 'батарея': 'аккумулятор', 'батарейка': 'аккумулятор', 'аккумулятора': 'аккумулятор',
  'камеру': 'камера', 'камеры': 'камера', 'крышку': 'крышка', 'крышки': 'крышка', 'платы': 'плата', 'плату': 'плата',
  'разъем': 'разъём', 'разъема': 'разъём', 'гнездо': 'разъём', 'зарядки': 'зарядка', 'зарядку': 'зарядка',
  'шлейфа': 'шлейф', 'шлейфы': 'шлейф', 'стекла': 'стекло', 'корпуса': 'корпус', 'рамку': 'рамка', 'рамки': 'рамка',
  'динамика': 'динамик', 'микрофона': 'микрофон', 'кнопку': 'кнопка', 'кнопки': 'кнопка', 'антенну': 'антенна',
  'фейс': 'face', 'фейсайди': 'face', 'тачайди': 'touch',
};

function clean(s: string) {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9+ ]/gi, ' ');
}

export function buildSearchText(brand: string, model: string, part: string) {
  const p = PARTS.find((x) => x.name === part);
  return clean([brand, model, part, ...(p?.aliases ?? [])].join(' ')).replace(/\s+/g, ' ').trim();
}

export function normalizeQuery(q: string): string[] {
  return clean(q)
    // «13pro» → «13 pro», «s23ultra» → «s23 ultra»
    .replace(/(\d)([a-zа-я])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => clean(QUERY_ALIASES[t] ?? t).trim())
    .filter((t) => t.length > 0)
    .slice(0, 8);
}

// ---------- Поставщики ----------

/** Категории товаров поставщиков. parts: true — для категории можно указать бренд и модель. */
export const SUPPLIER_CATEGORIES: { name: string; parts: boolean }[] = [
  { name: 'Дисплеи', parts: true },
  { name: 'Аккумуляторы', parts: true },
  { name: 'Камеры', parts: true },
  { name: 'Платы и микросхемы', parts: true },
  { name: 'Корпуса и стёкла', parts: true },
  { name: 'Шлейфы и разъёмы', parts: true },
  { name: 'Динамики и микрофоны', parts: true },
  { name: 'Другие запчасти', parts: true },
  { name: 'Инструмент', parts: false },
  { name: 'Расходники', parts: false },
  { name: 'Оборудование', parts: false },
];

/**
 * Какие детали мастеров (PARTS) соответствуют категории поставщика.
 * Нужно, чтобы подписка «Плата iPhone 14 Pro» срабатывала и на товары поставщиков,
 * а поиск «плата» на главной показывал предложения поставщиков.
 */
export const CATEGORY_PARTS: Record<string, string[]> = {
  'Дисплеи': ['Дисплей', 'Стекло'],
  'Аккумуляторы': ['Аккумулятор'],
  'Камеры': ['Основная камера', 'Фронтальная камера'],
  'Платы и микросхемы': ['Плата', 'Нижняя плата'],
  'Корпуса и стёкла': ['Корпус', 'Задняя крышка', 'Рамка', 'Стекло'],
  'Шлейфы и разъёмы': ['Шлейф', 'Разъём зарядки'],
  'Динамики и микрофоны': ['Динамик', 'Микрофон'],
  'Другие запчасти': ['Кнопки', 'Вибромотор', 'Face ID', 'Touch ID', 'Антенна', 'Беспроводная зарядка', 'Другая деталь'],
};
/** Категории поставщиков, где может быть эта деталь. */
export const categoriesForPart = (part: string) => Object.keys(CATEGORY_PARTS).filter((c) => CATEGORY_PARTS[c].includes(part));

// ---------- «Всё для ремонта»: оборудование, инструменты, расходники ----------
// Подразделы — как в каталоге поставщика OyanTech (oyantech.kz). Товары выкладывают поставщики,
// б/у оборудование — проверенные мастера (таблица used_equipment).

export type RepairSection = { key: 'equipment' | 'tools' | 'consumables'; category: string; name: string; subs: string[] };

export const REPAIR_OTHER = 'Другое';

export const REPAIR_SECTIONS: RepairSection[] = [
  {
    key: 'equipment',
    category: 'Оборудование',
    name: 'Оборудование',
    subs: [
      'Паяльные станции, термовоздушные фены, комплектующие',
      'Микроскопы, камеры, подсветки, линзы, лампы',
      'Нижние подогревы',
      'Блоки питания, милливольтметры',
      'Для программирования',
      'Диагностика и тест платы',
      'Для ремонта дисплейных модулей',
      'Мультиметры, осциллографы, щупы',
      'Монтажные столы, коврики, держатели',
      'Вытяжки и воздуходувы',
      'Ультразвуковые ванны',
      'Трафареты',
      'Шлифовальные станки, гриндеры, машинки',
      'Аппараты, станки, ЧПУ',
      'Пресс-аппараты',
      'Точечные сварки',
      'Тепловизоры',
      'Плоттеры, принтеры, пленки',
      'Зарядные устройства и тестеры',
      'Лампы и кулеры',
      'Ионизаторы и антистатика',
      'Органайзеры',
      'Для снятия крышек',
      'Для ремонта часов',
      REPAIR_OTHER,
    ],
  },
  {
    key: 'tools',
    category: 'Инструмент',
    name: 'Инструменты',
    subs: [
      'Отвертки, наборы и дополнения',
      'Пинцеты и лопатки',
      'Присоски и открывашки',
      'Шпатели и другие инструменты',
      'Кусачки и ножницы',
      'Кисточки и щетки',
      'Пистолеты, дозаторы и толкатели',
      'Бутыли и шприцы',
      'Протекторы, стикеры',
      REPAIR_OTHER,
    ],
  },
  {
    key: 'consumables',
    category: 'Расходники',
    name: 'Расходники',
    subs: [
      'Припои, флюсы, пасты, маски',
      'Клеи, герметики, скотчи',
      'Паяльные жала',
      'Ножи, лезвия, скальпели',
      'Химия, жидкости, спреи',
      'Салфетки, перчатки и средства для очистки',
      'Оплетки, нити',
      'Перемычки, проволоки, струны и резинки',
      'Стикеры, наклейки',
      'Подписки для схемотехники',
      REPAIR_OTHER,
    ],
  },
];

export const EQUIPMENT = REPAIR_SECTIONS[0];
export const repairSectionByKey = (key: string | null | undefined) => REPAIR_SECTIONS.find((s) => s.key === key) ?? null;
export const repairSectionByCategory = (category: string | null | undefined) => REPAIR_SECTIONS.find((s) => s.category === category) ?? null;

/** Подраздел по названию товара (для загрузки прайса). Не угадали — null, товар виден в разделе целиком. */
const REPAIR_SUB_WORDS: Record<string, string[]> = {
  'Паяльные станции, термовоздушные фены, комплектующие': ['паяльная станция', 'паяльной станции', 'паяльник', 'термофен', 'фен ', 'термовоздуш'],
  'Микроскопы, камеры, подсветки, линзы, лампы': ['микроскоп', 'линза', 'подсветк', 'объектив'],
  'Нижние подогревы': ['подогрев', 'преднагрев'],
  'Блоки питания, милливольтметры': ['блок питания', 'лбп', 'источник питания', 'милливольтметр'],
  'Для программирования': ['программатор', 'programmer', 'jcid', 'i2c'],
  'Диагностика и тест платы': ['диагност', 'тест плат', 'для лбп'],
  'Для ремонта дисплейных модулей': ['ламинатор', 'автоклав', 'сепаратор', 'дисплейн'],
  'Мультиметры, осциллографы, щупы': ['мультиметр', 'осциллограф', 'щуп'],
  'Монтажные столы, коврики, держатели': ['коврик', 'держател', 'монтажн', 'холдер'],
  'Вытяжки и воздуходувы': ['вытяжк', 'дымоуловит', 'воздуходув', 'продувк', 'пылесос'],
  'Ультразвуковые ванны': ['ультразвук'],
  'Трафареты': ['трафарет', 'stencil', 'reball'],
  'Шлифовальные станки, гриндеры, машинки': ['шлифов', 'гриндер', 'бормаш', 'бор машин', 'гравер'],
  'Аппараты, станки, ЧПУ': ['чпу', 'станок', 'cnc'],
  'Пресс-аппараты': ['пресс'],
  'Точечные сварки': ['сварк'],
  'Тепловизоры': ['тепловиз'],
  'Плоттеры, принтеры, пленки': ['плоттер', 'принтер'],
  'Зарядные устройства и тестеры': ['зарядное устройство', 'тестер'],
  'Лампы и кулеры': ['лампа', 'уф лампа', 'uv lamp', 'кулер', 'вентилятор'],
  'Ионизаторы и антистатика': ['ионизатор', 'антистат'],
  'Органайзеры': ['органайзер'],
  'Для снятия крышек': ['снятия крыш', 'снятия задн'],
  'Для ремонта часов': ['для часов', 'часовой'],
  'Отвертки, наборы и дополнения': ['отвертк', 'биты', 'screwdriver'],
  'Пинцеты и лопатки': ['пинцет', 'лопатк'],
  'Присоски и открывашки': ['присоск', 'открывашк', 'медиатор'],
  'Шпатели и другие инструменты': ['шпател'],
  'Кусачки и ножницы': ['кусачк', 'ножниц', 'бокорез'],
  'Кисточки и щетки': ['кисточк', 'кисть', 'щетк'],
  'Пистолеты, дозаторы и толкатели': ['пистолет', 'дозатор', 'толкател'],
  'Бутыли и шприцы': ['бутыл', 'шприц', 'емкость'],
  'Протекторы, стикеры': ['протектор'],
  'Припои, флюсы, пасты, маски': ['припой', 'флюс', 'паста', 'паяльная маска', 'олово'],
  'Клеи, герметики, скотчи': ['клей', 'герметик', 'скотч', 'b-7000', 'b7000', 't-7000', 't7000', 'e8000', 'glue'],
  'Паяльные жала': ['жало', 'жала'],
  'Ножи, лезвия, скальпели': ['нож', 'лезви', 'скальпел', 'blade'],
  'Химия, жидкости, спреи': ['изопропил', 'спирт', 'спрей', 'жидкость', 'очиститель'],
  'Салфетки, перчатки и средства для очистки': ['салфетк', 'перчатк'],
  'Оплетки, нити': ['оплетк', 'нить', 'нити'],
  'Перемычки, проволоки, струны и резинки': ['перемычк', 'проволок', 'струн', 'резинк'],
  'Стикеры, наклейки': ['стикер', 'наклейк'],
  'Подписки для схемотехники': ['подписк'],
};

export function guessRepairSub(category: string, title: string): string | null {
  const sec = repairSectionByCategory(category);
  if (!sec) return null;
  const s = ' ' + title.toLowerCase().replace(/ё/g, 'е') + ' ';
  let best: { sub: string; pos: number } | null = null;
  for (const sub of sec.subs) {
    for (const w of REPAIR_SUB_WORDS[sub] ?? []) {
      const p = s.indexOf(w);
      if (p >= 0 && (!best || p < best.pos)) best = { sub, pos: p };
    }
  }
  return best?.sub ?? null;
}

export const UNITS: { value: string; label: string; per: string }[] = [
  { value: 'шт', label: 'шт', per: 'за шт' },
  { value: 'кг', label: 'кг', per: 'за кг' },
  { value: 'уп', label: 'упаковка', per: 'за упаковку' },
];

export const unitLabel = (u: string) => UNITS.find((x) => x.value === u)?.label ?? u;
export const unitPer = (u: string) => UNITS.find((x) => x.value === u)?.per ?? '';

export function buildProductSearchText(title: string, category: string, brand?: string | null, model?: string | null, subcategory?: string | null) {
  const base = clean([title, category, brand ?? '', model ?? '', subcategory ?? ''].join(' ')).replace(/\s+/g, ' ').trim();
  // + латинские варианты русских слов: «айфон» → «iphone», «про» → «pro» — чтобы поиск находил товар любым написанием
  const extra = base
    .split(' ')
    .map((w) => QUERY_ALIASES[w])
    .filter(Boolean)
    .map((w) => clean(w));
  return [base, ...new Set(extra)].join(' ').trim();
}

// ---------- Гибкий поиск по тексту (для товаров поставщиков, где название пишут как угодно) ----------

/** Обратный словарь синонимов: «iphone» → [«айфон», «айфона», …]. */
const REVERSE_ALIASES: Record<string, string[]> = Object.entries(QUERY_ALIASES).reduce(
  (acc, [k, v]) => {
    const key = clean(v).trim();
    (acc[key] ||= []).push(k);
    return acc;
  },
  {} as Record<string, string[]>,
);

/** Все написания слова: как ввели, синоним и обратные синонимы. «айфон» → [айфон, iphone, айфона, iphon, ifone]. */
export function wordVariants(word: string): string[] {
  const t = clean(word).trim();
  if (!t) return [];
  const a = clean(QUERY_ALIASES[t] ?? t).trim();
  return [...new Set([t, a, ...(REVERSE_ALIASES[a] ?? [])])].filter((x) => x.length > 0);
}

/** Запрос → список слов, у каждого — варианты написания. Слово найдено, если в тексте есть любой вариант. */
export function queryVariants(q: string): string[][] {
  return clean(q)
    .replace(/(\d)([a-zа-я])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map(wordVariants)
    .filter((v) => v.length > 0);
}

/** Ключевые слова бренда — если поставщик не выбрал бренд, а просто написал «дисплей айфон 13». */
export const BRAND_KEYWORDS: Record<string, string[]> = {
  'Apple': ['iphone', 'ipad', 'apple', 'айфон', 'айпад', 'эпл', 'watch'],
  'Samsung': ['samsung', 'galaxy', 'самсунг', 'галакси'],
  'Xiaomi / Redmi / Poco': ['xiaomi', 'redmi', 'poco', 'сяоми', 'ксиоми', 'редми', 'поко'],
  'Huawei / Honor': ['huawei', 'honor', 'хуавей', 'хонор'],
  'Oppo': ['oppo', 'оппо'],
  'Vivo': ['vivo', 'виво'],
  'Realme': ['realme', 'реалми'],
  'Google': ['google', 'pixel', 'пиксель'],
  'OnePlus': ['oneplus', 'one plus', 'ванплас'],
  'Tecno': ['tecno', 'техно', 'текно'],
  'Infinix': ['infinix', 'инфиникс'],
  'Nokia': ['nokia', 'нокиа'],
  'Lenovo': ['lenovo', 'леново'],
  'Asus': ['asus', 'zenfone', 'асус'],
};

/** Слова детали для поиска по тексту: «Плата» → [плата, материнская плата, …]. */
export function partKeywords(part: string): string[] {
  const p = PARTS.find((x) => x.name === part);
  if (!p) return [];
  return [...new Set([p.name, ...p.aliases].map((w) => clean(w).replace(/\s+/g, ' ').trim()).filter((w) => w.length > 2))];
}

// ---------- Аутсорс: услуги мастеров друг другу ----------
// Чтобы добавить подраздел — допишите его в список subs нужного раздела.

export type ServiceSectionKey = 'repair' | 'software' | 'tools';

export const SERVICE_SECTIONS: { key: ServiceSectionKey; name: string; subs: string[]; rules: boolean }[] = [
  {
    key: 'repair',
    name: 'Ремонт телефонов',
    subs: ['Замена стекла дисплея', 'Замена шлейфа дисплея', 'Сложный компонентный ремонт платы'],
    rules: false,
  },
  {
    key: 'software',
    name: 'Услуги программистов',
    subs: ['Разблокировка', 'Прошивка', 'Снятие Apple ID, установленного мошенниками', 'Снятие блокировки оператора', 'Верификация телефонов'],
    rules: true, // при размещении — обязательное согласие с правилами (только законный владелец, без краденых)
  },
  {
    key: 'tools',
    name: 'Реселлеры программаторов',
    subs: ['Активации и кредиты', 'Боксы, донглы, кабели'],
    rules: true,
  },
];

export const serviceSection = (key: string) => SERVICE_SECTIONS.find((s) => s.key === key) ?? null;

/** Правила для разделов «Программисты» и «Реселлеры» — показываются на экране и подтверждаются при размещении. */
export const SERVICE_RULES = [
  'Работаю только с законным владельцем устройства и проверяю документы: чек, коробку, документ владельца.',
  'Не снимаю блокировку с потерянных и краденых устройств.',
  'Не меняю IMEI и не продаю инструменты для этого.',
];

export function buildServiceSearchText(title: string, section: string, sub: string, description?: string | null) {
  return clean([title, section, sub, (description ?? '').slice(0, 200)].join(' ')).replace(/\s+/g, ' ').trim();
}
