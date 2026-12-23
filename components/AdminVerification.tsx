'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { MapPinIcon, SealCheckIcon, WarningIcon } from '@phosphor-icons/react';
import { Loader, Empty, Ico } from './ui';
import { api, alertMsg, confirmMsg, haptic, ago, openLink } from '@/lib/client';

/** Админ-панель → «Галочки»: заявки на статус «Проверенный мастер» (только для админов, текст на русском). */
type Status = 'pending' | 'approved' | 'rejected';
type R = {
  id: string; company: string; bin: string; bin_ok: boolean; city: string; address: string; gis_url: string; photos: string[];
  show_public: boolean; status: Status; reject_reason: string | null; created_at: string;
  user: { id: number; name: string; username: string | null; phone: string | null; verified: boolean };
};
const FILTERS: { v: Status; label: string }[] = [
  { v: 'pending', label: 'Новые' },
  { v: 'approved', label: 'Одобренные' },
  { v: 'rejected', label: 'Отклонённые' },
];

export default function AdminVerification() {
  const [status, setStatus] = useState<Status>('pending');
  const [items, setItems] = useState<R[] | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    setItems(null);
    return api<{ items: R[] }>(`/api/admin/verification?status=${status}`)
      .then((r) => setItems(r.items))
      .catch((e) => {
        setItems([]);
        alertMsg(e.message);
      });
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(id: string, action: 'approve' | 'reject') {
    if (action === 'approve' && !(await confirmMsg('Выдать галочку «Проверенный мастер»?'))) return;
    try {
      await api('/api/admin/verification', { body: { id, action, reason } });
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

      {items === null ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={SealCheckIcon} text="Заявок нет" />
      ) : (
        items.map((r) => (
          <div key={r.id} className="card stack" style={{ gap: 8 }}>
            <div>
              <Link href={`/seller/${r.user.id}`} style={{ fontWeight: 700 }}>{r.user.name}</Link>
              <div className="muted small">
                ID {r.user.id}
                {r.user.username && <> · @{r.user.username}</>}
                {r.user.phone && <> · +{r.user.phone.replace(/\D/g, '')}</>} · {ago(r.created_at)}
              </div>
            </div>
            <div>
              <b>{r.company}</b>
              <div className="small">
                БИН/ИИН: {r.bin}{' '}
                {!r.bin_ok && (
                  <span className="warn inline">
                    <Ico icon={WarningIcon} size={13} /> контрольная цифра не сходится — проверьте
                  </span>
                )}
              </div>
            </div>
            <div className="small inline"><Ico icon={MapPinIcon} size={14} /> {r.city}, {r.address}</div>
            <button type="button" className="btn small secondary" onClick={() => openLink(r.gis_url)}>Открыть карточку 2ГИС</button>
            {r.photos.length > 0 && (
              <div className="photos">
                {r.photos.map((p) => (
                  <img key={p} src={p} alt="" className="photo-slot" style={{ objectFit: 'cover', cursor: 'pointer' }} onClick={() => openLink(p)} />
                ))}
              </div>
            )}
            <div className="muted small">{r.show_public ? 'Адрес и 2ГИС покажем в профиле' : 'Адрес в профиле не показывать'}</div>
            {r.status === 'rejected' && r.reject_reason && <div className="small warn">Причина отказа: {r.reject_reason}</div>}

            {r.status === 'pending' &&
              (rejecting === r.id ? (
                <>
                  <textarea className="input" rows={2} maxLength={300} placeholder="Причина отказа — её увидит мастер" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="row">
                    <button type="button" className="btn small danger" onClick={() => act(r.id, 'reject')}>Отклонить</button>
                    <button type="button" className="btn small secondary" onClick={() => setRejecting(null)}>Отмена</button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <button type="button" className="btn small" onClick={() => act(r.id, 'approve')}>Одобрить</button>
                  <button type="button" className="btn small secondary" onClick={() => { setRejecting(r.id); setReason(''); }}>Отклонить…</button>
                </div>
              ))}
          </div>
        ))
      )}
    </>
  );
}
