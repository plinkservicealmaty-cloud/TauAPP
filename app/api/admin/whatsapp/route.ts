import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, cleanText, cleanMultiline, env } from '@/lib/server';
import { waNumber } from '@/lib/phone';
import { BRANDS, CITIES, OTHER_BRAND, SUPPLIER_CATEGORIES, listingTitle } from '@/lib/catalog';
import { waEnabled, waPhoneId, waApiVersion, waTemplate, waTemplateLang, waVerifyToken, waAppSecret, waSendText, waSendTemplate, inWindow } from '@/lib/whatsapp';
import { dispatchWantedToWhatsApp, loadRequestForDispatch, waRecipients, requestTemplateParams, type WaSupplier } from '@/lib/wa-wanted';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Админка → WhatsApp: поставщики, с которыми бот общается в WhatsApp, тест отправки, журнал, состояние настройки.
 *  GET ?section=status | suppliers | log | requests
 *  POST { action: 'save' | 'set_status' | 'remove' | 'test' | 'intro' | 'dispatch', … }
 */

const DAY = 24 * 3600_000;
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

function webhookUrl() {
  const app = env.appUrl();
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '';
  // Вебхук лучше ставить прямо на Vercel — он работает, даже если сервер tauappall.kz недоступен
  return `${vercel || app}/api/whatsapp`;
}

export const GET = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const section = req.nextUrl.searchParams.get('section') || 'status';
  const since = new Date(Date.now() - DAY).toISOString();

  if (section === 'status') {
    const head = { count: 'exact' as const, head: true };
    const [active, paused, optedOut, sent24, in24, failed24, offers] = await Promise.all([
      db().from('wa_suppliers').select('id', head).eq('status', 'active').eq('opted_out', false),
      db().from('wa_suppliers').select('id', head).eq('status', 'paused'),
      db().from('wa_suppliers').select('id', head).eq('opted_out', true),
      db().from('wa_messages').select('id', head).eq('direction', 'out').gt('created_at', since),
      db().from('wa_messages').select('id', head).eq('direction', 'in').gt('created_at', since),
      db().from('wa_messages').select('id', head).eq('direction', 'out').eq('status', 'failed').gt('created_at', since),
      db().from('wanted_offers').select('id', head).not('wa_supplier_id', 'is', null),
    ]);
    const tableMissing = !!active.error;
    const id = waPhoneId();
    return {
      enabled: waEnabled(),
      tableMissing,
      phoneId: id ? `${id.slice(0, 4)}…${id.slice(-3)}` : null,
      apiVersion: waApiVersion(),
      template: waTemplate() || null,
      templateLang: waTemplateLang(),
      verifyToken: !!waVerifyToken(),
      appSecret: !!waAppSecret(),
      ai: !!(process.env.ANTHROPIC_API_KEY || '').trim(),
      webhookUrl: webhookUrl(),
      counts: {
        active: active.count ?? 0,
        paused: paused.count ?? 0,
        optedOut: optedOut.count ?? 0,
        sent24: sent24.count ?? 0,
        in24: in24.count ?? 0,
        failed24: failed24.count ?? 0,
        offers: offers.count ?? 0,
      },
    };
  }

  if (section === 'suppliers') {
    const [{ data, error }, { data: app }] = await Promise.all([
      db().from('wa_suppliers').select('*').order('status').order('company').limit(500),
      db().from('suppliers').select('id,company,city').eq('status', 'approved').order('company').limit(300),
    ]);
    dbErr(error);
    const items = ((data ?? []) as WaSupplier[]).map((s) => ({ ...s, window: inWindow(s.last_inbound_at) }));
    return { items, appSuppliers: app ?? [], categories: SUPPLIER_CATEGORIES.filter((c) => c.parts).map((c) => c.name), brands: BRANDS.filter((b) => b.name !== OTHER_BRAND).map((b) => b.name), cities: CITIES };
  }

  if (section === 'log') {
    const { data, error } = await db()
      .from('wa_messages')
      .select('id,wa_supplier_id,phone,request_id,direction,kind,text,status,error,parsed,created_at,supplier:wa_suppliers(company)')
      .order('created_at', { ascending: false })
      .limit(80);
    dbErr(error);
    const items = ((data ?? []) as any[]).map((m) => ({ ...m, company: m.supplier?.company ?? null, supplier: undefined }));
    // Незнакомые номера за 7 дней — чтобы добавить их как поставщиков одним нажатием
    const { data: unk } = await db()
      .from('wa_messages')
      .select('phone,text,created_at')
      .is('wa_supplier_id', null)
      .eq('direction', 'in')
      .gt('created_at', new Date(Date.now() - 7 * DAY).toISOString())
      .order('created_at', { ascending: false })
      .limit(100);
    const unknown = new Map<string, { phone: string; text: string; created_at: string; n: number }>();
    for (const m of (unk ?? []) as any[]) {
      const prev = unknown.get(m.phone);
      if (prev) prev.n++;
      else unknown.set(m.phone, { phone: m.phone, text: m.text, created_at: m.created_at, n: 1 });
    }
    return { items, unknown: [...unknown.values()] };
  }

  if (section === 'requests') {
    // Последние открытые заявки — чтобы отправить любую WhatsApp-поставщикам вручную (проверка или повтор)
    const { data, error } = await db()
      .from('wanted_requests')
      .select('id,brand,model,part,city,quality,budget,offers,status,expires_at,created_at')
      .eq('status', 'open')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(15);
    dbErr(error);
    const ids = (data ?? []).map((r: any) => r.id);
    const { data: disp } = ids.length ? await db().from('wa_dispatches').select('request_id,status').in('request_id', ids) : { data: [] };
    const sent = new Map<string, number>();
    for (const d of (disp ?? []) as any[]) sent.set(d.request_id, (sent.get(d.request_id) ?? 0) + 1);
    return {
      items: (data ?? []).map((r: any) => ({
        id: r.id,
        title: listingTitle(r.part, r.model),
        brand: r.brand,
        city: r.city,
        quality: r.quality,
        budget: r.budget,
        offers: r.offers,
        created_at: r.created_at,
        waSent: sent.get(r.id) ?? 0,
      })),
    };
  }
  throw new HttpError(400, 'Неизвестный раздел');
});

