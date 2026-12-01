import { h, icon, openModal } from './ui.js';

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



/**
 * Editace výřezu fotografie před odesláním do databáze.
 * Výsledek vždy pochází z canvasu, i když je vstupní fotografie velmi malá.
 * Vrací data URL nebo null po zrušení. Bez externích knihoven a bez uploadu na cizí server.
 */
export async function cropPhoto(file, { shape = 'square', maxEdge = 640, limitBytes = 150_000 } = {}) {
  if (!file) return null;
  const bitmap = await getPreview(file);
  const landscape = shape === 'landscape';
  const width = landscape ? 800 : 560;
  const height = landscape ? 450 : 560;
  const canvas = h('canvas', { class: 'crop-canvas', width: String(width), height: String(height), 'aria-label': 'Náhled výřezu fotografie' });
  const ctx = canvas.getContext('2d');
  if (!ctx) { throw new Error('Prohlížeč nedokáže upravit obrázek.'); }
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let drag = null;
  const baseScale = Math.max(width / bitmap.width, height / bitmap.height);
  const bounds = () => ({
    x: Math.max(0, (bitmap.width * baseScale * zoom - width) / 2),
    y: Math.max(0, (bitmap.height * baseScale * zoom - height) / 2),
  });
  function render() {
    const b = bounds();
    offsetX = Math.max(-b.x, Math.min(b.x, offsetX));
    offsetY = Math.max(-b.y, Math.min(b.y, offsetY));
    const w = bitmap.width * baseScale * zoom;
    const hh = bitmap.height * baseScale * zoom;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, (width - w) / 2 + offsetX, (height - hh) / 2 + offsetY, w, hh);
  }
  render();
  const range = h('input', { class: 'crop-range', type: 'range', min: '1', max: '3', step: '0.05', value: '1', 'aria-label': 'Přiblížení fotografie' });
  range.addEventListener('input', () => { zoom = Number(range.value); render(); });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: offsetX, oy: offsetY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const bounds = canvas.getBoundingClientRect();
    offsetX = drag.ox + (e.clientX - drag.x) * (width / bounds.width);
    offsetY = drag.oy + (e.clientY - drag.y) * (height / bounds.height);
    render();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  const encode = () => {
    for (const targetEdge of [maxEdge, 540, 420, 330, 240, 180]) {
      const ratio = Math.min(1, targetEdge / Math.max(width, height));
      const out = document.createElement('canvas');
      out.width = Math.round(width * ratio);
      out.height = Math.round(height * ratio);
      out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
      for (const type of ['image/webp', 'image/png', 'image/jpeg']) {
        if (type === 'image/jpeg') {
          const context = out.getContext('2d');
          context.globalCompositeOperation = 'destination-over';
          context.fillStyle = '#fff';
          context.fillRect(0, 0, out.width, out.height);
        }
        for (const quality of type === 'image/png' ? [1] : [0.86, 0.72, 0.55, 0.4]) {
          const value = out.toDataURL(type, quality);
          if (!value.startsWith(`data:${type};base64,`)) break;
          if (value.length <= Math.floor(limitBytes * 4 / 3) + 24) return value;
        }
      }
    }
    throw new Error('Výřez se nepodařilo dostatečně zmenšit. Zkuste jinou fotografii.');
  };
  return new Promise((resolve) => {
    let answer = null;
    const modal = openModal({ title: landscape ? 'Upravit fotografii pozadí' : 'Upravit výřez fotografie', size: 'modal-photo', onClose: () => {
      resolve(answer);
    } });
    const hint = h('p', { class: 'hint' }, 'Fotografii posuňte tažením a pomocí posuvníku nastavte přiblížení. Uloží se přesně tento výřez.');
    modal.body.append(h('div', { class: `crop-stage ${landscape ? 'crop-wide' : 'crop-square'}` }, canvas),
      h('div', { class: 'crop-controls' }, icon('search', 17), range), hint);
    const error = h('div', { class: 'hint', role: 'alert' });
    modal.foot.append(error,
      h('button', { type: 'button', class: 'btn btn-secondary', onClick: modal.close }, 'Zrušit'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => {
        try { answer = encode(); modal.close(); }
        catch (err) { error.textContent = err.message; }
      } }, icon('check', 16), 'Použít výřez'));
  });
}

/** Vzhledově jednotné ovládání výběru fotky; data se odešlou až v onChange. */
export function imagePicker({ label, value = '', shape = 'square', maxEdge = 640, limitBytes = 150_000, onChange, onRemove }) {
  const file = h('input', { type: 'file', class: 'image-upload-native', accept: photoAccept, 'aria-label': label });
  const thumbnail = h('div', { class: `image-upload-preview ${shape === 'landscape' ? 'is-wide' : ''}` });
  const subtitle = h('span', { class: 'image-upload-subtitle' }, 'HEIC, JPG, PNG, WebP, GIF nebo AVIF');
  function show(src) {
    thumbnail.replaceChildren(src ? h('img', { src, alt: label }) : icon('user', 25));
  }
  show(value);
  let currentValue = value;
  const removeButton = onRemove ? h('button', { type: 'button', class: 'btn btn-ghost', onClick: async () => {
    removeButton.disabled = true;
    try { await onRemove(); currentValue = ''; show(''); removeButton.hidden = true; }
    catch (err) { subtitle.textContent = err.message; subtitle.classList.add('danger-text'); }
    finally { removeButton.disabled = false; }
  } }, 'Odebrat') : null;
  if (removeButton) removeButton.hidden = !value;
  const button = h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => file.click() }, icon('plus', 15), value ? 'Změnit fotografii' : 'Vybrat fotografii');
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    button.disabled = true;
    if (removeButton) removeButton.disabled = true;
    subtitle.textContent = 'Připravuji náhled fotografie…';
    subtitle.classList.remove('danger-text');
    try {
      const result = await cropPhoto(chosen, { shape, maxEdge, limitBytes });
      subtitle.textContent = 'HEIC, JPG, PNG, WebP, GIF nebo AVIF';
      if (result && file.isConnected) {
        await onChange(result);
        show(result);
        currentValue = result;
        if (removeButton) removeButton.hidden = false;
        button.lastChild.textContent = ' Změnit fotografii';
      }
    } catch (err) {
      subtitle.textContent = err.message;
      subtitle.classList.add('danger-text');
    } finally {
      file.value = '';
      button.disabled = false;
      if (removeButton) removeButton.disabled = false;
    }
  });
  return h('div', { class: 'image-upload', role: 'group', 'aria-label': label },
    thumbnail,
    h('div', { class: 'image-upload-actions' }, h('div', { class: 'image-upload-label' }, label),
      h('div', { class: 'image-upload-buttons' }, button, removeButton), subtitle, file));
}
