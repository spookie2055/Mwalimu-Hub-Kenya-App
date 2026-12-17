const DEFAULT_MAX_DIM = 240;
const DEFAULT_MAX_BYTES = 150 * 1024; // 150 KB

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((base64.length * 3) / 4);
}

// [3] Low data use: prefer WebP compression and export lightweight thumbnail generator
export function resizeImageUnderLimit(
  file: File,
  maxDim = DEFAULT_MAX_DIM,
  maxBytes = DEFAULT_MAX_BYTES,
  preferWebp = true
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const tryEncode = (dim: number, mime: string, quality?: number): string => {
          const scale = Math.min(1, dim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return String(reader.result);
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL(mime, quality);
        };

        if (preferWebp) {
          for (const q of [0.85, 0.72, 0.58]) {
            const webpUrl = tryEncode(maxDim, 'image/webp', q);
            if (
              webpUrl.startsWith('data:image/webp') &&
              webpUrl.length <= maxBytes &&
              estimateDataUrlBytes(webpUrl) <= maxBytes
            ) {
              resolve(webpUrl);
              return;
            }
          }
        }

        const pngUrl = tryEncode(maxDim, 'image/png');
        if (pngUrl.length <= maxBytes && estimateDataUrlBytes(pngUrl) <= maxBytes) {
          resolve(pngUrl);
          return;
        }

        const dims = [maxDim, Math.min(200, maxDim), 160, 128];
        for (const dim of dims) {
          for (const mime of ['image/webp', 'image/jpeg']) {
            for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
              const candidate = tryEncode(dim, mime, q);
              if (
                candidate.length <= maxBytes &&
                estimateDataUrlBytes(candidate) <= maxBytes
              ) {
                resolve(candidate);
                return;
              }
            }
          }
        }

        reject(
          new Error(
            `Image could not be compressed below ${Math.round(maxBytes / 1024)} KB. Choose a smaller image.`
          )
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function createThumbnailWebp(file: File): Promise<string> {
  return resizeImageUnderLimit(file, 96, 24 * 1024, true);
}

