import { NextRequest } from 'next/server';
import { route, requireUser, db, HttpError } from '@/lib/server';

export const dynamic = 'force-dynamic';
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Формат по сигнатуре файла: JPEG (FF D8 FF), PNG (89 50 4E 47), WEBP (RIFF….WEBP). */
function sniff(b: Buffer): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof Blob)) throw new HttpError(400, 'Нет файла');
  if (!TYPES[file.type]) throw new HttpError(400, 'Можно загружать только JPG, PNG или WEBP');
  if (file.size > 4 * 1024 * 1024) throw new HttpError(400, 'Фото больше 4 МБ');

  // Тип, который назвал браузер, можно подделать — формат определяем по первым байтам самого файла
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = sniff(buf);
  if (!ext) throw new HttpError(400, 'Файл не похож на фото. Можно загружать только JPG, PNG или WEBP');

  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db()
    .storage.from('photos')
    .upload(path, buf, { contentType: MIME[ext], cacheControl: '31536000' });
  if (error) {
    console.error(error);
    throw new HttpError(500, 'Не удалось загрузить фото');
  }
  const { data } = db().storage.from('photos').getPublicUrl(path);
  return { url: data.publicUrl };
});
