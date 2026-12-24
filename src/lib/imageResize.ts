const DEFAULT_MAX_DIM = 240;
const DEFAULT_MAX_BYTES = 150 * 1024; // 150 KB

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((base64.length * 3) / 4);
}

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const canObjectUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

    const tryFileReader = () => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported image format. Please choose JPG, PNG, or WebP.'));
        img.onload = () => resolve({ img, cleanup: () => {} });
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    };

    if (!canObjectUrl) {
      tryFileReader();
      return;
    }

    let objectUrl = '';
    try {
      objectUrl = URL.createObjectURL(file);
    } catch {
      tryFileReader();
      return;
    }

    const img = new Image();
    img.onload = () => {
      resolve({
        img,
        cleanup: () => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // Ignore cleanup errors
          }
        },
      });
    };
    img.onerror = () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors
      }
      tryFileReader();
    };
    img.src = objectUrl;
  });
}

// [3] Low data use: prefer WebP compression and export lightweight thumbnail generator
export async function resizeImageUnderLimit(
  file: File,
  maxDim = DEFAULT_MAX_DIM,
  maxBytes = DEFAULT_MAX_BYTES,
  preferWebp = true
): Promise<string> {
  const { img, cleanup } = await loadImageFromFile(file);
  try {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('Could not read image dimensions. Choose a JPG, PNG, or WebP photo.');
    }

    const tryEncode = (dim: number, mime: string, quality?: number): string => {
      const scale = Math.min(1, dim / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas image processor is unavailable in this browser.');
      }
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
          return webpUrl;
        }
      }
    }

    const pngUrl = tryEncode(maxDim, 'image/png');
    if (pngUrl.length <= maxBytes && estimateDataUrlBytes(pngUrl) <= maxBytes) {
      return pngUrl;
    }

    const dims = Array.from(new Set([maxDim, Math.min(200, maxDim), 160, 128, 96]));
    for (const dim of dims) {
      for (const mime of ['image/webp', 'image/jpeg']) {
        for (const q of [0.9, 0.8, 0.7, 0.6, 0.5, 0.4]) {
          const candidate = tryEncode(dim, mime, q);
          if (
            candidate.length <= maxBytes &&
            estimateDataUrlBytes(candidate) <= maxBytes
          ) {
            return candidate;
          }
        }
      }
    }

    throw new Error(
      `Image could not be compressed below ${Math.round(maxBytes / 1024)} KB. Choose a smaller image.`
    );
  } finally {
    cleanup();
  }
}

export function createThumbnailWebp(file: File): Promise<string> {
  return resizeImageUnderLimit(file, 96, 24 * 1024, true);
}

