import { notifyAdmins, esc } from './server';
import { PRODUCT_BOARD, BOARD_SOC, type PanicInput } from './panic';

/**
 * Panic по фото / скриншоту экрана.
 * ИИ (Claude Haiku через Anthropic API) только переписывает текст с картинки: модель (product), iOS, дату,
 * начало panicString и коды из «sensor array». Диагноз ставит наша база — как для файла.
 * Включается ключом ANTHROPIC_API_KEY в Vercel. Модель — PANIC_PHOTO_MODEL (по умолчанию claude-haiku-5-5).
 */

export const photoEnabled = () => !!(process.env.ANTHROPIC_API_KEY || '').trim();

/**
 * Проверка ключа без раскрытия: начало, длина и последние 4 символа (их же показывает console.anthropic.com в списке ключей).
 * Помогает найти типичные ошибки: скопирована «звёздочная» версия, лишние кавычки или пробелы, вставлено «ИМЯ=значение».
 */
export function keyCheck(): string {
  const raw = process.env.ANTHROPIC_API_KEY || '';
  const key = raw.trim();
  if (!key) return 'ключа нет';
  const problems: string[] = [];
  if (raw !== key) problems.push('лишние пробелы или перенос строки по краям (бот их обрезает)');
  if (/^["']|["']$/.test(key)) problems.push('ключ в кавычках — уберите кавычки');
  if (/=/.test(key.slice(0, 25))) problems.push('похоже, вставлено «ИМЯ=значение» — нужно только значение');
  if (!key.startsWith('sk-ant-')) problems.push('ключ должен начинаться с sk-ant-');
  if (/[*•…]|\.\.\./.test(key)) problems.push('в ключе звёздочки или многоточие — скопирована сокращённая версия из списка, а не сам ключ');
  if (key.length < 90) problems.push(`слишком короткий (${key.length} символов, обычно больше 100)`);
  const ws = (process.env.ANTHROPIC_WORKSPACE_ID || '').trim();
  return `${key.slice(0, 12)}… (${key.length} символов, конец …${key.slice(-4)})${ws ? `, workspace ${ws.slice(0, 10)}…` : ''}` + (problems.length ? `\n   ❌ ${problems.join('; ')}` : '');
}
const model = () => (process.env.PANIC_PHOTO_MODEL || 'claude-haiku-5-5').trim();
const workspace = () => (process.env.ANTHROPIC_WORKSPACE_ID || '').trim();

const PROMPT = `This image is a photo or screenshot of an iPhone "panic-full" crash log (.ips) opened on a phone screen.
The screen may show the beginning of the file or the middle of it (the top may be scrolled away), dark mode, blur or an angle.
Read it and call the tool panic_fields. Copy exactly what you see; do not guess. If something is not visible, use an empty string or [].

What matters most is inside "panicString" right after "panic(cpu N caller 0x...):", for example:
- "SMC PANIC - ASSERT: target\\/d37\\/target.cpp ... S.sensor array 0 - 4 is 0x0, 0x200000, 0x0" → board "d37", sensor_values ["0x0","0x200000","0x0"]
- decimal values are possible: "S.sensor array 0 - 4 is 0, 1048576, 0, 0" → ["0","1048576","0","0"]
- markers (copy short fragments that are visible): "ANS2 Recoverable Panic", "DCP PANIC - Link training failure", "DCP SERROR", "SEP Panic",
  "AOP PANIC", "i2cscm0", "@AppleCS42L77Audio.cpp", "@AppleOLYHALPortInterfacePCIe-Common.cpp", "userspace watchdog timeout", "Missing sensor(s): Prs0", "kernel data abort".
Be very careful with digits: 0 vs 8 vs B vs D, 1 vs 7, 5 vs S, 2 vs Z. Copy decimal numbers digit by digit.

The device model: fill "product" ONLY if the key "product" with its value (like "product":"iPhone15,4") is literally visible
on the image, and copy that exact visible text into "product_quote". NEVER infer the model from the chip, board id, kernel version
or anything else — if the "product" line is not visible, leave product and product_quote empty.
"soc" is the chip id after RELEASE_ARM64_ in the kernel version line (e.g. "T8110"), only if visible.`;

const TOOL = {
  name: 'panic_fields',
  description: 'Fields read from a photo of an iPhone panic-full log',
  input_schema: {
    type: 'object',
    properties: {
      is_panic: { type: 'boolean', description: 'true if this is a panic-full log' },
      product: { type: 'string', description: 'value of "product", e.g. iPhone14,7 — ONLY if the "product" line is visible; never inferred' },
      product_quote: { type: 'string', description: 'the exact visible text of the "product" line, e.g. "product":"iPhone14,7"; empty if not visible' },
      soc: { type: 'string', description: 'chip id after RELEASE_ARM64_ in the kernel version, e.g. T8110; empty if not visible' },
      os_version: { type: 'string', description: 'value of "os_version" or "build", e.g. iPhone OS 26.0.1 (23A355)' },
      timestamp: { type: 'string', description: 'value of "timestamp" or "date"' },
      panic_initiator: { type: 'string', description: 'value of "panicInitiator" if visible' },
      panic_head: { type: 'string', description: 'beginning of panicString from "panic(cpu" up to the first \\n, at most 250 characters' },
      board: { type: 'string', description: 'board id from "target\\/d37\\/", e.g. d37, d84, v53' },
      sensor_values: { type: 'array', items: { type: 'string' }, description: 'values after the first "sensor array ... is", in order' },
      markers: { type: 'array', items: { type: 'string' }, description: 'other important short fragments of panicString that are visible' },
      readable: { type: 'string', enum: ['good', 'partial', 'bad'] },
    },
    required: ['is_panic', 'sensor_values', 'markers', 'readable'],
  },
};

export type PhotoRead = {
  input: PanicInput | null; // null — на фото нет panic или ничего не прочитать
  product: string | null;
  values: string[];
  readable: string;
  /** Откуда взята модель: строка product на фото, код платы — или не определена (не гадаем). */
  modelBy?: 'product' | 'board' | null;
  error?: string; // ошибка API (ключ, баланс) — мастеру «пришлите файл», админам причина
};

let lastAlert = 0;
/** Админам — о проблеме с ключом или балансом, не чаще раза в 30 минут. */
async function alertAdmins(text: string) {
  if (Date.now() - lastAlert < 30 * 60_000) return;
  lastAlert = Date.now();
  await notifyAdmins(`⚠️ <b>Panic по фото не работает</b>\n${esc(text)}`);
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim() : null);

/** Прочитать panic с картинки. image — байты JPEG/PNG. */
export async function readPanicPhoto(image: Buffer, mediaType = 'image/jpeg'): Promise<PhotoRead> {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  const empty: PhotoRead = { input: null, product: null, values: [], readable: 'bad' };
  if (!key) return { ...empty, error: 'нет ANTHROPIC_API_KEY' };

  const started = Date.now();
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(40_000), // не ждём бесконечно — иначе Vercel оборвёт запрос и бот промолчит
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      // Ключ создан не в рабочей области (workspace) — Anthropic требует её ID: ANTHROPIC_WORKSPACE_ID (wrkspc_…)
      ...(workspace() ? { 'anthropic-workspace-id': workspace() } : {}),
    },
    body: JSON.stringify({
      model: model(),
      max_tokens: 1000,
      // Ответ — сразу готовые поля (вызов инструмента), а не текст: так не нужно разбирать JSON из ответа
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'panic_fields' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image.toString('base64') } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    }),
  }).catch((e) => {
    console.error('anthropic fetch', e);
    return { timeout: String((e as Error)?.name) === 'TimeoutError' } as const;
  });
  if (!('ok' in res)) return { ...empty, error: res.timeout ? 'Anthropic не ответил за 40 секунд' : 'нет связи с Anthropic' };
  console.log('anthropic', res.status, `${Date.now() - started} мс`);
  const json: any = await res.json().catch(() => null);
  if (!res.ok) {
    const why = json?.error?.message || `HTTP ${res.status}`;
    console.error('anthropic error', res.status, why);
    // Ключ неверный, кончился баланс, нет доступа к модели — это нужно исправить админу
    if ([400, 401, 403, 404].includes(res.status)) {
      await alertAdmins(`Anthropic ответил: ${why}. Проверьте ключ ANTHROPIC_API_KEY и баланс на console.anthropic.com (Billing).`);
    }
    return { ...empty, error: why };
  }

  const content: any[] = json?.content ?? [];
  let j: any = content.find((c) => c?.type === 'tool_use')?.input ?? null;
  if (!j) {
    // Запасной путь: модель ответила текстом с JSON
    const text = content.filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
    const m = text.match(/\{[\s\S]*\}/);
    try {
      j = m ? JSON.parse(m[0]) : null;
    } catch {
      j = null;
    }
    if (!j) return { ...empty, error: `не получилось прочитать ответ (stop: ${json?.stop_reason ?? '?'}; ${text.slice(0, 120)})` };
  }

  const values: string[] = Array.isArray(j.sensor_values)
    ? j.sensor_values.map((v: unknown) => String(v).trim()).filter((v: string) => /^(0x[0-9a-f]+|\d+)$/i.test(v))
    : [];
  // Собираем «panicString» из прочитанного: начало, плата, коды и важные фрагменты — по нему разбор работает как с файлом.
  // Текст с экрана — как в файле: \\n → перенос строки, \\/ → /, \\" → "
  const clean = (v: unknown) => str(v)?.replace(/\\n/g, '\n').replace(/\\\//g, '/').replace(/\\"/g, '"') ?? null;
  let head = clean(j.panic_head ?? j.panic_text ?? j.panic_lines);
  // Модель: product берём, только если на фото видна сама строка "product" (ИИ любит угадывать по процессору).
  // Затем сверяем product, плату и процессор между собой; если не сходится — модель «не определена», а не случайная.
  const soc = str(j.soc)?.toUpperCase().match(/T\d{4}/)?.[0] ?? null;
  let productRaw = str(j.product)?.replace(/\s+/g, '') ?? null;
  const quote = (str(j.product_quote) ?? '').replace(/\s+/g, '');
  if (productRaw && !(/product/i.test(quote) && quote.toLowerCase().includes(productRaw.toLowerCase()))) productRaw = null;
  let boardId = str(j.board)?.toLowerCase().match(/^[dnv]\d{2,3}[a-z]?$/)?.[0] ?? null;
  if (!boardId) boardId = (head ?? '').match(/target\\?\/([dnv]\d{2,3}[a-z]?)\\?\//i)?.[1]?.toLowerCase() ?? null;
  const prodBoard = productRaw ? PRODUCT_BOARD[productRaw.replace(/^iphone/i, 'iPhone')] : undefined;
  let useProduct = !!productRaw;
  let useBoard = !!boardId;
  if (soc) {
    if (useProduct && prodBoard && BOARD_SOC[prodBoard] && BOARD_SOC[prodBoard] !== soc) useProduct = false;
    if (useBoard && BOARD_SOC[boardId!] && BOARD_SOC[boardId!] !== soc) useBoard = false;
  }
  if (useProduct && useBoard && prodBoard && prodBoard !== boardId) {
    // Product и плата противоречат друг другу, а процессор не помог рассудить — не гадаем
    useProduct = false;
    useBoard = false;
  }
  // Коды берём из отдельного поля: в начале строки они могут быть обрезаны
  if (head && values.length) head = head.replace(/\s*S?\.?\s*sensor array[\s\S]*$/i, '').trim() || null;
  const board = useBoard ? boardId : null;
  // Плата прочитана неверно — убираем её и из текста, чтобы разбор не взял модель по ней
  if (!useBoard && head) head = head.replace(/target\\?\/[dnv]\d{2,3}[a-z]?\\?\//gi, 'target/?/');
  const markers: string[] = Array.isArray(j.markers)
    ? j.markers
        .map(clean)
        .filter((x: string | null): x is string => !!x)
        .map((x: string) => (useBoard ? x : x.replace(/target\\?\/[dnv]\d{2,3}[a-z]?\\?\//gi, 'target/?/')))
        .slice(0, 8)
    : [];
  const parts: string[] = [];
  if (head) parts.push(head);
  if (board && !/target\/[dnv]\d/i.test(head ?? '')) parts.push(`SMC PANIC - ASSERT: target/${board}/target.cpp`);
  if (values.length) parts.push(`S.sensor array 0 is ${values.join(', ')}`);
  for (const mk of markers) if (!parts.some((p) => p.includes(mk))) parts.push(mk);
  let lines = parts.length ? parts.join('\n') : null;
  if (lines && !/^panic\(cpu/i.test(lines)) lines = `panic(cpu 0 caller 0x0): ${lines}`;
  const product = useProduct ? productRaw : null;
  const readable = ['good', 'partial', 'bad'].includes(j.readable) ? j.readable : 'partial';
  const modelBy: PhotoRead['modelBy'] = product && /^iPhone\d{1,2},\d{1,2}$/i.test(product) ? 'product' : board ? 'board' : null;

  if (j.is_panic === false || !lines) return { input: null, product, values, readable, modelBy };
  return {
    input: {
      product: product && /^iPhone\d{1,2},\d{1,2}$/i.test(product) ? product.replace(/^iphone/i, 'iPhone') : null,
      ios: str(j.os_version),
      time: str(j.timestamp),
      initiator: str(j.panic_initiator),
      bugType: '210',
      panicString: lines.slice(0, 6000),
    },
    product,
    values,
    readable,
    modelBy,
  };
}