async function supplierOrThrow(id: unknown): Promise<WaSupplier> {
  if (!isUuid(id)) throw new HttpError(400, 'Нет поставщика');
  const { data, error } = await db().from('wa_suppliers').select('*').eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Поставщик не найден');
  return data as WaSupplier;
}

const list = (v: unknown, allowed: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)) : []);

export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));

  switch (b.action) {
    case 'save': {
      const phone = waNumber(b.phone);
      if (!phone) throw new HttpError(400, 'Номер в формате +7 701 123 45 67');
      const company = cleanText(b.company, 80);
      if (company.length < 2) throw new HttpError(400, 'Укажите название компании');
      const city = cleanText(b.city, 40);
      const fields = {
        phone,
        company,
        contact_name: cleanText(b.contact_name, 60) || null,
        city: city && CITIES.includes(city) ? city : null,
        brands: list(b.brands, BRANDS.map((x) => x.name)),
        categories: list(b.categories, SUPPLIER_CATEGORIES.map((c) => c.name)),
        supplier_id: isUuid(b.supplier_id) ? b.supplier_id : null,
        note: cleanMultiline(b.note, 300) || null,
        updated_at: new Date().toISOString(),
      };
      if (b.id) {
        const s = await supplierOrThrow(b.id);
        const { error } = await db().from('wa_suppliers').update(fields).eq('id', s.id);
        if (error?.code === '23505') throw new HttpError(400, 'Поставщик с таким номером уже есть');
        dbErr(error);
        return { ok: true, id: s.id };
      }
      const { data, error } = await db().from('wa_suppliers').insert(fields).select('id').single();
      if (error?.code === '23505') throw new HttpError(400, 'Поставщик с таким номером уже есть');
      dbErr(error);
      return { ok: true, id: data!.id };
    }

    case 'set_status': {
      const s = await supplierOrThrow(b.id);
      const status = ['active', 'paused', 'blocked'].includes(b.status) ? b.status : 'active';
      // «Включить» — админ договорился с поставщиком: снимаем и «Стоп»
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (status === 'active') patch.opted_out = false;
      const { error } = await db().from('wa_suppliers').update(patch).eq('id', s.id);
      dbErr(error);
      return { ok: true };
    }

    case 'remove': {
      const s = await supplierOrThrow(b.id);
      const { error } = await db().from('wa_suppliers').delete().eq('id', s.id);
      dbErr(error);
      return { ok: true };
    }

    // Проверка настройки: отправить сообщение на свой номер
    case 'test': {
      const phone = waNumber(b.phone);
      if (!phone) throw new HttpError(400, 'Номер в формате +7 701 123 45 67');
      if (!waEnabled()) throw new HttpError(400, 'WhatsApp не настроен: добавьте WA_PHONE_ID и WA_TOKEN на Vercel и сделайте Redeploy');
      const mode = ['text', 'template', 'hello'].includes(b.mode) ? b.mode : 'text';
      const sample = { id: '00000000-0000-0000-0000-000000000000', user_id: 0, brand: 'Apple', model: 'iPhone 15 Pro Max', part: 'Дисплей', quality: 'Оригинал', budget: 60000, city: 'Алматы', note: null };
      const r =
        mode === 'hello'
          ? await waSendTemplate(phone, 'hello_world', 'en_US', [])
          : mode === 'template'
            ? waTemplate()
              ? await waSendTemplate(phone, waTemplate(), waTemplateLang(), requestTemplateParams(sample, 'TEST'))
              : { ok: false as const, error: 'Не задан WA_TEMPLATE', code: null, hint: 'Создайте шаблон в WhatsApp Manager, дождитесь одобрения и укажите его имя в переменной WA_TEMPLATE.' }
            : await waSendText(phone, '✅ Тест TauAppAll: WhatsApp для поставщиков настроен. Ответьте любым сообщением — проверим вебхук.');
      await db().from('wa_messages').insert({
        phone,
        direction: 'out',
        kind: `test:${mode}`,
        wa_id: r.ok ? r.id || null : null,
        text: `[тест: ${mode}]`,
        status: r.ok ? 'sent' : 'failed',
        error: r.ok ? null : `${r.error}${r.hint ? `\n${r.hint}` : ''}`,
      });
      return r.ok ? { ok: true, id: r.id } : { ok: false, error: r.error, hint: r.hint, code: r.code };
    }

    // Приветствие поставщику (работает, если он писал боту в последние 24 ч; иначе — подсказка)
    case 'intro': {
      const s = await supplierOrThrow(b.id);
      if (!waEnabled()) throw new HttpError(400, 'WhatsApp не настроен');
      const text =
        `Здравствуйте${s.contact_name ? `, ${s.contact_name}` : ''}! Это бот TauAppAll — площадки мастеров по ремонту телефонов (tauappall.kz).\n\n` +
        `Когда мастер ищет запчасть по вашему профилю, я пришлю запрос: «Ищут дисплей iPhone 15 Pro Max, Алматы». ` +
        `Ответьте ценой — например «есть, 55000 оригинал» — и мастер сразу получит ваше предложение. Если нет — «нет».\n\n` +
        `Чтобы не получать запросы, ответьте СТОП.`;
      const r = await waSendText(s.phone, text);
      await db().from('wa_messages').insert({ wa_supplier_id: s.id, phone: s.phone, direction: 'out', kind: 'intro', wa_id: r.ok ? r.id || null : null, text, status: r.ok ? 'sent' : 'failed', error: r.ok ? null : `${r.error}${r.hint ? `\n${r.hint}` : ''}` });
      if (r.ok) await db().from('wa_suppliers').update({ last_sent_at: new Date().toISOString(), sent_count: s.sent_count + 1 }).eq('id', s.id);
      return r.ok
        ? { ok: true }
        : { ok: false, error: r.error, hint: r.code === 131047 ? 'Поставщик ещё не писал боту. Попросите его отправить любое сообщение (например «Старт») на номер бота — после этого приветствие и запросы уйдут обычным текстом.' : r.hint };
    }

    // Отправить открытую заявку WhatsApp-поставщикам сейчас (проверка или повтор после добавления поставщиков)
    case 'dispatch': {
      const w = await loadRequestForDispatch(String(b.request_id || ''));
      if (!w) throw new HttpError(404, 'Заявка не найдена');
      if (!waEnabled()) throw new HttpError(400, 'WhatsApp не настроен');
      const recipients = await waRecipients(w);
      if (!recipients.length) return { sent: 0, failed: 0, items: [], note: 'Некому отправлять: нет подходящих активных поставщиков, или всем уже отправляли, или исчерпан дневной лимит' };
      return dispatchWantedToWhatsApp(w, recipients);
    }

    default:
      throw new HttpError(400, 'Неизвестное действие');
  }
});
