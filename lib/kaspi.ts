'use client';

// Разбор прайс-листа Kaspi (kaspi_catalog) прямо в телефоне — на сервер уходят уже готовые товары пачками.
//
// <kaspi_catalog xmlns="kaspiShopping">
//   <company>…</company>
//   <offers>
//     <offer sku="12345">
//       <model>Дисплей iPhone 13 Pro OLED</model>
//       <brand>Apple</brand>
//       <availabilities><availability available="yes" storeId="PP1"/></availabilities>
//       <price>45000</price>   (или <cityprices><cityprice cityId="750000000">45000</cityprice></cityprices>)
//     </offer>
//   </offers>
// </kaspi_catalog>
//
// В стандартном прайсе Kaspi нет фото и категорий. Если в файле есть <picture> — фото тоже заберём.
import { guessBrand, guessCategory, guessModel } from './importGuess';

export type ImportItem = {
  sku: string;
  title: string;
  brand: string | null;
  model: string | null;
  category: string | null; // null — не распознали, возьмём категорию по умолчанию
  price: number;
  in_stock: boolean;
  picture: string | null;
};

export type ParsedPrice = {
  company: string | null;
  items: ImportItem[];
  skipped: { sku: string; title: string; reason: string }[];
  hasPictures: boolean;
};

/** Читает файл в нужной кодировке (Kaspi требует UTF-8, но выгрузки из 1С бывают в windows-1251). */
export async function readXmlFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const head = new TextDecoder('latin1').decode(buf.slice(0, 300));
  const enc = /encoding=["']([\w-]+)["']/i.exec(head)?.[1]?.toLowerCase() || 'utf-8';
  try {
    return new TextDecoder(enc).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

const child = (el: Element, name: string) => el.getElementsByTagNameNS('*', name)[0] ?? el.getElementsByTagName(name)[0] ?? null;
const text = (el: Element | null) => (el?.textContent || '').replace(/\s+/g, ' ').trim();

export function parseKaspiXml(xml: string): ParsedPrice {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Файл не похож на XML — проверьте, что это прайс-лист');

  let offers = Array.from(doc.getElementsByTagNameNS('*', 'offer'));
  if (!offers.length) offers = Array.from(doc.getElementsByTagName('offer'));
  if (!offers.length) throw new Error('В файле нет товаров (<offer>). Нужен прайс-лист Kaspi в формате XML.');

  const company = text(child(doc.documentElement, 'company')) || null;
  const items: ImportItem[] = [];
  const skipped: ParsedPrice['skipped'] = [];
  const seen = new Set<string>();
  let hasPictures = false;

  for (const o of offers) {
    const sku = (o.getAttribute('sku') || o.getAttribute('id') || '').trim().slice(0, 64);
    const title = (text(child(o, 'model')) || text(child(o, 'name'))).slice(0, 100);
    if (!sku) {
      skipped.push({ sku: '—', title, reason: 'нет артикула (sku)' });
      continue;
    }
    if (seen.has(sku)) {
      skipped.push({ sku, title, reason: 'повтор артикула' });
      continue;
    }
    if (title.length < 3) {
      skipped.push({ sku, title, reason: 'нет названия' });
      continue;
    }
    const priceText = text(child(o, 'price')) || text(child(o, 'cityprice'));
    const price = Math.round(Number(priceText.replace(/[^\d.]/g, '')));
    if (!priceText || !Number.isFinite(price) || price < 0 || price > 10_000_000) {
      skipped.push({ sku, title, reason: 'нет цены' });
      continue;
    }
    // Наличие: хотя бы один склад available="yes". Нет блока availabilities — считаем, что в наличии.
    const av = Array.from(o.getElementsByTagNameNS('*', 'availability'));
    const in_stock = av.length === 0 || av.some((a) => (a.getAttribute('available') || '').toLowerCase() === 'yes');

    const pic = text(child(o, 'picture')) || text(child(o, 'image'));
    const picture = /^https?:\/\//i.test(pic) ? pic.slice(0, 500) : null;
    if (picture) hasPictures = true;

    const brand = guessBrand(text(child(o, 'brand')) || text(child(o, 'vendor')), title);
    seen.add(sku);
    items.push({ sku, title, brand, model: guessModel(brand, title), category: guessCategory(title), price, in_stock, picture });
  }
  return { company, items, skipped, hasPictures };
}
