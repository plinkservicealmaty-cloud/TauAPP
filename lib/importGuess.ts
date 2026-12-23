// Загрузка прайса: угадываем категорию, бренд и модель по названию товара.
// Используется и в приложении (предпросмотр), и на сервере. Ошибётся — поставщик поправит товар вручную.
import { BRANDS, SUPPLIER_CATEGORIES } from './catalog';

const low = (s: string) => ' ' + s.toLowerCase().replace(/ё/g, 'е') + ' ';

// Порядок важен только при совпадении позиции: выигрывает слово, которое стоит в названии раньше.
// «Стекло камеры» → стёкла, «Шлейф дисплея» → шлейфы, «Дисплей в сборе со стеклом» → дисплеи.
const CATEGORY_WORDS: [string, string[]][] = [
  ['Шлейфы и разъёмы', ['шлейф', 'flex', 'разъем', 'коннектор', 'гнездо', 'порт зарядки', 'модуль зарядки', 'нижняя плата', 'плата зарядки']],
  ['Дисплеи', ['дисплей', 'экран', 'модуль', 'lcd', 'oled', 'amoled', 'incell', 'тачскрин', 'тач ', 'display']],
  ['Аккумуляторы', ['аккумулятор', 'акб', 'батарея', 'батарейка', 'battery']],
  ['Камеры', ['камера', 'camera', 'объектив']],
  ['Платы и микросхемы', ['плата', 'микросхема', 'контроллер', 'чип ', 'board', ' ic ']],
  ['Корпуса и стёкла', ['корпус', 'крышка', 'стекло', 'рамка', 'housing', 'задняя панель', 'лоток', 'держатель sim']],
  ['Динамики и микрофоны', ['динамик', 'микрофон', 'speaker', 'buzzer', 'звонок', 'полифон']],
  ['Инструмент', ['отвертка', 'пинцет', 'паяльник', 'скальпель', 'лопатка', 'медиатор', 'присоска', 'набор инструментов', 'набор отверток']],
  ['Расходники', ['клей', 'флюс', 'припой', 'паяльная паста', 'скотч', 'b-7000', 'b7000', 't-7000', 't7000', 'e8000', 'изопропил', 'спирт', 'пленка', 'олово', 'оплетка', 'трафарет']],
  ['Оборудование', ['микроскоп', 'паяльная станция', 'термофен', 'источник питания', 'мультиметр', 'осциллограф', 'сепаратор', 'ламинатор', 'автоклав', 'ультразвук', 'программатор']],
];

export function guessCategory(title: string): string | null {
  const s = low(title);
  let best: { cat: string; pos: number } | null = null;
  for (const [cat, words] of CATEGORY_WORDS) {
    for (const w of words) {
      const p = s.indexOf(w.replace(/ё/g, 'е'));
      if (p >= 0 && (!best || p < best.pos)) best = { cat, pos: p };
    }
  }
  return best?.cat ?? null;
}

const BRAND_HINTS: [string, string[]][] = [
  ['Apple', ['apple', 'iphone', 'айфон', 'ipad', 'airpods', 'apple watch']],
  ['Samsung', ['samsung', 'самсунг', 'galaxy']],
  ['Xiaomi / Redmi / Poco', ['xiaomi', 'redmi', 'poco', 'сяоми', 'редми']],
  ['Huawei / Honor', ['huawei', 'honor', 'хуавей', 'хонор']],
  ['Oppo', ['oppo']],
  ['Vivo', ['vivo']],
  ['Realme', ['realme']],
  ['Google', ['google', 'pixel']],
  ['OnePlus', ['oneplus', 'one plus']],
  ['Tecno', ['tecno']],
  ['Infinix', ['infinix']],
  ['Nokia', ['nokia']],
  ['Lenovo', ['lenovo']],
  ['Asus', ['asus', 'zenfone']],
];

/** Бренд из поля <brand> прайса, а если там «Original»/«NoName» — из названия. */
export function guessBrand(brandField: string | null, title: string): string | null {
  for (const src of [brandField || '', title]) {
    const s = low(src);
    for (const [name, hints] of BRAND_HINTS) if (hints.some((h) => s.includes(h))) return name;
  }
  return null;
}

// Одинаково приводим и название товара, и модель из справочника:
// «12Pro Max» → «12 pro max», «S10Plus» и «S10 Plus» → «s10+», «Note10» → «note 10», «iPhone 17 Air» → «iphone air».
const norm = (s: string) =>
  ' ' +
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/(\d)(pro|max|plus|lite|mini|ultra|se)\b/g, '$1 $2')
    .replace(/\b(note|mix|mi|nova)(\d)/g, '$1 $2')
    .replace(/[^a-z0-9а-я+]+/g, ' ')
    .replace(/ plus\b/g, '+')
    .replace(/\biphone 17 air\b/g, 'iphone air')
    .trim() +
  ' ';
const PREFIX = /^(iPhone|Galaxy|Xiaomi|Redmi|Huawei|Honor|Oppo|Vivo|Realme|Poco)\s+/i;

/** Модель из справочника бренда: самое длинное совпадение («iPhone 13 Pro Max» важнее «iPhone 13»). */
export function guessModel(brandName: string | null, title: string): string | null {
  const b = BRANDS.find((x) => x.name === brandName);
  if (!b) return null;
  const t = norm(title);
  let best: string | null = null;
  let bestLen = 0;
  for (const m of b.models) {
    for (const v of [m, m.replace(PREFIX, '')]) {
      const nv = norm(v);
      if (nv.trim().length < 3) continue; // «11», «XR» без бренда — слишком неоднозначно
      if (t.includes(nv) && nv.length > bestLen) {
        best = m;
        bestLen = nv.length;
      }
    }
  }
  return best;
}

export const DEFAULT_IMPORT_CATEGORY = 'Другие запчасти';
export const isCategory = (c: string) => SUPPLIER_CATEGORIES.some((x) => x.name === c);
