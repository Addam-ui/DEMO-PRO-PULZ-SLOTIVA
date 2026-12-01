import { h, openModal } from './ui.js';

export const photoAccept = 'image/*,.heic,.heif,.avif';
const maxUpload = 20 * 1024 * 1024;

async function getPreview(file) {
  if (!file.size) throw new Error('Vybraný soubor je prázdný.');
  if (file.size > maxUpload) throw new Error('Fotografie může mít nejvýše 20 MB. Zkuste menší kopii.');
  let response;
  try {
    response = await fetch('/api/app/photos/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new Error('Fotografii se nepodařilo odeslat. Zkontrolujte připojení.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) window.dispatchEvent(new CustomEvent('auth:required'));
  if (!response.ok || !data.preview) {
    throw new Error(data.error || (response.status === 413
      ? 'Fotografie je příliš velká. Zkuste menší kopii.'
      : 'Náhled fotografie se nepodařilo připravit. Zkuste to znovu.'));
  }
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error('Náhled fotografie se nepodařilo otevřít.'));
    image.src = data.preview;
  });
  return image;
}

function encode(image, rectangle, maxEdge, limit) {
  const { x, y, width, height } = rectangle;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Prohlížeč nedokáže vytvořit výřez.');
  for (const reduction of [1, 0.8, 0.6, 0.45, 0.32, 0.22, 0.15]) {
    const scale = Math.min(1, maxEdge / Math.max(width, height)) * reduction;
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    for (const type of ['image/webp', 'image/png', 'image/jpeg']) {
      if (type === 'image/jpeg') {
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      for (const quality of type === 'image/png' ? [1] : [0.87, 0.73, 0.56, 0.41]) {
        const value = canvas.toDataURL(type, quality);
        if (!value.startsWith(`data:${type};base64,`)) break;
        if (value.length <= limit) return value;
      }
    }
  }
  throw new Error('Výřez se nepodařilo uložit. Zkuste menší výřez nebo jinou fotografii.');
}

function crop(image, { limit, maxEdge, aspect, keepWhole }) {
  return new Promise((resolve, reject) => {
    let result = null;
    const modal = openModal({ title: 'Upravit fotografii', size: 'modal-sm', onClose: () => resolve(result) });
    const slider = (min, max, value, label) => h('input', { type: 'range', min, max, value, 'aria-label': label });
    const zoom = slider(100, 300, 100, 'Přiblížení');
    const horizontal = slider(0, 100, 50, 'Vodorovný posun');
    const vertical = slider(0, 100, 50, 'Svislý posun');
    const whole = h('input', { type: 'checkbox', checked: keepWhole });
    const canvas = h('canvas', { role: 'img', 'aria-label': 'Náhled výsledné fotografie',
      style: { display: 'block', maxWidth: '100%', maxHeight: '37vh', margin: '0 auto', borderRadius: '8px' } });
    const context = canvas.getContext('2d');
    let rectangle;

    function paint() {
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      const width = whole.checked ? w : Math.min(w, h * aspect) * 100 / zoom.value;
      const height = whole.checked ? h : width / aspect;
      rectangle = { x: (w - width) * horizontal.value / 100, y: (h - height) * vertical.value / 100, width, height };
      zoom.disabled = whole.checked;
      horizontal.disabled = whole.checked || w - width < 1;
      vertical.disabled = whole.checked || h - height < 1;
      const scale = 360 / Math.max(width, height);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.drawImage(image, rectangle.x, rectangle.y, width, height, 0, 0, canvas.width, canvas.height);
    }

    if (!context) {
      reject(new Error('Prohlížeč nedokáže vytvořit výřez.'));
      modal.close();
      return;
    }
    const label = (name, control) => h('label', { class: 'field' }, name, control);
    modal.body.append(canvas, h('label', { class: 'check-line' }, whole, 'Použít celý obrázek'),
      label('Přiblížení', zoom), label('Vodorovný posun', horizontal), label('Svislý posun', vertical));
    for (const control of [whole, zoom, horizontal, vertical]) control.addEventListener('input', paint);
    modal.foot.append(
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: modal.close }, 'Zrušit'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => {
        try { result = encode(image, rectangle, maxEdge, limit); }
        catch (error) { reject(error); }
        modal.close();
      } }, 'Použít fotografii'),
    );
    paint();
  });
}

export async function photoData(file, { limit = 210_000, maxEdge = 640, aspect = 1, keepWhole = false } = {}) {
  if (!file) return undefined;
  return crop(await getPreview(file), { limit, maxEdge, aspect, keepWhole });
}
