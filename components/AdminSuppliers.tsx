'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { StorefrontIcon } from '@phosphor-icons/react';
import { Loader, Empty, SupplierLogo } from './ui';
import { api, alertMsg, confirmMsg, haptic, ago } from '@/lib/client';

type Status = 'pending' | 'approved' | 'rejected' | 'blocked';
type S = {
  id: string; company: string; contact_name: string; phone: string; city: string; description: string | null;
  logo: string | null; status: Status; reject_reason: string | null; created_at: string; updated_at: string;
  owner: { id: number; first_name: string | null; last_name: string | null; username: string | null };
};

const FILTERS: { v: Status; label: string }[] = [
  { v: 'pending', label: 'Заявки' },
  { v: 'approved', label: 'Одобренные' },
  { v: 'rejected', label: 'Отклонённые' },
  { v: 'blocked', label: 'Заблокированные' },
];

export default function AdminSuppliers() {
  const [status, setStatus] = useState<Status>('pending');
  const [items, setItems] = useState<S[] | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    setItems(null);
    return api<{ items: S[] }>(`/api/admin?section=suppliers&status=${status}`)
      .then((r) => setItems(r.items))
      .catch((e) => {
        setItems([]);
        alertMsg(e.message);
      });
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !(await confirmMsg(confirmText))) return;
    try {
      await api('/api/admin', { body });
      haptic('success');
      setRejecting(null);
      setReason('');
      load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  return (
    <>
      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f.v} type="button" className={`chip ${status === f.v ? 'active' : ''}`} onClick={() => setStatus(f.v)}>
            {f.label}
          </button>
        ))}
      </div>

      {!items ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={StorefrontIcon} text={status === 'pending' ? 'Новых заявок нет' : 'Пусто'} />
      ) : (
        items.map((s) => {
          const owner = [s.owner.first_name, s.owner.last_name].filter(Boolean).join(' ') || 'Без имени';
          return (
            <div className="card" key={s.id}>
              <div className="profile-head" style={{ marginBottom: 10 }}>
                <SupplierLogo logo={s.logo} name={s.company} size="md" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{s.company}</div>
                  <div className="muted small">
                    {s.city} · {ago(s.updated_at)}
                  </div>
                </div>
              </div>
              <div className="info-rows small" style={{ marginBottom: 8 }}>
                <div><span>Контакт</span><span>{s.contact_name}</span></div>
                <div><span>Телефон</span><span><a href={`tel:${s.phone}`} style={{ color: 'var(--link)' }}>{s.phone}</a></span></div>
                <div><span>Telegram</span><span>{s.owner.username ? `@${s.owner.username}` : owner} · ID {s.owner.id}</span></div>
              </div>
              {s.description && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{s.description}</p>}
              {s.status === 'rejected' && s.reject_reason && <p className="small warn">Причина отказа: {s.reject_reason}</p>}

              {rejecting === s.id ? (
                <div style={{ marginTop: 10 }}>
                  <textarea
                    className="input"
                    rows={2}
                    maxLength={300}
                    autoFocus
                    placeholder="Причина: её увидит поставщик"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <div className="row">
                    <button className="btn small secondary" onClick={() => setRejecting(null)}>Отмена</button>
                    <button className="btn small danger" onClick={() => act({ action: 'reject_supplier', supplier_id: s.id, reason })}>Отклонить</button>
                  </div>
                </div>
              ) : (
                <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  {(s.status === 'pending' || s.status === 'rejected') && (
                    <button className="btn small" onClick={() => act({ action: 'approve_supplier', supplier_id: s.id })}>Одобрить</button>
                  )}
                  {s.status === 'pending' && (
                    <button className="btn small secondary" onClick={() => { setRejecting(s.id); setReason(''); }}>Отклонить</button>
                  )}
                  {s.status === 'approved' && (
                    <>
                      <Link href={`/suppliers/${s.id}`} className="btn small secondary">Витрина</Link>
                      <button className="btn small danger" onClick={() => act({ action: 'block_supplier', supplier_id: s.id }, `Заблокировать «${s.company}»? Товары скроются из каталога.`)}>
                        Блок
                      </button>
                    </>
                  )}
                  {s.status === 'blocked' && (
                    <button className="btn small secondary" onClick={() => act({ action: 'unblock_supplier', supplier_id: s.id })}>Разблокировать</button>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </>
  );
}
