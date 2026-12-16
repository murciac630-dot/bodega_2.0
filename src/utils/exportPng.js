export const buildSafePngFilename = (prefix = 'Comprobante', identifier = '') => {
  const sanitize = (text) =>
    String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);

  const cleanPrefix = sanitize(prefix) || 'Comprobante';
  const cleanId = sanitize(identifier);
  return cleanId ? `${cleanPrefix}_${cleanId}.png` : `${cleanPrefix}.png`;
};

const waitForImages = (rootEl, timeoutMs = 2500) => {
  const imgs = Array.from(rootEl.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();

  return Promise.all(
    imgs.map(
      (img) =>
        new Promise((resolve) => {
          if (img.complete) {
            if (img.naturalWidth === 0) img.style.display = 'none';
            resolve();
            return;
          }
          const timer = window.setTimeout(resolve, timeoutMs);
          img.addEventListener(
            'load',
            () => {
              window.clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
          img.addEventListener(
            'error',
            () => {
              window.clearTimeout(timer);
              img.style.display = 'none';
              resolve();
            },
            { once: true }
          );
        })
    )
  );
};

export const downloadElementAsPng = async (
  element,
  filename = 'Comprobante.png',
  { scale = 2, minWidth = 720, padding = 20, backgroundColor = '#ffffff' } = {}
) => {
  if (!element) {
    throw new Error('No se encontró el comprobante para exportar');
  }

  const { default: html2canvas } = await import('html2canvas');

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue even if font readiness check fails
    }
  }

  const captureWidth = Math.max(minWidth, Math.ceil(element.getBoundingClientRect().width || 0));
  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.zIndex = '-1';
  wrapper.style.backgroundColor = backgroundColor;
  wrapper.style.padding = `${padding}px`;
  wrapper.style.width = `${captureWidth + padding * 2}px`;
  wrapper.style.boxSizing = 'border-box';

  const clone = element.cloneNode(true);
  clone.style.width = `${captureWidth}px`;
  clone.style.maxWidth = 'none';
  clone.style.margin = '0';
  clone.style.boxShadow = 'none';

  // Ensure nested tables don't clip horizontally when captured on mobile viewports
  clone.querySelectorAll('.overflow-x-auto').forEach((node) => {
    node.style.overflow = 'visible';
  });

  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);

  try {
    await waitForImages(wrapper);

    const canvas = await html2canvas(wrapper, {
      scale,
      backgroundColor,
      useCORS: true,
      allowTaint: false,
      logging: false,
      width: wrapper.offsetWidth,
      height: wrapper.offsetHeight,
      windowWidth: Math.max(wrapper.offsetWidth + 40, 820)
    });

    const triggerLinkDownload = (href, revokeAfter = false) => {
      const link = document.createElement('a');
      link.href = href;
      link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (revokeAfter) {
        window.setTimeout(() => URL.revokeObjectURL(href), 2000);
      }
    };

    await new Promise((resolve, reject) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              try {
                triggerLinkDownload(canvas.toDataURL('image/png'), false);
                resolve();
              } catch (err) {
                reject(err);
              }
              return;
            }
            const url = URL.createObjectURL(blob);
            triggerLinkDownload(url, true);
            resolve();
          },
          'image/png',
          1
        );
      } else {
        try {
          triggerLinkDownload(canvas.toDataURL('image/png'), false);
          resolve();
        } catch (err) {
          reject(err);
        }
      }
    });
  } finally {
    if (wrapper.parentNode) {
      wrapper.parentNode.removeChild(wrapper);
    }
  }
};
