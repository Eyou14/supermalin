/**
 * Réduit une photo avant l'envoi : côté le plus long limité à `maxSide` px, recompressée en WebP/JPEG.
 * Une photo de téléphone de 8 Mo tombe à ~200 Ko : pages bien plus rapides, et les données EXIF (position GPS) sont retirées.
 * En cas d'échec (format non géré, navigateur ancien), le fichier d'origine est renvoyé tel quel.
 */
export const optimizeImage = async (file: File, maxSide = 1600, quality = 0.82): Promise<File> => {
  try {
    if (!file.type.startsWith('image/') || /gif|svg/.test(file.type)) return file;
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, quality));
    let blob = await toBlob('image/webp');
    let ext = 'webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await toBlob('image/jpeg');
      ext = 'jpg';
    }
    if (!blob || (blob.size >= file.size && scale === 1)) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${base}.${ext}`, { type: blob.type });
  } catch {
    return file;
  }
};
