// Разбор panic-full (iPhone): какая модель, какие коды, что менять.
// Без обращений к базе и серверу — работает и в боте, и в браузере (админка → «Проверить архив»).

export type PanicRule = {
  models: string[]; // названия моделей как в приложении: «iPhone 13 mini»
  general: boolean; // общее правило для всех моделей (из статьи), если у модели нет своего
  code: string; // 0x400000 или текстовый признак (ANS2, mic1, DCP PANIC…)
  ctype: 'HEX' | 'текст';
  cause: string; // причина — как у автора базы
  fix: string; // что менять: «Шлейф беспроводной зарядки, Нижний шлейф (шлейф зарядки)» / «Ремонт платы»
  category: string; // категория товара у поставщиков
  keywords: string; // слова для поиска запчасти
  solder: boolean; // нужна пайка
  note?: string | null;
  src?: string | null;
  advice?: string | null; // советы мастеру от автора базы, через «;» (колонка «Советы мастеру» в Excel)
};

/** Что нужно из файла: модель, iOS, время, кто вызвал панику и сам текст паники. Остальное (ключи устройства) не берём. */
export type PanicInput = {
  product: string | null; // iPhone14,7
  ios: string | null;
  time: string | null;
  initiator: string | null;
  bugType: string | null;
  panicString: string;
};

export type HexResult = {
  value: number;
  how: 'exact' | 'sum' | 'partial' | 'unknown';
  rest: number; // часть кода, которую не нашли
  parts: { value: number; rules: PanicRule[] }[];
};

