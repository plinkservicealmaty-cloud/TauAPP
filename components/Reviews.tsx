'use client';

import { useCallback, useEffect, useState } from 'react';
import { StarIcon, TrashIcon, PencilSimpleIcon, SealCheckIcon } from '@phosphor-icons/react';
import { Ico, UserAvatar } from './ui';
import { useApp, useT } from './AppProvider';
import { api, alertMsg, confirmMsg, haptic, ago } from '@/lib/client';

/** Отзывы о мастерах и поставщиках: звёзды в карточках и блок «Отзывы» в профиле. */

type Review = {
  id: string;
  rating: number;
  text: string | null;
  created_at: string;
  author: { id: number; name: string; avatar: string | null; verified: boolean };
  mine: boolean;
};
type Data = {
  avg: number | null;
  count: number;
  items: Review[];
  mine: { rating: number; text: string | null } | null;
  cannot: string | null;
  canDelete: boolean;
};

const fmtAvg = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** ★★★★☆ */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const full = Math.round(value);
  return (
    <span className="stars" aria-label={`${fmtAvg(value)} / 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon key={i} size={size} weight={i <= full ? 'fill' : 'regular'} className={i <= full ? 'on' : ''} />
      ))}
    </span>
  );
}

/** Короткая строка «★ 4,8 (12)» — в карточке мастера / услуги. Нет отзывов — ничего не показываем. */
export function ReviewsSummary({ rating }: { rating?: { avg: number; count: number } | null }) {
  if (!rating || !rating.count) return null;
  return (
    <span className="rating-line">
      <StarIcon size={14} weight="fill" /> {fmtAvg(rating.avg)} <span className="muted">({rating.count})</span>
    </span>
  );
}

/** Блок «Отзывы»: средняя оценка, «Оставить отзыв», список. user — мастер, supplier — поставщик. */
export function ReviewsBlock({ user, supplier }: { user?: number; supplier?: string }) {
  const { me } = useApp();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const query = user ? `user=${user}` : `supplier=${supplier}`;

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/reviews?${query}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  function startEdit() {
    haptic();
    setRating(data?.mine?.rating ?? 0);
    setText(data?.mine?.text ?? '');
    setEditing(true);
  }

  async function send() {
    if (!rating) {
      haptic('error');
      return alertMsg(t('Поставьте оценку от 1 до 5 звёзд'));
    }
    setBusy(true);
    try {
      await api('/api/reviews', { body: { ...(user ? { user } : { supplier }), rating, text } });
      haptic('success');
      setEditing(false);
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!(await confirmMsg(t('Удалить отзыв?')))) return;
    try {
      await api(`/api/reviews?id=${id}`, { method: 'DELETE' });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  // База ещё не готова или другая ошибка — обычным людям блок не показываем, админу — причину
  if (err) return me?.isAdmin ? <p className="small muted">🛠 {t('Отзывы')}: {err}</p> : null;
  if (!data) return null;

  const shown = all ? data.items : data.items.slice(0, 5);
  const selfReview = data.cannot === 'Нельзя оставить отзыв о себе';

  return (
    <div className="reviews">
      <div className="section-title">{t('Отзывы')}</div>
      <div className="card stack">
        <div className="reviews-head">
          {data.count > 0 && data.avg != null ? (
            <>
              <b className="reviews-avg">{fmtAvg(data.avg)}</b>
              <div>
                <Stars value={data.avg} size={18} />
                <div className="small muted">{t('Отзывов: {n}', { n: data.count })}</div>
              </div>
            </>
          ) : (
            <span className="muted small">{t('Отзывов пока нет — будьте первым.')}</span>
          )}
        </div>

        {editing ? (
          <div className="stack">
            <div className="star-pick" role="radiogroup" aria-label={t('Оценка')}>
              {[1, 2, 3, 4, 5].map((i) => (
                <button
                  key={i}
                  type="button"
                  className={i <= rating ? 'on' : ''}
                  aria-label={`${i}`}
                  onClick={() => {
                    haptic();
                    setRating(i);
                  }}
                >
                  <StarIcon size={30} weight={i <= rating ? 'fill' : 'regular'} />
                </button>
              ))}
            </div>
            <textarea
              className="input"
              rows={3}
              maxLength={1000}
              placeholder={t('Как прошла сделка: качество, сроки, общение')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="row">
              <button type="button" className="btn" disabled={busy} onClick={send}>
                {busy ? t('Сохраняем…') : t('Отправить')}
              </button>
              <button type="button" className="btn secondary" style={{ flex: 'none', width: 'auto' }} onClick={() => setEditing(false)}>
                {t('Отмена')}
              </button>
            </div>
          </div>
        ) : data.cannot ? (
          !selfReview && <p className="small muted" style={{ margin: 0 }}>{t(data.cannot)}</p>
        ) : (
          <button type="button" className="btn secondary" onClick={startEdit}>
            <Ico icon={data.mine ? PencilSimpleIcon : StarIcon} size={18} /> {data.mine ? t('Изменить мой отзыв') : t('Оставить отзыв')}
          </button>
        )}
      </div>

      {shown.map((r) => (
        <div key={r.id} className="card review-item">
          <div className="review-top">
            <UserAvatar name={r.author.name} src={r.author.avatar} size="sm" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="review-name">
                {r.author.name} {r.author.verified && <Ico icon={SealCheckIcon} size={14} />}
              </div>
              <div className="inline small muted" style={{ gap: 6 }}>
                <Stars value={r.rating} size={13} /> {ago(r.created_at)}
              </div>
            </div>
            {(r.mine || data.canDelete) && (
              <button type="button" className="icon-btn" aria-label={t('Удалить')} onClick={() => remove(r.id)}>
                <Ico icon={TrashIcon} size={16} />
              </button>
            )}
          </div>
          {r.text && <p className="review-text">{r.text}</p>}
        </div>
      ))}
      {data.items.length > shown.length && (
        <button type="button" className="btn secondary" onClick={() => setAll(true)}>
          {t('Показать все отзывы ({n})', { n: data.items.length })}
        </button>
      )}
    </div>
  );
}
