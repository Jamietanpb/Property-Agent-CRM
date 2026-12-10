// Client-side photo compression (spec §6.5): JPEG data URLs sized for IndexedDB.

function dataUrlBytes(dataUrl) {
  const i = dataUrl.indexOf(',');
  const b64 = dataUrl.slice(i + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall through to <img> (e.g. older Safari, HEIC) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function encode(source, maxEdge, quality) {
  const sw = source.width || source.naturalWidth;
  const sh = source.height || source.naturalHeight;
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const hgt = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // flatten transparency for JPEG
  ctx.fillRect(0, 0, w, hgt);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, hgt);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { dataUrl, w, h: hgt, bytes: dataUrlBytes(dataUrl) };
}

/**
 * compressImage(file, { maxEdge = 1280, quality = 0.72, maxBytes = 350_000 })
 *   -> Promise<{ id, dataUrl, w, h, bytes }>
 * Steps quality down to 0.5, then maxEdge to 960, if the result is still too big.
 */
export async function compressImage(file, { maxEdge = 1280, quality = 0.72, maxBytes = 350_000 } = {}) {
  if (!file || (file.type && !file.type.startsWith('image/'))) throw new Error('Not an image file');
  const source = await decode(file);
  try {
    let q = quality;
    let edge = maxEdge;
    let out = encode(source, edge, q);
    while (out.bytes > maxBytes && q > 0.5) {
      q = Math.max(0.5, Math.round((q - 0.08) * 100) / 100);
      out = encode(source, edge, q);
    }
    if (out.bytes > maxBytes && edge > 960) {
      edge = 960;
      q = quality;
      out = encode(source, edge, q);
      while (out.bytes > maxBytes && q > 0.5) {
        q = Math.max(0.5, Math.round((q - 0.08) * 100) / 100);
        out = encode(source, edge, q);
      }
    }
    return { id: crypto.randomUUID(), ...out };
  } finally {
    if (typeof source.close === 'function') source.close();
  }
}
