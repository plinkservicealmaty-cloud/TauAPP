'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Память экрана со списком: фильтры, загруженные карточки и место прокрутки
 * сохраняются, когда мастер открывает объявление, и возвращаются по кнопке «Назад».
 *
 * Хранится в sessionStorage — живёт, пока открыто приложение. Фильтры возвращаются всегда,
 * а список и прокрутка — только если с ухода прошло меньше 5 минут (иначе грузим свежие объявления).
 */
const MAX_AGE_MS = 5 * 60 * 1000;
type Snap<T> = { data: T; y: number; at: number };

function read<T>(key: string): Snap<T> | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Snap<T>;
    return s && typeof s.at === 'number' && s.data ? s : null;
  } catch {
    return null;
  }
}

function write(key: string, snap: Snap<unknown>) {
  try {
    sessionStorage.setItem(key, JSON.stringify(snap));
  } catch {
    /* приватный режим или нет места — просто не запоминаем */
  }
}

export function useScreenMemory<T>(key: string) {
  const [snap] = useState(() => read<T>(key));
  const fresh = !!snap && Date.now() - snap.at < MAX_AGE_MS;
  const data = useRef<T | null>(snap?.data ?? null);
  const y = useRef(fresh ? snap!.y : 0);

  const save = useCallback(() => {
    if (data.current !== null) write(key, { data: data.current, y: y.current, at: Date.now() });
  }, [key]);

  /** Вызывать при каждом изменении фильтров / списка. */
  const remember = useCallback(
    (d: T) => {
      data.current = d;
      save();
    },
    [save],
  );

  // useLayoutEffect: прокрутку запоминаем до того, как следующий экран прокрутит страницу наверх
  useLayoutEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (fresh && snap!.y > 0) {
      const go = () => window.scrollTo(0, snap!.y);
      go();
      requestAnimationFrame(go);
      timers.push(setTimeout(go, 80), setTimeout(go, 250));
    }
    const onScroll = () => {
      y.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('scroll', onScroll);
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { saved: snap?.data ?? null, fresh, remember };
}
