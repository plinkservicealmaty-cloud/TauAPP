'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PaperPlaneTiltIcon, PlusIcon, WhatsappLogoIcon } from '@phosphor-icons/react';
import { Loader, Empty, Ico } from './ui';
import { api, alertMsg, confirmMsg, haptic, ago } from '@/lib/client';

/**
 * Админка → WhatsApp: поставщики, которым бот пишет заявки «Ищу запчасть» в WhatsApp (lib/wa-wanted.ts),
 * тест отправки, журнал сообщений и состояние настройки. Только для админов, интерфейс на русском.
 */

type Status = {
  enabled: boolean;
  tableMissing: boolean;
  phoneId: string | null;
  apiVersion: string;
  template: string | null;
  templateLang: string;
  verifyToken: boolean;
  appSecret: boolean;
  ai: boolean;
  webhookUrl: string;
  counts: { active: number; paused: number; optedOut: number; sent24: number; in24: number; failed24: number; offers: number };
};
type S = {
  id: string; phone: string; company: string; contact_name: string | null; city: string | null; brands: string[]; categories: string[];
  supplier_id: string | null; status: 'active' | 'paused' | 'blocked'; opted_out: boolean; last_inbound_at: string | null;
  last_sent_at: string | null; sent_count: number; reply_count: number; note: string | null; created_at: string; window: boolean;
};
type Lists = { appSuppliers: { id: string; company: string; city: string }[]; categories: string[]; brands: string[]; cities: string[] };
type Msg = {
  id: number; phone: string; company: string | null; request_id: string | null; direction: 'in' | 'out'; kind: string; text: string | null;
  status: string; error: string | null; parsed: any; created_at: string;
};
type Unknown = { phone: string; text: string; created_at: string; n: number };
type Req = { id: string; title: string; brand: string; city: string | null; quality: string | null; budget: number | null; offers: number; created_at: string; waSent: number };
type Report = { sent: number; failed: number; items: { company: string; phone: string; ok: boolean; via: string; error?: string }[]; note?: string };

const EMPTY_FORM = { id: '', phone: '', company: '', contact_name: '', city: '', brands: [] as string[], categories: [] as string[], supplier_id: '', note: '' };
type Form = typeof EMPTY_FORM;

