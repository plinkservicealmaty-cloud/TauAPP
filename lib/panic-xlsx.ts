import { readXlsx } from './xlsx-lite';
import type { PanicRule } from './panic';

// Чтение базы panic из Excel (Panic_обработанная.xlsx): листы «База для бота» и «Модели».
// Без базы данных — чтобы проверять на компьютере. Ошибки — понятным текстом для админки.

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Читает Panic_обработанная.xlsx: листы «База для бота» и «Модели». */
export function parsePanicXlsx(buf: Buffer): { rules: PanicRule[]; models: Record<string, string> } {
  const book = readXlsx(buf);
  const sheet = book['База для бота'];
  if (!sheet) throw new Error('В файле нет листа «База для бота»');
  const hr = sheet.findIndex((row) => row.some((c) => c.startsWith('Код в panic')));
  if (hr < 0) throw new Error('На листе «База для бота» нет строки заголовков');
  const head = sheet[hr].map((h) => norm(h));
  const col = (prefix: string) => head.findIndex((h) => h.startsWith(prefix));
  const C = {
    models: col('Модели'), code: col('Код в panic'), ctype: col('Тип кода'), cause: col('Причина'), fix: col('Что заменить'),
    category: col('Категория'), keywords: col('Слова для поиска'), solder: col('Нужна пайка'), note: col('Пометка'), src: col('Откуда'), advice: col('Советы'),
  };
  if (C.models < 0 || C.code < 0 || C.cause < 0 || C.fix < 0) throw new Error('Нет колонок «Модели», «Код в panic», «Причина» или «Что заменить»');
  const cell = (row: string[], i: number) => (i >= 0 ? norm(row[i] ?? '') : '');

  const rules: PanicRule[] = [];
  for (const row of sheet.slice(hr + 1)) {
    const code = cell(row, C.code);
    const cause = cell(row, C.cause);
    if (!code || !cause) continue;
    const modelsText = cell(row, C.models);
    const general = /все модели/i.test(modelsText);
    const isHex = /^0x[0-9a-f]+$/i.test(code);
    rules.push({
      models: general ? [] : modelsText.split(',').map((s) => s.trim()).filter(Boolean),
      general,
      code: isHex ? code.toLowerCase() : code,
      ctype: isHex ? 'HEX' : 'текст',
      cause,
      fix: cell(row, C.fix),
      category: cell(row, C.category),
      keywords: cell(row, C.keywords),
      solder: /^да$/i.test(cell(row, C.solder)),
      note: cell(row, C.note) || null,
      src: cell(row, C.src) || null,
      // Советы мастеру: через «;» или с новой строки (переносы не сжимаем)
      advice: C.advice >= 0 ? (row[C.advice] ?? '').trim().slice(0, 2000) || null : null,
    });
  }
  if (rules.length < 20) throw new Error(`Нашли только ${rules.length} правил — похоже, это не тот файл`);

  const models: Record<string, string> = {};
  const ms = book['Модели'];
  if (ms) {
    const mh = ms.findIndex((row) => row.some((c) => c.startsWith('Код в panic')));
    if (mh >= 0) {
      const h = ms[mh].map(norm);
      const pi = h.findIndex((x) => x.startsWith('Код в panic'));
      const ni = h.findIndex((x) => x.startsWith('Название в приложении'));
      for (const row of ms.slice(mh + 1)) {
        const product = norm(row[pi] ?? '');
        const name = norm(row[ni] ?? '');
        if (/^iPhone\d+,\d+$/.test(product) && name) models[product] = name;
      }
    }
  }
  if (Object.keys(models).length < 5) throw new Error('На листе «Модели» нет кодов моделей (iPhone14,7 → iPhone 14)');
  return { rules, models };
}
