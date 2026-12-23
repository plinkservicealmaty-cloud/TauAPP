'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowClockwiseIcon, ArrowSquareOutIcon, CheckCircleIcon, DownloadSimpleIcon, FileArrowUpIcon, FlaskIcon, LockIcon, PaperclipIcon, StethoscopeIcon, WarningIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from '@/components/ui';
import { useApp } from '@/components/AppProvider';
import { api, alertMsg, haptic, ago, openLink } from '@/lib/client';
import { readPanicFile } from '@/lib/panic';

type Report = {
  id: number; user: { id: number; name: string; username: string | null } | null; model: string | null; product: string | null;
  ios: string | null; firstLine: string; codes: string[]; fixes: string[]; unknownCodes: string[]; recognized: boolean;
  feedback: number | null; note: string | null; created_at: string; hasFile: boolean; link: string | null; source: string;
};
type Fix = {
  id: number; reportId: number; author: string | null; text: string; status: 'new' | 'added' | 'rejected'; note: string | null;
  created_at: string; link: string | null; model: string | null; codes: string[]; firstLine: string; recognized: boolean;
};
type Data = {
  fixes: Fix[] | null;
  mode: 'off' | 'testers' | 'all'; envValue: string; youAllowed: boolean; testers: number; limit: number; consult: boolean;
  webhook: { host: string; pending: number; lastError: string | null; lastErrorAt: string | null } | null;
  consultGroup: { ok: boolean; text: string } | null;
  archiveGroup: { ok: boolean; text: string } | null; archived: number; fromArchive: number;
  base: { rules: number; models: number; last: { file_name: string | null; rules: number; models: number; created_at: string } | null };
  stats: { total: number; last7: number; recognized: number; good: number; bad: number; notes: number; consultsOpen: number; consultsAll: number };
  recent: Report[];
  unknown: Report[];
};
type TestResult = { name: string; model: string; ios: string | null; codes: string[]; parts: string[]; solder: boolean; recognized: boolean; text: string; saved?: boolean };

