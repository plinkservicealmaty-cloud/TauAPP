'use client';

import { useRef, useState } from 'react';
import { CameraIcon, CircleNotchIcon, PencilSimpleIcon } from '@phosphor-icons/react';
import { Ico, TrustBadge, UserAvatar } from './ui';
import { useApp, useT } from './AppProvider';
import { api, alertMsg, compressImage, confirmMsg, haptic } from '@/lib/client';

/** Кабинет: аватарка (фото или логотип сервиса) и название — так мастера видят вас в объявлениях и услугах. */
export default function ProfileHead() {
  const { me, reload } = useApp();
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!me) return null;
  const u = me.user;

  async function save(body: Record<string, unknown>) {
    await api('/api/me', { method: 'PATCH', body });
    haptic('success');
    await reload();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploading(true);
    try {
      const blob = await compressImage(f);
      const form = new FormData();
      form.append('file', blob, 'avatar.jpg');
      const { url } = await api<{ url: string }>('/api/upload', { form });
      await save({ avatar: url });
    } catch (err) {
      alertMsg((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function removeAvatar() {
    if (!(await confirmMsg(t('Убрать фото профиля?')))) return;
    try {
      await save({ avatar: null });
    } catch (err) {
      alertMsg((err as Error).message);
    }
  }

  async function saveName() {
    setBusy(true);
    try {
      await save({ display_name: draft.trim() });
      setEditing(false);
    } catch (err) {
      alertMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card profile-head">
      <button type="button" className="avatar-edit" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label={t('Сменить фото')}>
        <UserAvatar name={u.name} src={u.avatar} tone="accent" />
        <span className="avatar-cam">
          {uploading ? <CircleNotchIcon size={14} weight="bold" className="spin" /> : <CameraIcon size={14} weight="fill" />}
        </span>
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />

      <div style={{ flex: 1, minWidth: 0 }}>
        {editing ? (
          <>
            <input
              className="input"
              autoFocus
              maxLength={40}
              placeholder={t('Название сервиса или ваше имя')}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              style={{ marginBottom: 8 }}
            />
            <div className="row">
              <button type="button" className="btn small" disabled={busy} onClick={saveName}>{busy ? t('Сохраняем…') : t('Сохранить')}</button>
              <button type="button" className="btn small secondary" onClick={() => setEditing(false)}>{t('Отмена')}</button>
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>
              {t('Оставьте пустым — будет имя из Telegram: {name}', { name: u.tg_name || '' })}
            </div>
          </>
        ) : (
          <>
            <h2 className="profile-name">
              <span>{u.name}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Изменить название')}
                onClick={() => {
                  setDraft(u.display_name || '');
                  setEditing(true);
                }}
              >
                <Ico icon={PencilSimpleIcon} size={18} />
              </button>
            </h2>
            <TrustBadge verified={u.verified} phone={u.phone_verified} />
            <div className="muted small" style={{ marginTop: 4 }}>
              {!u.display_name && !u.avatar ? t('Добавьте название сервиса и логотип — так вам больше доверяют.') : t('Ваш Telegram ID: {id}', { id: u.id })}
            </div>
            {u.avatar && (
              <button type="button" className="link small" style={{ background: 'none', border: 0, padding: 0, marginTop: 4, cursor: 'pointer' }} onClick={removeAvatar}>
                {t('Убрать фото')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