export type Diagnosis = {
  product: string | null;
  model: string | null; // название в приложении или null — модели нет в базе
  ios: string | null;
  time: string | null;
  initiator: string | null;
  firstLine: string;
  values: number[]; // ненулевые коды из «sensor array … is …»
  hex: HexResult[];
  hits: PanicRule[]; // текстовые признаки
  recognized: boolean;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Читает .ips: первая строка — заголовок JSON, дальше — JSON с panicString. Понимает и вставленный текст паники. */
export function readPanicFile(raw: string): PanicInput | null {
  const text = raw.replace(/^﻿/, '');
  let head: any = null;
  let body: any = null;
  const nl = text.indexOf('\n');
  if (nl > 0) {
    try {
      head = JSON.parse(text.slice(0, nl));
    } catch {
      head = null;
    }
    try {
      body = JSON.parse(text.slice(nl + 1));
    } catch {
      body = null;
    }
  }
  if (!body) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (body && typeof body.panicString === 'string') {
    return {
      product: str(body.product),
      ios: str(head?.os_version) ?? str(body.build),
      time: str(head?.timestamp) ?? str(body.date),
      initiator: str(body.panicInitiator),
      bugType: str(String(head?.bug_type ?? body.bug_type ?? '')),
      panicString: body.panicString,
    };
  }
  // Файл обрезан или испорчен: достаём panicString из текста
  const m = text.match(/"panicString"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (m) {
    let ps = m[1];
    try {
      ps = JSON.parse(`"${m[1]}"`);
    } catch {
      /* оставляем как есть */
    }
    const field = (k: string) => text.match(new RegExp(`"${k}"\\s*:\\s*"([^"]{1,120})"`))?.[1] ?? null;
    return { product: field('product'), ios: field('os_version'), time: field('timestamp'), initiator: field('panicInitiator'), bugType: field('bug_type'), panicString: ps };
  }
  // Мастер вставил текст паники
  if (/panic\(cpu \d+ caller/i.test(text)) {
    return { product: text.match(/iPhone\d{1,2},\d{1,2}/)?.[0] ?? null, ios: null, time: null, initiator: null, bugType: null, panicString: text };
  }
  return null;
}

/** Заголовок паники: до строки RTKit / !UUID — дальше служебные дампы, там слова у всех одинаковые. */
export function panicHeader(ps: string) {
  const lines = ps.split('\n');
  let stop = lines.findIndex((l) => /^(RTKit:|!UUID|Debugger message|Panicked task)/.test(l));
  if (stop < 0) stop = Math.min(lines.length, 12);
  return {
    header: lines.slice(0, stop).join('\n'),
    firstLine: (lines[0] ?? '').slice(0, 300),
    missing: lines.filter((l) => l.includes('Missing sensor')).join('\n'),
  };
}

/** Ненулевые значения из «S.sensor array 0 - 3 is 0x0, 0x400000, 0x0» (на iPhone 16+ бывают десятичные). */
export function sensorValues(header: string): number[] {
  const out: number[] = [];
  for (const m of header.matchAll(/sensor array[^\n]*?\bis\s+([0-9a-fx, \t]+)/gi)) {
    for (const v of m[1].trim().split(/[,\s]+/)) {
      const n = /^0x[0-9a-f]+$/i.test(v) ? parseInt(v, 16) : /^\d+$/.test(v) ? parseInt(v, 10) : NaN;
      if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n);
    }
  }
  return out;
}

export const hex = (n: number) => '0x' + n.toString(16);

/**
 * Модель по номеру платы из строки SMC PANIC «target\/d37\/target.cpp» — когда «product» не виден
 * (например, на фото начало файла прокручено). Внутри одной группы базы (14 и 14 Plus) советы одинаковые.
 */
const BOARD_MODELS: Record<string, string> = {
  n104: 'iPhone 11', d421: 'iPhone 11 Pro', d431: 'iPhone 11 Pro Max',
  d52g: 'iPhone 12 mini', d53g: 'iPhone 12', d53p: 'iPhone 12 Pro', d54p: 'iPhone 12 Pro Max',
  d16: 'iPhone 13 mini', d17: 'iPhone 13', d63: 'iPhone 13 Pro', d64: 'iPhone 13 Pro Max',
  d27: 'iPhone 14', d28: 'iPhone 14 Plus', d73: 'iPhone 14 Pro', d74: 'iPhone 14 Pro Max',
  d37: 'iPhone 15', d38: 'iPhone 15 Plus', d83: 'iPhone 15 Pro', d84: 'iPhone 15 Pro Max',
  d47: 'iPhone 16', d48: 'iPhone 16 Plus', d93: 'iPhone 16 Pro', d94: 'iPhone 16 Pro Max',
  v53: 'iPhone 17 Pro', v54: 'iPhone 17 Pro Max',
};
/** Какая плата у какого product — чтобы сверить то, что ИИ прочитал на фото. */
export const PRODUCT_BOARD: Record<string, string> = {
  'iPhone12,1': 'n104', 'iPhone12,3': 'd421', 'iPhone12,5': 'd431',
  'iPhone13,1': 'd52g', 'iPhone13,2': 'd53g', 'iPhone13,3': 'd53p', 'iPhone13,4': 'd54p',
  'iPhone14,4': 'd16', 'iPhone14,5': 'd17', 'iPhone14,2': 'd63', 'iPhone14,3': 'd64', 'iPhone14,7': 'd27', 'iPhone14,8': 'd28',
  'iPhone15,2': 'd73', 'iPhone15,3': 'd74', 'iPhone15,4': 'd37', 'iPhone15,5': 'd38',
  'iPhone16,1': 'd83', 'iPhone16,2': 'd84',
  'iPhone17,1': 'd93', 'iPhone17,2': 'd94', 'iPhone17,3': 'd47', 'iPhone17,4': 'd48',
  'iPhone18,1': 'v53', 'iPhone18,2': 'v54',
};
/** Процессор платы (как в строке ядра RELEASE_ARM64_T8110) — второй признак для сверки. */
export const BOARD_SOC: Record<string, string> = {
  n104: 'T8030', d421: 'T8030', d431: 'T8030',
  d52g: 'T8101', d53g: 'T8101', d53p: 'T8101', d54p: 'T8101',
  d16: 'T8110', d17: 'T8110', d63: 'T8110', d64: 'T8110', d27: 'T8110', d28: 'T8110',
  d73: 'T8120', d74: 'T8120', d37: 'T8120', d38: 'T8120',
  d83: 'T8130', d84: 'T8130',
  d47: 'T8140', d48: 'T8140', d93: 'T8140', d94: 'T8140',
};
export const boardName = (board: string | null | undefined) => (board ? BOARD_MODELS[board.toLowerCase()] ?? null : null);

export function boardModel(ps: string): string | null {
  const m = ps.match(/target\\?\/([dnv]\d{2,3}[a-z]?)\\?\//i);
  return m ? BOARD_MODELS[m[1].toLowerCase()] ?? null : null;
}
const big = (n: number) => BigInt(Math.round(n));
const isPow2 = (n: number) => n > 0 && (big(n) & (big(n) - 1n)) === 0n;
const contains = (all: number, part: number) => (big(all) & big(part)) === big(part);
/** Причины в описании: «Нижний шлейф и шлейф датчика освещения» → 2 */
const causeItems = (s: string) => s.split(/[;,]| и /).filter((p) => p.trim());

/**
 * Разбор: коды из sensor array (точное совпадение или сумма известных кодов этой модели — метод из статьи poisk123.ru)
 * и текстовые признаки в заголовке паники. Сначала правила модели, общие — если своего нет.
 */
export function diagnose(input: PanicInput, rules: PanicRule[], models: Record<string, string>): Diagnosis {
  const model = (input.product && models[input.product]) || boardModel(input.panicString) || null;
  const { header, firstLine, missing } = panicHeader(input.panicString);
  const scope = `${header}\n${missing}\n${input.initiator ?? ''}`.toLowerCase();
  const group = model ? rules.filter((r) => !r.general && r.models.includes(model)) : [];
  const general = rules.filter((r) => r.general);

  const byValue = new Map<number, PanicRule[]>();
  for (const r of group) {
    if (r.ctype !== 'HEX') continue;
    const v = parseInt(r.code, 16);
    if (!Number.isFinite(v) || v <= 0) continue;
    byValue.set(v, [...(byValue.get(v) ?? []), r]);
  }
  // «Одиночные» коды: степень двойки или код с одной причиной (например, 0x300000 «Нижний шлейф» на 15 Pro)
  const atomic = [...byValue.entries()]
    .filter(([v, rs]) => isPow2(v) || causeItems(rs[0].cause).length === 1)
    .map(([v]) => v)
    .sort((a, b) => b - a);

  const values = sensorValues(header);
  const hexResults: HexResult[] = values.map((v) => {
    const exact = byValue.get(v);
    if (exact) return { value: v, how: 'exact', rest: 0, parts: [{ value: v, rules: exact }] };
    let rest = v;
    const parts: HexResult['parts'] = [];
    for (const a of atomic) {
      if (a <= rest && contains(rest, a)) {
        parts.push({ value: a, rules: byValue.get(a)! });
        rest -= a;
      }
    }
    return { value: v, how: !parts.length ? 'unknown' : rest ? 'partial' : 'sum', rest, parts: parts.reverse() };
  });

  const hits: PanicRule[] = [];
  for (const r of group) {
    if (r.ctype === 'текст' && r.code && scope.includes(r.code.toLowerCase()) && !hits.includes(r)) hits.push(r);
  }
  // Общие правила: сначала самые длинные (точные) признаки — «Link training failure» важнее общего «DCP PANIC»
  const generalHits: PanicRule[] = [];
  for (const r of [...general].sort((a, b) => b.code.length - a.code.length)) {
    const c = r.code.toLowerCase();
    if (!c || !scope.includes(c)) continue;
    // У модели уже есть своё правило с этим признаком («DCP PANIC - IOMFB» важнее общего «DCP PANIC»)
    if (hits.some((h) => h.code.toLowerCase().includes(c) || c.includes(h.code.toLowerCase()))) continue;
    // Уже сработал более длинный общий признак с этим же началом («…SCMto:0 - prox» точнее, чем «…SCMto:»)
    if (generalHits.some((h) => h.code.toLowerCase().includes(c))) continue;
    // Тот же совет уже есть от более точного общего правила
    if (r.fix && generalHits.some((h) => h.fix === r.fix)) continue;
    generalHits.push(r);
  }
  // «Служба не ответила вовремя» без детали — только если больше ничего не нашли
  for (const r of generalHits) if (r.fix || (!hits.length && generalHits.length === 1)) hits.push(r);

  return {
    product: input.product,
    model,
    ios: input.ios,
    time: input.time,
    initiator: input.initiator,
    firstLine,
    values,
    hex: hexResults,
    hits,
    recognized: hexResults.some((h) => h.parts.length > 0) || hits.length > 0,
  };
}

/** Все правила, которые сработали. */
export function matchedRules(d: Diagnosis): PanicRule[] {
  const out: PanicRule[] = [];
  for (const h of d.hex) for (const p of h.parts) for (const r of p.rules) if (!out.includes(r)) out.push(r);
  for (const r of d.hits) if (!out.includes(r)) out.push(r);
  return out;
}

const NOT_PARTS = new Set(['Ремонт платы', 'Прошивка', '']);

// Как поставщики называют эти детали (части слов: «беспроводн» найдёт и «беспроводной», и «беспроводная»)
const PART_WORDS: [RegExp, string[]][] = [
  [/микросхем/i, ['микросхем']],
  [/беспроводн/i, ['беспроводн', 'magsafe', 'катушк']],
  [/нижний шлейф|шлейф зарядки/i, ['нижний шлейф', 'шлейф зарядки', 'разъем зарядки', 'системный разъем', 'нижняя плата']],
  [/верхний шлейф|датчик/i, ['датчик освещения', 'датчика освещения', 'датчик приближения', 'верхний шлейф']],
  [/taptic|вибро/i, ['taptic', 'вибромотор', 'вибро']],
  [/аккумулятор|акб/i, ['аккумулятор', 'акб', 'battery']],
  [/дисплей/i, ['дисплей', 'экран', 'lcd', 'oled']],
  [/face ?id/i, ['face id', 'faceid']],
  [/кнопок/i, ['шлейф кнопок', 'шлейф громкости', 'шлейф включения']],
  [/вспышк/i, ['вспышк']],
];

/** Запчасти, которые советуем (без «ремонт платы» и «прошивка»): название + слова для поиска у поставщиков. */
export function partsToBuy(d: Diagnosis): { name: string; keywords: string[]; category: string }[] {
  const out: { name: string; keywords: string[]; category: string }[] = [];
  for (const r of matchedRules(d)) {
    const names = r.fix.split(',').map((s) => s.trim()).filter((s) => !NOT_PARTS.has(s));
    const kws = r.keywords.split(',').map((s) => s.trim().toLowerCase()).filter((s) => s.length > 2);
    for (const name of names) {
      if (out.some((p) => p.name === name)) continue;
      // Слова этой детали: из справочника выше, иначе — слова правила, похожие на название детали
      const known = PART_WORDS.find(([re]) => re.test(name))?.[1];
      const low = name.toLowerCase();
      const own = kws.filter((k) => low.includes(k) || k.split(' ').some((w) => w.length > 4 && low.includes(w.slice(0, 5))));
      const keywords = known ?? (own.length ? own : names.length === 1 && kws.length ? kws : [low.replace(/\s*\(.*\)$/, '')]);
      out.push({ name, keywords: keywords.map((k) => k.replace(/ё/g, 'е')), category: r.category });
    }
  }
  return out;
}

export const needsSolder = (d: Diagnosis) => matchedRules(d).some((r) => r.solder || /ремонт платы/i.test(r.fix));
/** Пайка возможна: в причине есть неисправность платы (межплатный обрыв, процессор…), но сначала — замена деталей. */
export const maybeSolder = (d: Diagnosis) => !needsSolder(d) && matchedRules(d).some((r) => BOARD.some(([re, , always]) => always && re.test(`${r.cause} ${r.code}`)));

/** Деталь из разбора → деталь из справочника объявлений (для «Ищу запчасть»). */
export function listingPartFor(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes('беспроводн') && n.includes('микросхем')) return 'Плата';
  if (n.includes('беспроводн')) return 'Беспроводная зарядка';
  if (n.includes('нижний шлейф')) return 'Разъём зарядки';
  if (n.includes('taptic') || n.includes('вибро')) return 'Вибромотор';
  if (n.includes('аккумулятор') || n.includes('акб')) return 'Аккумулятор';
  if (n.includes('дисплей')) return 'Дисплей';
  if (n.includes('face id')) return 'Face ID';
  if (n.includes('кнопок')) return 'Кнопки';
  if (n.includes('шлейф')) return 'Шлейф';
  return null;
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export type Advice = { reasons: string[]; steps: string[] };

// Детали: возможные причины и что делать — если автор базы не написал свои (колонка «Советы мастеру»)
const ADVICE: [RegExp, Advice][] = [
  [/микросхем/i, {
    reasons: ['Неисправна микросхема беспроводной зарядки на плате', 'Плохая пайка или повреждена обвязка микросхемы'],
    steps: ['Проверьте микросхему и её обвязку под микроскопом', 'Реболл или замена микросхемы'],
  }],
  [/беспроводн/i, {
    reasons: ['Повреждён шлейф беспроводной зарядки (катушка MagSafe)', 'Окислы или замятые пины в коннекторе на плате', 'Межплатный обрыв — сигнал не доходит до процессора'],
    steps: ['Подкиньте заведомо рабочий (оригинальный) шлейф беспроводной зарядки', 'Осмотрите и прозвоните коннектор на плате', 'Не помогло — проверьте межплатное соединение'],
  }],
  [/нижний шлейф|шлейф зарядки/i, {
    reasons: ['Повреждён нижний шлейф: разъём зарядки, микрофоны или датчики на нём', 'Влага или окислы на шлейфе и коннекторе', 'Неоригинальный шлейф без нужных датчиков'],
    steps: ['Подкиньте заведомо рабочий (оригинальный) нижний шлейф', 'Осмотрите коннектор на плате: окислы, замятые пины', 'Не помогло — проверьте линии от коннектора на плате'],
  }],
  [/верхний шлейф|датчик/i, {
    reasons: ['Повреждён шлейф датчика освещения и приближения (верхний шлейф)', 'Шлейф перебит или заменён на неоригинальный при замене дисплея'],
    steps: ['Подкиньте заведомо рабочий (оригинальный) шлейф', 'Проверьте коннектор шлейфа на плате', 'Если недавно меняли дисплей — проверьте, не повреждён ли шлейф'],
  }],
  [/taptic|вибро/i, {
    reasons: ['Неисправен Taptic Engine (вибромотор)', 'Плохой контакт в его коннекторе'],
    steps: ['Подкиньте заведомо рабочий Taptic Engine', 'Проверьте его коннектор на плате'],
  }],
  [/аккумулятор|акб/i, {
    reasons: ['Неисправен аккумулятор или его контроллер', 'Нет контакта по среднему пину разъёма АКБ (линия данных)', 'Неоригинальный аккумулятор'],
    steps: ['Подкиньте заведомо рабочий (оригинальный) аккумулятор', 'Проверьте разъём АКБ на плате, особенно средний контакт', 'Не помогло — проверьте линию данных от разъёма АКБ'],
  }],
  [/дисплей/i, {
    reasons: ['Неисправен дисплей или его шлейф', 'Неоригинальный дисплей конфликтует с системой'],
    steps: ['Подкиньте заведомо рабочий дисплей', 'Проверьте коннектор дисплея на плате'],
  }],
  [/face ?id/i, {
    reasons: ['Неисправна сборка Face ID (проектор точек, камеры)', 'Повреждён шлейф или коннектор Face ID'],
    steps: ['Подкиньте заведомо рабочую сборку Face ID для проверки', 'Проверьте шлейф и коннектор Face ID'],
  }],
  [/кнопок/i, {
    reasons: ['Повреждён шлейф кнопок (громкость, включение)', 'Залипшая кнопка или окислы'],
    steps: ['Подкиньте заведомо рабочий шлейф кнопок', 'Проверьте коннектор на плате'],
  }],
  [/вспышк/i, {
    reasons: ['Повреждён шлейф вспышки (на нём бывают микрофон и датчики)'],
    steps: ['Подкиньте заведомо рабочий шлейф вспышки', 'Проверьте коннектор на плате'],
  }],
  [/прошивк/i, {
    reasons: ['Программный сбой системы'],
    steps: ['Перепрошейте телефон (заранее сохраните данные клиента)'],
  }],
];

const NO_TOOLS = 'Нет оборудования для пайки — передайте мастеру по ремонту плат (кнопка ниже)';

// Неисправности на плате: возможные причины и порядок действий. Проверяется по причине и признаку правила, сверху вниз.
const BOARD: [RegExp, Advice, boolean][] = [
  [/между процессором и модемом|spmi/i, {
    reasons: ['Нет связи процессора с модемом: модем, его питание или линии между ними'],
    steps: ['Проверьте питание модема', 'Проверьте линии связи между процессором и модемом', 'Реболл модема, если не помогло — проверка процессора'],
  }, true],
  [/^(?![\s\S]*модем)[\s\S]*?(процессор|cpu|kernel data abort|zalloc|platformerrorhandler|отвал)/i, {
    reasons: ['Нет контакта процессора с платой (отвал CPU)', 'Повреждены или оторваны катушки на линиях питания процессора', 'Если реболл не помог — обрыв во внутренних слоях платы'],
    steps: ['Проверьте катушки и линии питания процессора', 'Сделайте реболл процессора', 'В тяжёлом случае — перенос ключевых микросхем на заведомо рабочую плату (донор)'],
  }, true],
  [/ans2|nand|основн\S* памят|памят\S* \(nand/i, {
    reasons: ['Основная память (NAND) выходит из строя', 'Плохой контакт памяти с платой'],
    steps: ['Сначала сохраните данные клиента — память может перестать читаться', 'Проверьте пайку NAND, при необходимости — реболл', 'Не помогло — замена NAND с программированием'],
  }, true],
  [/^(?![\s\S]*между процессором и модемом)[\s\S]*?(модем|baseband)/i, {
    reasons: ['Сбой модема или его питания', 'Часто после влаги или удара'],
    steps: ['Осмотрите плату под микроскопом: окислы, трещины', 'Проверьте линии питания модема', 'При необходимости — реболл или замена модема'],
  }, true],
  [/wi-?fi|bluetooth|wlan|вайфа/i, {
    reasons: ['Модуль Wi-Fi / Bluetooth на плате'],
    steps: ['Проверьте пайку модуля Wi-Fi / Bluetooth', 'Реболл или замена модуля'],
  }, true],
  [/межплатн|сетев/i, {
    reasons: ['Обрыв между платами «сэндвича» (логической и сетевой)'],
    steps: ['Прогрейте или перепаяйте межплатное соединение', 'Проверьте сигнальные линии между платами'],
  }, true],
  [/pmu|проблема питания|линии питания/i, {
    reasons: ['Контроллер питания (PMU) или линии питания'],
    steps: ['Проверьте линии питания на короткое замыкание', 'При необходимости — замена контроллера питания'],
  }, true],
  [/sep\b|secure enclave/i, {
    reasons: ['Сбой Secure Enclave — он находится внутри процессора'],
    steps: ['Перепрошейте телефон', 'Если повторяется — ремонт процессора или платы'],
  }, true],
  [/гироскоп|акселерометр/i, {
    reasons: ['Гироскоп на плате не отвечает'],
    steps: ['Проверьте пайку гироскопа и его линии I2C', 'При необходимости — замена гироскопа'],
  }, true],
  // Компас на одних моделях на плате, на других — на нижнем шлейфе: советуем плату, только если так указано в «Что менять».
  // Барометр сюда не входит — с iPhone XS он всегда на нижнем шлейфе.
  [/компас/i, {
    reasons: ['Компас на плате не отвечает'],
    steps: ['Проверьте пайку датчика и его линии I2C', 'При необходимости — замена датчика'],
  }, false],
  [/аудиокодек/i, {
    reasons: ['Неисправен аудиокодек на плате'],
    steps: ['Проверьте пайку аудиокодека', 'Реболл или замена аудиокодека'],
  }, true],
  [/i2c/i, {
    reasons: ['Сбой на шине I2C — одна из микросхем на ней не отвечает или замыкает линию'],
    steps: ['По схеме найдите микросхемы на этой шине и проверьте их', 'Проверьте линии SDA / SCL на короткое замыкание'],
  }, true],
  [/свап|замыкани|логическ/i, {
    reasons: ['Замыкание или повреждение логической платы'],
    steps: ['Найдите короткое замыкание по линиям питания', 'В тяжёлом случае — свап: перенос ключевых микросхем на заведомо рабочую плату (донор)'],
  }, true],
];

// Причины без детали и без платы (программные)
const CAUSE_ONLY: [RegExp, Advice][] = [
  [/watchdog|не ответила вовремя/i, {
    reasons: ['Зависла системная служба — часто это программный сбой', 'Иногда служба ждала ответа от неисправного шлейфа или датчика'],
    steps: ['Обновите или перепрошейте iOS (заранее сохраните данные клиента)', 'Если перезагрузки повторяются — пришлите следующий panic-full'],
  }],
];

/** Свои советы автора базы: «Причина: …; Причина: …; шаг; шаг» (через «;» или с новой строки). */
function ownAdvice(text: string | null | undefined): Advice | null {
  const items = (text ?? '').split(/\n|;/).map((s) => s.trim().replace(/^[-–—•]\s*/, '')).filter(Boolean);
  if (!items.length) return null;
  const reasons: string[] = [];
  const steps: string[] = [];
  for (const it of items) {
    const m = it.match(/^(?:возможн\S*\s+)?причин\S*\s*:\s*(.+)$/i);
    if (m) reasons.push(m[1].trim());
    else steps.push(it);
  }
  return { reasons: reasons.slice(0, 6), steps: steps.slice(0, 8) };
}

/** Неисправности платы, упомянутые в правиле (по порядку в тексте причины). boardFix — в «Что менять» стоит «Ремонт платы». */
function boardMatches(r: PanicRule, boardFix: boolean): Advice[] {
  const text = `${r.cause} ${r.code}`;
  return BOARD.filter(([re, , always]) => (always || boardFix) && re.test(text))
    .map(([re, a]) => ({ at: text.search(re), a }))
    .sort((x, y) => x.at - y.at)
    .map((x) => x.a);
}

/** Советы по правилу: свои от автора базы, иначе — по деталям и по неисправностям платы из причины. */
export function adviceFor(r: PanicRule): Advice {
  const own = ownAdvice(r.advice);
  if (own) return own;
  const parts = r.fix.split(',').map((s) => s.trim()).filter(Boolean);
  const lists = parts.map((p) => ADVICE.find(([re]) => re.test(p))?.[1]).filter((x): x is Advice => !!x);
  const boardFix = parts.some((p) => /ремонт платы/i.test(p)) || (r.solder && !lists.length);
  const board = boardMatches(r, boardFix);
  const reasons: string[] = [];
  const steps: string[] = [];

  const addParts = () => {
    if (lists.length === 1) {
      reasons.push(...lists[0].reasons);
      steps.push(...lists[0].steps);
    } else if (lists.length > 1) {
      // Несколько деталей: главная причина и первый шаг по каждой, плюс общий шаг про коннекторы
      reasons.push(...lists.map((l) => l.reasons[0]));
      steps.push(...lists.map((l) => l.steps[0]));
      if (lists.some((l) => l.steps.some((tip) => /коннектор/i.test(tip)))) steps.push('Проверьте коннекторы этих деталей на плате: окислы, замятые пины');
    }
  };
  const addBoard = (secondary: boolean) => {
    if (!board.length && boardFix) steps.push('Неисправность на плате — нужна диагностика и пайка');
    board.forEach((a, n) => {
      // Плата упомянута вместе с деталями: главная причина и шаги «если замена не помогла» (приставка — один раз)
      reasons.push(...(secondary ? a.reasons.slice(0, 1) : a.reasons));
      const list = secondary ? a.steps.slice(0, 2) : a.steps;
      steps.push(...list.map((x, i) => (secondary && n === 0 && i === 0 ? `Замена не помогла — ${x[0].toLowerCase()}${x.slice(1)}` : x)));
    });
    if (board.length || boardFix) steps.push(NO_TOOLS);
  };

  // Барометр — на нижнем шлейфе (с iPhone XS): прямо говорим, почему меняем шлейф
  if (/барометр/i.test(r.cause) && parts.some((p) => /нижний шлейф/i.test(p))) reasons.push('Не отвечает барометр — он стоит на нижнем шлейфе (с iPhone XS)');
  // Сначала детали (их проще проверить заменой), потом плата. Если плата только упомянута рядом с деталями — «замена не помогла — …»
  addParts();
  addBoard(!boardFix && lists.length > 0);
  if (!reasons.length && !steps.length) {
    const c = CAUSE_ONLY.find(([re]) => re.test(`${r.cause} ${r.code}`))?.[1];
    if (c) return c;
  }
  // «Нет оборудования…» — всегда последним и не обрезается
  const hasTools = steps.includes(NO_TOOLS);
  const list = [...new Set(steps.filter((x) => x !== NO_TOOLS))].slice(0, 7);
  return { reasons: [...new Set(reasons)].slice(0, 6), steps: hasTools ? [...list, NO_TOOLS] : list };
}

/** Советы одной строкой для колонки Excel: «Причина: …; Причина: …; шаг; шаг». */
export const adviceToCell = (a: Advice) => [...a.reasons.map((x) => `Причина: ${x}`), ...a.steps].join('; ');

/** «2026-08-09 14:09:08.53 +0500» → «09.08.2026, 14:09» */
function crashDate(t: string | null): string | null {
  const m = t?.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}, ${m[4]}:${m[5]}` : null;
}

/**
 * Текст ответа. html=true — для бота (Telegram HTML), false — обычный текст.
 * codes=false — для мастера: без кодов и технических строк, только что сломано и что делать.
 * codes=true — для админки: ещё коды и как бот их понял.
 */
export function diagnosisText(d: Diagnosis, html = true, codes = false): string {
  const b = (s: string) => (html ? `<b>${escHtml(s)}</b>` : s);
  const c = (s: string) => (html ? `<code>${escHtml(s)}</code>` : s);
  const e = (s: string) => (html ? escHtml(s) : s);
  const out: string[] = [];

  out.push(`🩺 ${b('Разбор panic-full')}`);
  out.push(d.model ? `📱 Модель: ${b(d.model)}` : `📱 Модель: ${codes && d.product ? e(d.product) + ' — ' : ''}пока нет в базе`);
  if (d.ios) out.push(`🛠 ${e(codes ? d.ios.replace(/^iPhone OS /, 'iOS ') : d.ios.replace(/^iPhone OS /, 'iOS ').replace(/\s*\([^)]*\)\s*$/, ''))}`);
  const when = crashDate(d.time);
  if (when) out.push(`📅 Дата сбоя: ${e(when)}`);
  if (codes) {
    const kind = d.firstLine.match(/\):\s*([^\n]{1,90})/)?.[1] ?? d.firstLine.slice(0, 90);
    if (kind) out.push(`⚙️ ${e(kind.trim())}`);
  }
  out.push('');

  if (codes) {
    // Для админки: как бот понял каждый код
    for (const h of d.hex) {
      if (h.how === 'exact') out.push(`Код ${c(hex(h.value))}: точное совпадение`);
      else if (h.how === 'unknown') out.push(`Код ${c(hex(h.value))}: нет в базе этой модели`);
      else out.push(`Код ${c(hex(h.value))} = ${h.parts.map((p) => hex(p.value)).join(' + ')}${h.rest ? ` + ${hex(h.rest)} (нет в базе)` : ''}`);
    }
    for (const r of d.hits) out.push(`Признак «${e(r.code)}»`);
    if (d.hex.length || d.hits.length) out.push('');
  }

  const rules = matchedRules(d);
  if (rules.length) {
    out.push(b('Найденные ошибки и что делать:'));
    const seen = new Set<string>();
    for (const r of rules) {
      if (seen.has(r.cause)) continue;
      seen.add(r.cause);
      out.push(`❗ ${b(r.cause)}`);
      const a = adviceFor(r);
      if (a.reasons.length) {
        out.push('Возможные причины:');
        for (const x of a.reasons) out.push(`   • ${e(x)}`);
        if (a.steps.length) out.push('Что делать:');
      }
      for (const tip of a.steps) out.push(`   — ${e(tip)}`);
    }
  }
  const unknown = d.hex.some((h) => h.how === 'unknown' || h.rest > 0);
  // Кода нет в базе — всё равно подсказываем, с чего начать
  const block = (title: string, a: Advice) => {
    out.push(`❗ ${b(title)}`);
    if (a.reasons.length) {
      out.push('Возможные причины:');
      for (const x of a.reasons) out.push(`   • ${e(x)}`);
      out.push('Что делать:');
    }
    for (const x of a.steps) out.push(`   — ${e(x)}`);
  };
  if (unknown || !d.recognized) {
    if (!rules.length) out.push(b('Найденные ошибки и что делать:'));
    if (unknown && /smc panic/i.test(d.firstLine)) {
      block(rules.length ? 'Ещё один датчик не отвечает (этого кода пока нет в базе)' : 'Датчик не отвечает (этого кода пока нет в базе)', {
        reasons: ['Повреждён или плохо подключён один из шлейфов с датчиками', 'Окислы в коннекторах после влаги'],
        steps: [
          'Проверьте шлейфы с датчиками: нижний, беспроводной зарядки, датчика освещения',
          'Осмотрите коннекторы на плате: окислы, замятые пины',
          'Пришлите panic после следующей перезагрузки — сравним коды',
        ],
      });
    } else if (!d.recognized) {
      block('Ошибка, которой пока нет в базе', {
        reasons: [],
        steps: [
          'Пришлите ещё 1–2 panic-файла после следующих перезагрузок — если ошибка та же, причину найти проще',
          'Нажмите «Консультация специалиста» — разберём вручную',
        ],
      });
    }
    out.push('', 'Сохранили разбор — специалист посмотрит и пополнит базу.');
  }

  if (d.recognized) {
    const parts = partsToBuy(d);
    out.push('');
    if (parts.length) out.push(`🔧 ${b('Что менять:')} ${e(parts.map((p) => p.name).join(', '))}`);
    if (needsSolder(d)) out.push(`⚠️ ${b('Нужна пайка')} — ремонт платы`);
    else if (maybeSolder(d)) out.push(`⚠️ ${b('Возможна пайка')} — если замена деталей не помогла`);
  }
  out.push('', html ? '<i>Подсказка по базе мастеров, не гарантия. Проверьте деталь перед заменой.</i>' : 'Подсказка по базе мастеров, не гарантия.');
  const text = out.join('\n');
  return text.length > 3800 ? text.slice(0, 3800) + '…' : text;
}

/** Коротко для журнала и админки: коды и признаки. */
export const diagnosisCodes = (d: Diagnosis) => [...d.values.map(hex), ...d.hits.map((r) => r.code)];