const fmtPhone = (p: string) => (p.length === 11 && p.startsWith('7') ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7, 9)} ${p.slice(9)}` : `+${p}`);

export default function AdminWhatsApp() {
  const [tab, setTab] = useState<'suppliers' | 'test' | 'log' | 'setup'>('suppliers');
  const [status, setStatus] = useState<Status | null>(null);

  const loadStatus = useCallback(() => api<Status>('/api/admin/whatsapp?section=status').then(setStatus).catch((e) => alertMsg(e.message)), []);
  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  return (
    <>
      {status && <StatusCard s={status} />}
      <div className="chips" style={{ marginBottom: 12 }}>
        {(['suppliers', 'test', 'log', 'setup'] as const).map((v) => (
          <button key={v} type="button" className={`chip ${tab === v ? 'active' : ''}`} onClick={() => setTab(v)}>
            {v === 'suppliers' ? 'Поставщики' : v === 'test' ? 'Тест и отправка' : v === 'log' ? 'Журнал' : 'Настройка'}
          </button>
        ))}
      </div>
      {tab === 'suppliers' && <Suppliers onChange={loadStatus} />}
      {tab === 'test' && <TestTab enabled={!!status?.enabled} />}
      {tab === 'log' && <LogTab />}
      {tab === 'setup' && status && <SetupTab s={status} />}
    </>
  );
}

function StatusCard({ s }: { s: Status }) {
  if (s.tableMissing) {
    return (
      <div className="card">
        <p className="warn" style={{ margin: 0 }}>База не готова: выполните <code>supabase/whatsapp_suppliers.sql</code> в Supabase (SQL Editor → Run).</p>
      </div>
    );
  }
  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
        <Ico icon={WhatsappLogoIcon} size={20} />
        <b>{s.enabled ? 'WhatsApp подключён' : 'WhatsApp не настроен'}</b>
        <span className={`badge ${s.enabled ? 'teal' : 'amber'}`}>{s.enabled ? `API ${s.apiVersion}` : 'нет WA_PHONE_ID / WA_TOKEN'}</span>
      </div>
      <div className="stats" style={{ marginBottom: 8 }}>
        {[
          ['Активных поставщиков', s.counts.active],
          ['Отправлено за 24 ч', s.counts.sent24],
          ['Ответов за 24 ч', s.counts.in24],
          ['Ошибок за 24 ч', s.counts.failed24],
          ['Предложений всего', s.counts.offers],
          ['Нажали «Стоп»', s.counts.optedOut],
        ].map(([label, value]) => (
          <div className="stat" key={label}>
            <b>{Number(value).toLocaleString('ru-RU')}</b>
            <span className="muted small">{label}</span>
          </div>
        ))}
      </div>
      <div className="small muted">
        Шаблон для заявок: {s.template ? <b>{s.template}</b> : <span className="warn">не задан — вне 24-часового окна заявки не уйдут</span>}
        {' · '}Разбор ответов: {s.ai ? <span className="ok-text">ИИ (Claude)</span> : <span className="warn">по словам (нет ANTHROPIC_API_KEY)</span>}
        {' · '}Подпись вебхука: {s.appSecret ? <span className="ok-text">включена</span> : <span className="warn">не задан WA_APP_SECRET — вебхук отклоняется</span>}
      </div>
    </div>
  );
}

// ---------- Поставщики ----------

function MultiChips({ options, value, onChange }: { options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          type="button"
          key={o}
          className={`chip ${value.includes(o) ? 'active' : ''}`}
          onClick={() => {
            haptic();
            onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
          }}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

function Suppliers({ onChange }: { onChange: () => void }) {
  const [items, setItems] = useState<S[] | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api<{ items: S[] } & Lists>('/api/admin/whatsapp?section=suppliers')
        .then((r) => {
          setItems(r.items);
          setLists({ appSuppliers: r.appSuppliers, categories: r.categories, brands: r.brands, cities: r.cities });
        })
        .catch((e) => {
          setItems([]);
          alertMsg(e.message);
        }),
    [],
  );
  useEffect(() => {
    load();
    // Из журнала: «Добавить» незнакомый номер
    const p = new URLSearchParams(window.location.search).get('wa_phone');
    if (p) setForm({ ...EMPTY_FORM, phone: `+${p}` });
  }, [load]);

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !(await confirmMsg(confirmText))) return;
    setBusy(true);
    try {
      const r = await api<any>('/api/admin/whatsapp', { body });
      haptic('success');
      if (body.action === 'intro') alertMsg(r.ok ? 'Приветствие отправлено' : `Не отправлено: ${r.error}${r.hint ? `\n\n${r.hint}` : ''}`);
      await load();
      onChange();
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      await api('/api/admin/whatsapp', { body: { action: 'save', ...form, id: form.id || undefined, supplier_id: form.supplier_id || null } });
      haptic('success');
      setForm(null);
      await load();
      onChange();
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const edit = (s: S) =>
    setForm({ id: s.id, phone: fmtPhone(s.phone), company: s.company, contact_name: s.contact_name ?? '', city: s.city ?? '', brands: s.brands ?? [], categories: s.categories ?? [], supplier_id: s.supplier_id ?? '', note: s.note ?? '' });

  if (!items || !lists) return <Loader />;

  if (form) {
    const f = form;
    const set = (patch: Partial<Form>) => setForm({ ...f, ...patch });
    return (
      <div className="card">
        <div className="section-title" style={{ marginTop: 0 }}>{f.id ? 'Изменить поставщика' : 'Новый WhatsApp-поставщик'}</div>
        <div className="field">
          <div className="label">Номер WhatsApp</div>
          <input className="input" inputMode="tel" placeholder="+7 701 123 45 67" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
        </div>
        <div className="field">
          <div className="label">Компания</div>
          <input className="input" maxLength={80} placeholder="Например: PartsMarket" value={f.company} onChange={(e) => set({ company: e.target.value })} />
        </div>
        <div className="field">
          <div className="label">Контакт (необязательно)</div>
          <input className="input" maxLength={60} placeholder="Имя менеджера" value={f.contact_name} onChange={(e) => set({ contact_name: e.target.value })} />
        </div>
        <div className="field">
          <div className="label">Город</div>
          <select className="input" value={f.city} onChange={(e) => set({ city: e.target.value })}>
            <option value="">Не важно (вся страна)</option>
            {lists.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="label">Что возит (пусто — любые запчасти)</div>
        <MultiChips options={lists.categories} value={f.categories} onChange={(categories) => set({ categories })} />
        <div className="label">Бренды (пусто — любые)</div>
        <MultiChips options={lists.brands} value={f.brands} onChange={(brands) => set({ brands })} />
        {lists.appSuppliers.length > 0 && (
          <div className="field">
            <div className="label">Та же компания в приложении (необязательно)</div>
            <select className="input" value={f.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })}>
              <option value="">Нет</option>
              {lists.appSuppliers.map((s) => <option key={s.id} value={s.id}>{s.company} · {s.city}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <div className="label">Заметка (видит только админ)</div>
          <textarea className="input" rows={2} maxLength={300} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn secondary" onClick={() => setForm(null)}>Отмена</button>
          <button className="btn accent" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button className="btn" style={{ marginBottom: 12 }} onClick={() => setForm({ ...EMPTY_FORM })}>
        <Ico icon={PlusIcon} size={18} /> Добавить поставщика
      </button>
      {items.length === 0 ? (
        <Empty icon={WhatsappLogoIcon} text="Пока нет WhatsApp-поставщиков. Добавьте тех, кому бот будет писать заявки мастеров." />
      ) : (
        items.map((s) => (
          <div className="card" key={s.id}>
            <div style={{ fontWeight: 600 }}>{s.company}</div>
            <div className="small muted">
              <a href={`https://wa.me/${s.phone}`} target="_blank" rel="noreferrer" style={{ color: 'var(--link)' }}>{fmtPhone(s.phone)}</a>
              {s.contact_name ? ` · ${s.contact_name}` : ''}{s.city ? ` · ${s.city}` : ' · вся страна'}
            </div>
            <div className="small meta-line" style={{ margin: '6px 0' }}>
              {s.status === 'active' && !s.opted_out && <span className="badge teal">получает заявки</span>}
              {s.status === 'paused' && <span className="badge amber">пауза</span>}
              {s.status === 'blocked' && <span className="badge red">заблокирован</span>}
              {s.opted_out && <span className="badge red">ответил «Стоп»</span>}
              {s.window && <span className="badge green">писал боту &lt; 24 ч</span>}
              <span className="muted">отправлено {s.sent_count} · ответов {s.reply_count}</span>
            </div>
            <div className="small muted">
              {s.categories.length ? s.categories.join(', ') : 'любые запчасти'}{s.brands.length ? ` · ${s.brands.join(', ')}` : ''}
              {s.last_inbound_at ? ` · последний ответ ${ago(s.last_inbound_at)}` : ' · ещё не отвечал'}
            </div>
            {s.note && <p className="small" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{s.note}</p>}
            <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <button className="btn small secondary" disabled={busy} onClick={() => edit(s)}>Изменить</button>
              {s.status === 'active' && !s.opted_out ? (
                <button className="btn small secondary" disabled={busy} onClick={() => act({ action: 'set_status', id: s.id, status: 'paused' })}>Пауза</button>
              ) : (
                <button className="btn small" disabled={busy} onClick={() => act({ action: 'set_status', id: s.id, status: 'active' })}>Включить</button>
              )}
              <button className="btn small secondary" disabled={busy} onClick={() => act({ action: 'intro', id: s.id })}>
                <Ico icon={PaperPlaneTiltIcon} size={14} /> Приветствие
              </button>
              <button className="btn small danger" disabled={busy} onClick={() => act({ action: 'remove', id: s.id }, `Удалить «${s.company}» вместе с его предложениями?`)}>Удалить</button>
            </div>
          </div>
        ))
      )}
    </>
  );
}

