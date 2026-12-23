'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircleIcon, FileArrowUpIcon, PackageIcon, WarningIcon, XCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon } from '@/components/ui';
import { useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, price } from '@/lib/client';
import { SUPPLIER_CATEGORIES } from '@/lib/catalog';
import { DEFAULT_IMPORT_CATEGORY } from '@/lib/importGuess';
import { parseKaspiXml, readXmlFile, ParsedPrice } from '@/lib/kaspi';

type Result = { added: number; updated: number; skipped: number; photos: number; outOfStock: number; hiddenNoPhoto: number };

/** Склад → «Загрузить прайс Kaspi (XML)»: до 2000 товаров за раз, повторная загрузка обновляет цены и наличие по артикулу. */
export default function ImportPage() {
  const { t } = useT();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [parsed, setParsed] = useState<ParsedPrice | null>(null);
  const [fileName, setFileName] = useState('');
  const [defaultCategory, setDefaultCategory] = useState(DEFAULT_IMPORT_CATEGORY);
  const [markMissing, setMarkMissing] = useState(true);
  const [copyPhotos, setCopyPhotos] = useState(true);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ supplier: { status: string } | null }>('/api/supplier/me')
      .then((r) => setAllowed(r.supplier?.status === 'approved'))
      .catch(() => setAllowed(false));
  }, []);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setResult(null);
    setParsed(null);
    try {
      if (f.size > 15 * 1024 * 1024) throw new Error(t('Файл больше 15 МБ'));
      const p = parseKaspiXml(await readXmlFile(f));
      setFileName(f.name);
      setParsed(p);
      setCopyPhotos(p.hasPictures);
      haptic('success');
    } catch (e) {
      alertMsg(t((e as Error).message));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function run() {
    if (!parsed?.items.length) return;
    setRunning(true);
    setDone(0);
    const total: Result = { added: 0, updated: 0, skipped: 0, photos: 0, outOfStock: 0, hiddenNoPhoto: 0 };
    const size = copyPhotos && parsed.hasPictures ? 20 : 100;
    try {
      for (let i = 0; i < parsed.items.length; i += size) {
        const chunk = parsed.items.slice(i, i + size);
        const r = await api<{ added: number; updated: number; skipped: number; photos: number; hiddenNoPhoto?: number }>('/api/supplier/import', {
          body: { action: 'batch', items: chunk, defaultCategory, copyPhotos: copyPhotos && parsed.hasPictures },
        });
        total.added += r.added;
        total.updated += r.updated;
        total.skipped += r.skipped;
        total.photos += r.photos;
        total.hiddenNoPhoto += r.hiddenNoPhoto ?? 0;
        setDone(Math.min(parsed.items.length, i + chunk.length));
      }
      if (markMissing) {
        const r = await api<{ outOfStock: number }>('/api/supplier/import', { body: { action: 'finish', skus: parsed.items.map((x) => x.sku) } });
        total.outOfStock = r.outOfStock;
      }
      haptic('success');
      setResult(total);
    } catch (e) {
      alertMsg(`${t('Загрузка остановилась')}: ${(e as Error).message}`);
    } finally {
      setRunning(false);
    }
  }

  if (allowed === null) return <Page nav={false}><Loader /></Page>;
  if (!allowed) {
    return (
      <Page nav={false}>
        <Empty icon={PackageIcon} text={t('Загрузка прайса доступна одобренным поставщикам.')}>
          <Link href="/supplier" className="btn">{t('На склад')}</Link>
        </Empty>
      </Page>
    );
  }

  // Сводка по категориям для предпросмотра
  const cats = new Map<string, number>();
  for (const it of parsed?.items ?? []) {
    const c = it.category ?? `${defaultCategory} *`;
    cats.set(c, (cats.get(c) ?? 0) + 1);
  }
  const unknown = (parsed?.items ?? []).filter((x) => !x.category).length;

  return (
    <Page nav={false}>
      <h1>{t('Загрузить прайс Kaspi')}</h1>
      <p className="muted small" style={{ marginTop: -4 }}>
        {t('XML-файл прайс-листа, который вы загружаете в Kaspi Магазин. До 2000 товаров. Повторная загрузка обновит цены и наличие по артикулу — без дублей.')}
      </p>

      {result ? (
        <div className="card stack">
          <div className="inline" style={{ gap: 8 }}>
            <Ico icon={CheckCircleIcon} size={22} /> <b>{t('Готово!')}</b>
          </div>
          <span>{t('Добавлено новых: {n}', { n: result.added })}</span>
          <span>{t('Обновлено (цена, наличие): {n}', { n: result.updated })}</span>
          {result.outOfStock > 0 && <span>{t('Нет в файле → «нет в наличии»: {n}', { n: result.outOfStock })}</span>}
          {result.photos > 0 && <span>{t('Загружено фото: {n}', { n: result.photos })}</span>}
          {result.skipped > 0 && <span className="warn">{t('Пропущено с ошибками: {n}', { n: result.skipped })}</span>}
          {result.hiddenNoPhoto > 0 && (
            <span className="warn">
              {t('Оборудование без фото скрыто: {n}. Добавьте фото в товар и верните его в продажу.', { n: result.hiddenNoPhoto })}
            </span>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            {t('Проверьте категории и модели у товаров со звёздочкой в предпросмотре — их можно поправить в карточке товара.')}
          </p>
          <Link href="/supplier" className="btn">{t('На склад')}</Link>
        </div>
      ) : (
        <>
          <button type="button" className="btn secondary" disabled={running} onClick={() => fileRef.current?.click()}>
            <Ico icon={FileArrowUpIcon} size={18} /> {parsed ? t('Выбрать другой файл') : t('Выбрать файл XML')}
          </button>
          <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" hidden onChange={(e) => onFile(e.target.files?.[0])} />

          {parsed && (
            <>
              <div className="card stack" style={{ marginTop: 12 }}>
                <b>{fileName}</b>
                {parsed.company && <span className="small muted">{parsed.company}</span>}
                <span>{t('Товаров к загрузке: {n}', { n: parsed.items.length })}</span>
                {parsed.skipped.length > 0 && (
                  <span className="small warn inline" style={{ gap: 6 }}>
                    <Ico icon={WarningIcon} size={15} />
                    {t('Пропущено: {n}', { n: parsed.skipped.length })} —{' '}
                    {parsed.skipped.slice(0, 3).map((s) => `${s.sku}: ${t(s.reason)}`).join('; ')}
                    {parsed.skipped.length > 3 ? '…' : ''}
                  </span>
                )}
                <div className="small muted">
                  {[...cats.entries()].map(([c, n]) => (
                    <div key={c}>{t(c.replace(' *', ''))}{c.endsWith(' *') ? ' *' : ''} — {n}</div>
                  ))}
                </div>
              </div>

              <div className="card stack">
                <div className="field" style={{ margin: 0 }}>
                  <div className="label">
                    {t('Категория для нераспознанных товаров')} {unknown > 0 ? `(${unknown})` : ''}
                  </div>
                  <select className="input" value={defaultCategory} disabled={running} onChange={(e) => setDefaultCategory(e.target.value)}>
                    {SUPPLIER_CATEGORIES.map((c) => (
                      <option key={c.name} value={c.name}>{t(c.name)}</option>
                    ))}
                  </select>
                </div>
                <label className="toggle">
                  <span>{t('Товары, которых нет в файле, отметить «нет в наличии»')}</span>
                  <input type="checkbox" checked={markMissing} disabled={running} onChange={(e) => setMarkMissing(e.target.checked)} />
                </label>
                {parsed.hasPictures && (
                  <label className="toggle">
                    <span>{t('Загрузить фото по ссылкам из файла (дольше)')}</span>
                    <input type="checkbox" checked={copyPhotos} disabled={running} onChange={(e) => setCopyPhotos(e.target.checked)} />
                  </label>
                )}
              </div>

              <div className="section-title">{t('Предпросмотр')}</div>
              {parsed.items.slice(0, 15).map((it) => (
                <div key={it.sku} className="card listing-card" style={{ padding: 10 }}>
                  <AppIcon icon={it.in_stock ? PackageIcon : XCircleIcon} size="sm" tone={it.in_stock ? 'tint' : 'soft'} />
                  <div className="listing-body">
                    <div style={{ fontWeight: 600 }}>{it.title}</div>
                    <div className="small muted">
                      {t(it.category ?? defaultCategory)}
                      {!it.category ? ' *' : ''}
                      {it.model ? ` · ${it.model}` : it.brand ? ` · ${t(it.brand)}` : ''} · {t('арт.')} {it.sku}
                    </div>
                    <div className="listing-price" style={{ fontSize: 16 }}>{price(it.price)}</div>
                  </div>
                </div>
              ))}
              {parsed.items.length > 15 && <p className="small muted">{t('…и ещё {n}', { n: parsed.items.length - 15 })}</p>}

              {running && (
                <div className="card stack">
                  <b>{t('Загружаем… {done} из {total}', { done, total: parsed.items.length })}</b>
                  <div style={{ height: 8, borderRadius: 4, background: 'var(--field-bg)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.round((done / Math.max(1, parsed.items.length)) * 100)}%`, height: '100%', background: 'var(--accent)', transition: 'width .3s' }} />
                  </div>
                  <span className="small muted">{t('Не закрывайте приложение до конца загрузки.')}</span>
                </div>
              )}

              <button type="button" className="btn accent" disabled={running || !parsed.items.length} onClick={run}>
                <Ico icon={FileArrowUpIcon} size={18} /> {running ? t('Загружаем…') : t('Загрузить {n} товаров', { n: parsed.items.length })}
              </button>
            </>
          )}

          {!parsed && (
            <div className="card small muted" style={{ marginTop: 12 }}>
              {t('Как получить файл: в Kaspi Магазине откройте раздел с прайс-листом и скачайте XML, или возьмите файл, который ваша 1С / сайт выгружает для Kaspi. Фото и категорий в прайсе Kaspi нет: категорию и модель мы определим по названию, фото можно добавить к товарам потом.')}
            </div>
          )}
        </>
      )}
    </Page>
  );
}