const MODE = { off: 'Выключен — бот не отвечает на panic-файлы', testers: 'Только тестеры и админы', all: 'Включён для всех' };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** Админка → Panic-full: база кодов из Excel, проверка архива без бота, статистика и отзывы мастеров. */
export default function AdminPanicPage() {
  const { me } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<TestResult[]>([]);
  const [saveArchive, setSaveArchive] = useState(false);
  const [rechecking, setRechecking] = useState<string | null>(null);
  const [tokUser, setTokUser] = useState('');
  const [tokAmount, setTokAmount] = useState('5');
  const xlsxRef = useRef<HTMLInputElement>(null);
  const ipsRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>('/api/admin/panic'));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (me?.isAdmin) load();
  }, [me, load]);

  async function uploadXlsx(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', f, f.name);
      const r = await api<{ rules: number; models: number }>('/api/admin/panic', { form });
      haptic('success');
      alertMsg(`База загружена: ${r.rules} правил, ${r.models} моделей.`);
      await load();
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setUploading(false);
      if (xlsxRef.current) xlsxRef.current.value = '';
    }
  }

  // Архив: читаем файлы в браузере и отправляем по 10 — только модель, iOS и текст паники
  async function testArchive(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 200);
    const out: TestResult[] = [];
    setResults([]);
    try {
      for (let i = 0; i < list.length; i += 10) {
        setTesting(`Проверяем ${Math.min(i + 10, list.length)} из ${list.length}…`);
        const chunk = list.slice(i, i + 10);
        const items: { name: string; input: any }[] = [];
        for (const f of chunk) {
          const input = readPanicFile(await f.text());
          if (!input) {
            out.push({ name: f.name, model: '—', ios: null, codes: [], parts: [], solder: false, recognized: false, text: 'Не похоже на panic-full' });
            continue;
          }
          items.push({ name: f.name, input: { ...input, panicString: input.panicString.slice(0, 60_000) } });
        }
        if (items.length) {
          const r = await api<{ items: TestResult[] }>('/api/admin/panic/test', { body: { items, save: saveArchive } });
          out.push(...r.items);
        }
        setResults([...out]);
      }
      haptic('success');
      if (saveArchive) await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setTesting(null);
      if (ipsRef.current) ipsRef.current.value = '';
    }
  }

  // Перепроверить все сохранённые паники по текущей базе — пачками по 20, пока не кончатся
  async function recheckAll() {
    let before: number | null = null;
    const sum = { checked: 0, nowRecognized: 0, stillUnknown: 0, failed: 0 };
    try {
      do {
        setRechecking(`Проверено ${sum.checked}…`);
        const r: { checked: number; nowRecognized: number; stillUnknown: number; failed: number; next: number | null } = await api('/api/admin/panic/recheck', { body: { before } });
        sum.checked += r.checked;
        sum.nowRecognized += r.nowRecognized;
        sum.stillUnknown += r.stillUnknown;
        sum.failed += r.failed;
        before = r.next;
      } while (before);
      haptic('success');
      alertMsg(
        `Перепроверено: ${sum.checked}.\nТеперь распознаётся (раньше нет): ${sum.nowRecognized}.\nВсё ещё не распознано: ${sum.stillUnknown}.` +
          (sum.failed ? `\nНе удалось достать файл: ${sum.failed}.` : ''),
      );
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setRechecking(null);
    }
  }

  // Начислить токены разбора мастеру (по Telegram ID; минус — списать)
  async function giveTokens() {
    try {
      const r = await api<{ rest: number }>('/api/admin/panic/tokens', { body: { userId: Number(tokUser), amount: Number(tokAmount) } });
      haptic('success');
      alertMsg(`Готово. Остаток у мастера: ${r.rest}`);
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  // Таблица для сверки с тем, что меняли на самом деле (открывается в Excel)
  function downloadCsv() {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      ['Файл', 'Модель', 'iOS', 'Коды', 'Бот советует', 'Пайка', 'Распознан', 'Что меняли на самом деле'].map(q).join(';'),
      ...results.map((r) => [r.name, r.model, r.ios ?? '', r.codes.join(', '), r.parts.join(', '), r.solder ? 'да' : '', r.recognized ? 'да' : 'нет', ''].map(q).join(';')),
    ];
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'panic_проверка_архива.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!me) return <Page nav={false}><Loader /></Page>;
  if (!me.isAdmin) return <Page nav={false}><Empty icon={LockIcon} text="Нет доступа" /></Page>;
  if (err) return <Page nav={false}><Empty icon={WarningIcon} text={err} /></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const st = data.stats;
  const okCount = results.filter((r) => r.recognized).length;

  return (
    <Page nav={false}>
      <h1>Panic-full</h1>

      <div className="card stack">
        <div className="trust-row"><span className="trust-label">Режим в боте</span><b className="trust-value small">{MODE[data.mode]}</b></div>
        <div className="trust-row"><span className="trust-label">PANIC_ENABLED на сервере</span><b className="trust-value small">{data.envValue || 'не задан'}</b></div>
        <div className="trust-row"><span className="trust-label">Вам бот ответит</span><b className={`trust-value small ${data.youAllowed ? 'ok-text' : 'warn'}`}>{data.youAllowed ? 'да' : 'нет'}</b></div>
        {data.webhook && (
          <>
            <div className="trust-row"><span className="trust-label">Вебхук бота</span><b className="trust-value small">{data.webhook.host || 'не настроен'}</b></div>
            {data.webhook.pending > 0 && <div className="trust-row"><span className="trust-label">Ждут обработки</span><b className="trust-value warn">{data.webhook.pending}</b></div>}
            {data.webhook.lastError && (
              <p className="small warn" style={{ margin: 0 }}>
                Последняя ошибка вебхука{data.webhook.lastErrorAt ? ` (${ago(data.webhook.lastErrorAt)})` : ''}: {data.webhook.lastError}
              </p>
            )}
          </>
        )}
        {data.mode === 'testers' && <div className="trust-row"><span className="trust-label">Тестеров в списке</span><b className="trust-value">{data.testers}</b></div>}
        <div className="trust-row"><span className="trust-label">Консультации</span><b className="trust-value small">{data.consult ? 'Включены' : 'Выключены'}</b></div>
        {data.consultGroup && (
          data.consultGroup.ok ? (
            <div className="trust-row"><span className="trust-label">Группа специалистов</span><b className="trust-value small ok-text">{data.consultGroup.text}</b></div>
          ) : (
            <p className="small warn" style={{ margin: 0 }}>Группа специалистов: {data.consultGroup.text}</p>
          )
        )}
        {data.archiveGroup ? (
          data.archiveGroup.ok ? (
            <div className="trust-row"><span className="trust-label">Архив паник (группа)</span><b className="trust-value small ok-text">{data.archiveGroup.text}</b></div>
          ) : (
            <p className="small warn" style={{ margin: 0 }}>Архив паник: {data.archiveGroup.text}</p>
          )
        ) : (
          <div className="trust-row"><span className="trust-label">Архив паник</span><b className="trust-value small warn">не настроен</b></div>
        )}
        <div className="trust-row"><span className="trust-label">Лимит в сутки</span><b className="trust-value">{data.limit}</b></div>
        <p className="small muted" style={{ margin: 0 }}>
          Включить: Vercel → Environment Variables → <code>PANIC_ENABLED</code> = <code>testers</code> (только <code>PANIC_TESTERS</code> и админы) или <code>true</code> (все), затем Redeploy.
          Консультации — <code>CONSULT_CHAT_ID</code> (номер группы специалистов: добавьте бота в группу и напишите там /chatid).
          Архив паник — <code>PANIC_ARCHIVE_CHAT_ID</code> (номер группы, куда бот копирует каждый присланный файл).
        </p>
      </div>

      <div className="section-title">База кодов</div>
      <div className="card stack">
        <div className="trust-row"><span className="trust-label">Правил</span><b className="trust-value">{data.base.rules}</b></div>
        <div className="trust-row"><span className="trust-label">Моделей</span><b className="trust-value">{data.base.models}</b></div>
        {data.base.last && (
          <p className="small muted" style={{ margin: 0 }}>
            Загружена {ago(data.base.last.created_at)}{data.base.last.file_name ? ` · ${data.base.last.file_name}` : ''}
          </p>
        )}
        <button className="btn" disabled={uploading} onClick={() => xlsxRef.current?.click()}>
          <Ico icon={FileArrowUpIcon} size={18} /> {uploading ? 'Загружаем…' : 'Загрузить Excel (Panic_обработанная.xlsx)'}
        </button>
        <input ref={xlsxRef} type="file" accept=".xlsx" hidden onChange={(e) => uploadXlsx(e.target.files)} />
        <p className="small muted" style={{ margin: 0 }}>Берутся листы «База для бота» и «Модели». Старая база заменяется целиком.</p>
        <button className="btn secondary" disabled={!!rechecking || !data.archived} onClick={recheckAll}>
          <Ico icon={ArrowClockwiseIcon} size={18} /> {rechecking || `Перепроверить сохранённые паники по этой базе (${data.archived})`}
        </button>
      </div>

      <div className="section-title">Проверка архива (без бота)</div>
      <div className="card stack">
        <p className="small muted" style={{ margin: 0 }}>
          Выберите сразу много panic-файлов — увидите, что ответил бы бот. Таблицу можно скачать и вписать, что меняли на самом деле.
        </p>
        <label className="toggle">
          <span className="small">Сохранить в архив (группа паник)</span>
          <input type="checkbox" checked={saveArchive} disabled={!data.archiveGroup?.ok} onChange={(e) => setSaveArchive(e.target.checked)} />
        </label>
        <button className="btn secondary" disabled={!!testing || !data.base.rules} onClick={() => ipsRef.current?.click()}>
          <Ico icon={FlaskIcon} size={18} /> {testing || 'Выбрать panic-файлы'}
        </button>
        <input ref={ipsRef} type="file" multiple hidden onChange={(e) => testArchive(e.target.files)} />
        {results.length > 0 && (
          <>
            <div className="small"><b>Распознано: {okCount} из {results.length}</b> ({pct(okCount, results.length)})</div>
            <button className="btn small secondary" onClick={downloadCsv}><Ico icon={DownloadSimpleIcon} size={16} /> Скачать таблицу (Excel)</button>
          </>
        )}
      </div>
      {results.map((r, i) => (
        <details key={`${r.name}${i}`} className="card panic-result">
          <summary>
            <b className={r.recognized ? 'ok-text' : 'warn'}>{r.recognized ? '✓' : '?'}</b> {r.name}{r.saved ? ' 📎' : ''}
            <span className="muted small"> · {r.model}{r.parts.length ? ` · ${r.parts.join(', ')}` : r.solder ? ' · ремонт платы' : ''}</span>
          </summary>
          <pre className="panic-text">{r.text}</pre>
        </details>
      ))}

      <div className="section-title">Токены разбора</div>
      <div className="card stack">
        <p className="small muted" style={{ margin: 0 }}>
          Каждому 7 токенов. 1 токен — за разбор, где ошибка найдена. +2 пригласившему за коллегу (первый panic-full). Начислить вручную — по Telegram ID мастера (видно в «Последних разборах» и в Кабинете).
        </p>
        <div className="row">
          <input className="input" inputMode="numeric" placeholder="Telegram ID" value={tokUser} onChange={(e) => setTokUser(e.target.value.replace(/\D/g, '').slice(0, 15))} />
          <input className="input" inputMode="numeric" style={{ maxWidth: 90 }} value={tokAmount} onChange={(e) => setTokAmount(e.target.value.replace(/[^\d-]/g, '').slice(0, 5))} />
        </div>
        <button className="btn secondary" disabled={!tokUser || !tokAmount} onClick={giveTokens}>Начислить токены</button>
      </div>

      <div className="section-title">Статистика бота</div>
      <div className="stats">
        {[
          ['Разборов всего', st.total],
          ['За 7 дней', st.last7],
          ['Распознано', `${st.recognized} (${pct(st.recognized, st.total)})`],
          ['✅ Верно / ❌ Не то', `${st.good} / ${st.bad}`],
          ['Ответов «что оказалось»', st.notes],
          ['Консультаций (открыто)', `${st.consultsAll} (${st.consultsOpen})`],
          ['Сохранено паник', data.archived],
          ['Из проверки архива', data.fromArchive],
        ].map(([label, value]) => (
          <div className="stat" key={String(label)}>
            <b>{typeof value === 'number' ? value.toLocaleString('ru-RU') : value}</b>
            <span className="muted small">{label}</span>
          </div>
        ))}
      </div>

      <div className="section-title">Исправления специалистов{data.fixes ? ` (новых: ${data.fixes.filter((f) => f.status === 'new').length})` : ''}</div>
      {data.fixes === null ? (
        <div className="card small muted">
          Выполните <code>supabase/panic-fixes.sql</code> в Supabase → SQL Editor — тогда бот начнёт записывать ответы специалистов в группе архива.
        </div>
      ) : data.fixes.length === 0 ? (
        <div className="card small muted">
          Пока нет. Специалист отвечает (reply) на файл паники в группе архива — «на самом деле шлейф зарядки» — бот записывает и ставит ✍.
        </div>
      ) : (
        <FixList fixes={data.fixes} onChange={load} />
      )}

      <div className="section-title">Не распознано — пополнить базу</div>
      {data.unknown.length === 0 ? (
        <div className="card small muted">Пока всё распознано.</div>
      ) : (
        data.unknown.map((r) => <ReportRow key={r.id} r={r} />)
      )}

      <div className="section-title">Последние разборы</div>
      {data.recent.length === 0 ? (
        <Empty icon={StethoscopeIcon} text="Разборов ещё не было" />
      ) : (
        data.recent.map((r) => <ReportRow key={r.id} r={r} />)
      )}
    </Page>
  );
}

function ReportRow({ r }: { r: Report }) {
  return (
    <div className="card panic-row">
      <div className="small meta-line">
        <b>№{r.id}</b>
        <span>{r.model || r.product || 'модель?'}</span>
        {r.ios && <span className="muted">{r.ios.replace(/^iPhone OS /, 'iOS ')}</span>}
        <span className="muted">{ago(r.created_at)}</span>
        {r.feedback === 1 && <span className="ok-text inline"><Ico icon={CheckCircleIcon} size={13} /> верно</span>}
        {r.feedback === -1 && <span className="warn">❌ не то</span>}
      </div>
      <div className="small">Коды: <code>{r.codes.join(', ') || '—'}</code>{r.unknownCodes.length > 0 && <span className="warn"> · нет в базе: {r.unknownCodes.join(', ')}</span>}</div>
      <div className="small">{r.recognized ? `Бот: ${r.fixes.join('; ') || '—'}` : <span className="warn">Бот не распознал</span>}</div>
      {!r.codes.length && r.firstLine && <div className="small muted panic-first">{r.firstLine}</div>}
      {r.note && <div className="small">Мастер: «{r.note}»</div>}
      {r.user && <div className="small muted">{r.source === 'archive' ? 'Из проверки архива' : `${r.user.name}${r.user.username ? ` · @${r.user.username}` : ''} · ID ${r.user.id}`}</div>}
      {(r.hasFile || r.link) && (
        <div className="row" style={{ marginTop: 4 }}>
          {r.hasFile && (
            <button className="btn small secondary" onClick={() => sendMe(r.id)}>
              <Ico icon={PaperclipIcon} size={15} /> Прислать мне
            </button>
          )}
          {r.link && (
            <button className="btn small secondary" onClick={() => openLink(r.link!)}>
              <Ico icon={ArrowSquareOutIcon} size={15} /> В группе
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const FIX_STATUS = { new: 'новое', added: '✓ в базе', rejected: 'отклонено' };

/** Исправления из группы архива: новые сверху, обработанные — свёрнуты. */
function FixList({ fixes, onChange }: { fixes: Fix[]; onChange: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const fresh = fixes.filter((f) => f.status === 'new');
  const done = fixes.filter((f) => f.status !== 'new');

  async function setStatus(f: Fix, status: Fix['status']) {
    setBusy(f.id);
    try {
      await api('/api/admin/panic/fixes', { body: { id: f.id, status } });
      haptic('success');
      onChange();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const card = (f: Fix) => (
    <div key={f.id} className="card panic-row">
      <div className="small meta-line">
        <b>Panic №{f.reportId}</b>
        <span>{f.model || 'модель?'}</span>
        <span className="muted">{ago(f.created_at)}</span>
        <span className={f.status === 'added' ? 'ok-text' : f.status === 'rejected' ? 'muted' : 'warn'}>{FIX_STATUS[f.status]}</span>
      </div>
      <div className="small">Коды: <code>{f.codes.join(', ') || '—'}</code>{!f.recognized && <span className="warn"> · бот не распознал</span>}</div>
      {!f.codes.length && f.firstLine && <div className="small muted panic-first">{f.firstLine}</div>}
      <div className="small">«{f.text}»{f.author ? <span className="muted"> — {f.author}</span> : null}</div>
      {f.note && <div className="small muted">Сделано: {f.note}</div>}
      <div className="row" style={{ marginTop: 4 }}>
        {f.status === 'new' ? (
          <>
            <button className="btn small secondary" disabled={busy === f.id} onClick={() => setStatus(f, 'added')}>
              <Ico icon={CheckCircleIcon} size={15} /> Добавлено
            </button>
            <button className="btn small secondary" disabled={busy === f.id} onClick={() => setStatus(f, 'rejected')}>Отклонить</button>
          </>
        ) : (
          <button className="btn small secondary" disabled={busy === f.id} onClick={() => setStatus(f, 'new')}>Вернуть в новые</button>
        )}
        {f.link && (
          <button className="btn small secondary" onClick={() => openLink(f.link!)}>
            <Ico icon={ArrowSquareOutIcon} size={15} /> В группе
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {fresh.length === 0 ? <div className="card small muted">Новых нет — всё обработано.</div> : fresh.map(card)}
      {done.length > 0 && (
        <details className="card">
          <summary className="small">Обработанные ({done.length})</summary>
          <div className="stack" style={{ marginTop: 8 }}>{done.map(card)}</div>
        </details>
      )}
    </>
  );
}

/** Бот присылает файл разбора админу в Telegram. */
async function sendMe(id: number) {
  try {
    await api('/api/admin/panic/file', { body: { id } });
    haptic('success');
    alertMsg('Файл отправлен вам в чат с ботом.');
  } catch (e) {
    alertMsg((e as Error).message);
  }
}