// ---------- Тест и отправка ----------

function TestTab({ enabled }: { enabled: boolean }) {
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  useEffect(() => {
    api<{ items: Req[] }>('/api/admin/whatsapp?section=requests').then((r) => setReqs(r.items)).catch(() => setReqs([]));
  }, []);

  async function test(mode: 'text' | 'template' | 'hello') {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<any>('/api/admin/whatsapp', { body: { action: 'test', phone, mode } });
      haptic(r.ok ? 'success' : 'error');
      setResult(r.ok ? `✅ Отправлено (id ${String(r.id).slice(0, 18)}…). Проверьте WhatsApp.` : `❌ ${r.error}${r.hint ? `\n${r.hint}` : ''}`);
    } catch (e) {
      haptic('error');
      setResult(`❌ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function dispatch(r: Req) {
    if (!(await confirmMsg(`Отправить заявку «${r.title}» WhatsApp-поставщикам сейчас?`))) return;
    setBusy(true);
    setReport(null);
    try {
      const rep = await api<Report>('/api/admin/whatsapp', { body: { action: 'dispatch', request_id: r.id } });
      haptic('success');
      setReport(rep);
      api<{ items: Req[] }>('/api/admin/whatsapp?section=requests').then((x) => setReqs(x.items)).catch(() => null);
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <div className="section-title" style={{ marginTop: 0 }}>Тест — отправить на свой номер</div>
        {!enabled && <p className="warn small">Сначала задайте WA_PHONE_ID и WA_TOKEN на Vercel (вкладка «Настройка»).</p>}
        <input className="input" inputMode="tel" placeholder="+7 701 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <button className="btn small" disabled={busy || !phone} onClick={() => test('hello')}>hello_world</button>
          <button className="btn small secondary" disabled={busy || !phone} onClick={() => test('text')}>Текст</button>
          <button className="btn small secondary" disabled={busy || !phone} onClick={() => test('template')}>Шаблон заявки</button>
        </div>
        <p className="small muted" style={{ margin: '8px 0 0' }}>
          <b>hello_world</b> — готовый шаблон Meta, работает всегда (проверяет токен и номер). <b>Текст</b> — только если вы писали боту в последние 24 ч.
          <b> Шаблон заявки</b> — ваш одобренный шаблон из WA_TEMPLATE. Тестовый номер Meta пишет только номерам из его списка «To».
        </p>
        {result && <p className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 10 }}>{result}</p>}
      </div>

      <div className="section-title">Отправить открытую заявку поставщикам сейчас</div>
      <p className="small muted" style={{ marginTop: -6 }}>Новые заявки уходят сами. Здесь — повтор (например, после добавления поставщиков) или проверка на своей заявке.</p>
      {!reqs ? (
        <Loader />
      ) : reqs.length === 0 ? (
        <Empty icon={PaperPlaneTiltIcon} text="Открытых заявок «Ищу» сейчас нет" />
      ) : (
        reqs.map((r) => (
          <div className="card" key={r.id}>
            <div style={{ fontWeight: 600 }}>{r.title}</div>
            <div className="small muted">
              {r.city || 'Весь Казахстан'}{r.quality ? ` · ${r.quality}` : ''}{r.budget ? ` · до ${Number(r.budget).toLocaleString('ru-RU')} ₸` : ''} · {ago(r.created_at)}
              {' · '}предложений {r.offers} · в WhatsApp отправлено {r.waSent}
            </div>
            <button className="btn small secondary" style={{ marginTop: 8 }} disabled={busy || !enabled} onClick={() => dispatch(r)}>
              <Ico icon={PaperPlaneTiltIcon} size={14} /> Отправить поставщикам
            </button>
          </div>
        ))
      )}
      {report && (
        <div className="card">
          <b>Отправлено {report.sent}, ошибок {report.failed}</b>
          {report.note && <p className="small muted">{report.note}</p>}
          {report.items.map((i, n) => (
            <div className="small" key={n} style={{ marginTop: 4 }}>
              {i.ok ? '✅' : '❌'} {i.company} · {fmtPhone(i.phone)} · {i.via === 'template' ? 'шаблон' : 'текст'}{i.error ? ` — ${i.error}` : ''}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------- Журнал ----------

function LogTab() {
  const [items, setItems] = useState<Msg[] | null>(null);
  const [unknown, setUnknown] = useState<Unknown[]>([]);

  const load = useCallback(
    () =>
      api<{ items: Msg[]; unknown: Unknown[] }>('/api/admin/whatsapp?section=log')
        .then((r) => {
          setItems(r.items);
          setUnknown(r.unknown);
        })
        .catch((e) => {
          setItems([]);
          alertMsg(e.message);
        }),
    [],
  );
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  if (!items) return <Loader />;
  return (
    <>
      {unknown.length > 0 && (
        <div className="card">
          <div className="section-title" style={{ marginTop: 0 }}>Писали незнакомые номера</div>
          {unknown.map((u) => (
            <div key={u.phone} className="small" style={{ marginBottom: 8 }}>
              <b>{fmtPhone(u.phone)}</b> · {ago(u.created_at)}{u.n > 1 ? ` · сообщений: ${u.n}` : ''}
              <div className="muted">«{u.text}»</div>
              <a className="btn small secondary" style={{ marginTop: 4 }} href={`/admin?tab=whatsapp&wa_phone=${u.phone}`}>
                <Ico icon={PlusIcon} size={14} /> Добавить как поставщика
              </a>
            </div>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <Empty icon={WhatsappLogoIcon} text="Сообщений ещё не было" />
      ) : (
        items.map((m) => (
          <div className="card" key={m.id} style={{ padding: '10px 12px' }}>
            <div className="small meta-line">
              <span className="inline">
                <Ico icon={m.direction === 'in' ? ArrowDownLeftIcon : ArrowUpRightIcon} size={13} /> {m.direction === 'in' ? 'от' : 'к'} {m.company || fmtPhone(m.phone)}
              </span>
              <span className="muted">{m.kind} · {m.status} · {ago(m.created_at)}</span>
            </div>
            {m.text && <div className="small" style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{m.text.length > 300 ? `${m.text.slice(0, 300)}…` : m.text}</div>}
            {m.parsed && (
              <div className="small muted" style={{ marginTop: 4 }}>
                → {m.parsed.intent}{m.parsed.price ? ` · ${Number(m.parsed.price).toLocaleString('ru-RU')} ₸` : ''}{m.parsed.quality ? ` · ${m.parsed.quality}` : ''}
                {m.parsed.note ? ` · ${m.parsed.note}` : ''} ({m.parsed.by === 'ai' ? 'ИИ' : 'по словам'})
              </div>
            )}
            {m.error && <div className="small error-text" style={{ whiteSpace: 'pre-wrap' }}>{m.error}</div>}
          </div>
        ))
      )}
    </>
  );
}

// ---------- Настройка ----------

function SetupTab({ s }: { s: Status }) {
  return (
    <div className="card">
      <div className="section-title" style={{ marginTop: 0 }}>Как подключить WhatsApp (Meta Cloud API)</div>
      <ol className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8 }}>
        <li><b>developers.facebook.com</b> → My Apps → Create App → тип <b>Business</b> → добавить продукт <b>WhatsApp</b>.</li>
        <li>WhatsApp → <b>API Setup</b>: скопируйте <b>Phone number ID</b> → переменная <code>WA_PHONE_ID</code>. Для проверки подойдёт тестовый номер Meta: в поле «To» добавьте свой номер.</li>
        <li>Токен: временный (24 ч) — с той же страницы; постоянный — Business Settings → System Users → Add → Generate token (права <i>whatsapp_business_messaging</i>, <i>whatsapp_business_management</i>) → <code>WA_TOKEN</code>.</li>
        <li>Придумайте строку для <code>WA_VERIFY_TOKEN</code>. App settings → Basic → <b>App secret</b> → <code>WA_APP_SECRET</code> (защита вебхука).</li>
        <li>Vercel → Environment Variables → добавьте переменные → <b>Redeploy</b>.</li>
        <li>WhatsApp → <b>Configuration</b> → Webhook: Callback URL <code style={{ wordBreak: 'break-all' }}>{s.webhookUrl}</code>, Verify token — ваш <code>WA_VERIFY_TOKEN</code> → Verify and save → в Webhook fields подпишитесь на <b>messages</b>.</li>
        <li>Проверка: вкладка «Тест и отправка» → <b>hello_world</b> на свой номер. Потом ответьте боту любым сообщением — он появится в «Журнале» (значит, вебхук работает).</li>
        <li>
          Шаблон для заявок (когда поставщик не писал боту больше 24 ч): WhatsApp Manager → Message templates → Create → категория <b>Utility</b>, язык <b>Русский</b>, имя например <code>wanted_request</code>, текст:
          <pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '6px 0', padding: 8, background: 'var(--tint-teal)', borderRadius: 8 }}>
{`🔎 Запрос от мастера TauAppAll №{{1}}
{{2}}
{{3}}

Есть в наличии? Ответьте на это сообщение ценой — например «есть, 55000 оригинал» или «нет».
Чтобы больше не получать запросы, ответьте СТОП.`}
          </pre>
          Примеры подстановок: A1B2 · Дисплей iPhone 15 Pro Max · 📍 Алматы · бюджет до 60 000 ₸ · качество: Оригинал. После одобрения (обычно минуты–часы) → <code>WA_TEMPLATE=wanted_request</code>, <code>WA_TEMPLATE_LANG=ru</code> → Redeploy.
        </li>
        <li>Чтобы писать не только тестовым номерам: подключите свой номер (не занятый обычным WhatsApp) и пройдите проверку бизнеса в Meta Business Suite. Ответы поставщиков и ваши ответы в течение 24 ч — бесплатны, шаблоны — по тарифу Meta (центы за сообщение).</li>
      </ol>
      <div className="info-rows small" style={{ marginTop: 12 }}>
        <div><span>WA_PHONE_ID</span><span>{s.phoneId ?? '—'}</span></div>
        <div><span>WA_TOKEN</span><span>{s.enabled ? 'задан' : '—'}</span></div>
        <div><span>WA_VERIFY_TOKEN</span><span>{s.verifyToken ? 'задан' : '—'}</span></div>
        <div><span>WA_APP_SECRET</span><span>{s.appSecret ? 'задан' : 'не задан — ответы поставщиков не принимаются'}</span></div>
        <div><span>WA_TEMPLATE</span><span>{s.template ? `${s.template} (${s.templateLang})` : '—'}</span></div>
        <div><span>ANTHROPIC_API_KEY</span><span>{s.ai ? 'задан' : '—'}</span></div>
        <div><span>Вебхук</span><span style={{ wordBreak: 'break-all', textAlign: 'right' }}>{s.webhookUrl}</span></div>
      </div>
    </div>
  );
}
