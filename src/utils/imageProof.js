export const MAX_PROOF_DATA_URL_LENGTH = 420000;
export const MAX_PAYMENT_PROOFS_PER_ORDER = 8;
const ALLOWED_IMAGE_DATA_PREFIXES = [
  'data:image/jpeg;base64,',
  'data:image/png;base64,',
  'data:image/webp;base64,'
];

export const getOrderProofIds = (order) => {
  if (!order) return [];
  const rawList = Array.isArray(order.soportePagoIds)
    ? order.soportePagoIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
    : [];
  if (rawList.length > 0) {
    return [...new Set(rawList)];
  }
  if (order.tieneSoportePago && typeof order.id === 'string' && order.id.trim()) {
    return [order.id.trim()];
  }
  return [];
};

export const allocatePaymentProofDocIds = (baseId, count, existingIds = []) => {
  const cleanBase = typeof baseId === 'string' ? baseId.trim() : '';
  const safeCount = Math.max(0, Math.floor(Number(count) || 0));
  if (!cleanBase || safeCount === 0) return [];

  const used = new Set(
    (Array.isArray(existingIds) ? existingIds : []).filter(
      (id) => typeof id === 'string' && id.trim().length > 0
    )
  );
  const allocated = [];
  let seq = 2;

  for (let i = 0; i < safeCount; i += 1) {
    if (!used.has(cleanBase)) {
      used.add(cleanBase);
      allocated.push(cleanBase);
      continue;
    }
    let candidate = `${cleanBase}__p${seq}`;
    while (used.has(candidate)) {
      seq += 1;
      candidate = `${cleanBase}__p${seq}`;
    }
    used.add(candidate);
    allocated.push(candidate);
    seq += 1;
  }

  return allocated;
};

export const isValidProofDataUrl = (value) => {
  if (typeof value !== 'string') return false;
  if (value.length <= 30 || value.length > 450000) return false;
  const matchedPrefix = ALLOWED_IMAGE_DATA_PREFIXES.find((prefix) => value.startsWith(prefix));
  if (!matchedPrefix) return false;
  const payload = value.slice(matchedPrefix.length);
  return payload.length > 0 && !/\s/.test(payload);
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No fue posible leer el archivo seleccionado'));
    reader.readAsDataURL(file);
  });

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No fue posible procesar la imagen'));
    img.src = src;
  });

const renderResizedJpeg = (img, maxDimension, qualities) => {
  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDimension / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No fue posible inicializar el procesador de imagen');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = '';
  for (const quality of qualities) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_PROOF_DATA_URL_LENGTH) {
      return { dataUrl, width, height };
    }
  }
  return { dataUrl, width, height };
};

export const compressPaymentProofImage = async (file) => {
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (JPG, PNG o WebP)');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('La imagen supera el tamaño máximo permitido (15 MB)');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const primary = renderResizedJpeg(img, 960, [0.72, 0.56, 0.42]);
  if (primary.dataUrl.length <= MAX_PROOF_DATA_URL_LENGTH && isValidProofDataUrl(primary.dataUrl)) {
    return primary;
  }

  const fallback = renderResizedJpeg(img, 680, [0.56, 0.42, 0.3]);
  if (fallback.dataUrl.length <= MAX_PROOF_DATA_URL_LENGTH && isValidProofDataUrl(fallback.dataUrl)) {
    return fallback;
  }

  throw new Error(
    'La imagen sigue siendo demasiado pesada tras comprimirla. Toma otra fotografía más ligera.'
  );
};
