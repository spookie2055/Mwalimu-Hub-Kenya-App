import { emitErrorToast, emitToast } from '../context/ToastContext';
import { buildReportPdfBlob, type PdfReportSpec } from './pdfGenerator';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Triggers a synchronous browser Blob download without revoking the Object URL prematurely
 * (revoking immediately breaks downloads on Android Chrome / WebViews).
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = filename.replace(/[/\\?%*:|"<>]/g, '-');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
  }, 1500);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/**
 * Generates and downloads a real `.pdf` binary file synchronously inside the click gesture.
 */
export function downloadReportPdf(filename: string, spec: PdfReportSpec): void {
  emitToast('Preparing PDF...', { type: 'info', durationMs: 1800 });
  try {
    const blob = buildReportPdfBlob(spec);
    const finalName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
    triggerBlobDownload(blob, finalName);
    emitToast('PDF downloaded', { type: 'success', durationMs: 3000 });
  } catch (err) {
    emitErrorToast(err);
  }
}

/**
 * Generates and downloads a UTF-8 BOM CSV spreadsheet file synchronously inside the click gesture.
 */
export function downloadCsvFile(
  filename: string,
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): void {
  emitToast('Preparing CSV...', { type: 'info', durationMs: 1800 });
  try {
    const csvContent = rows
      .map((line) => line.map(escapeCsvCell).join(','))
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csvContent}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const finalName = filename.toLowerCase().endsWith('.csv') ? filename : `${filename}.csv`;
    triggerBlobDownload(blob, finalName);
    emitToast('CSV downloaded', { type: 'success', durationMs: 3000 });
  } catch (err) {
    emitErrorToast(err);
  }
}

/**
 * Executes a PDF/print action synchronously inside the user click gesture
 * (never deferred behind setTimeout, which breaks Chrome/Android/iframe activation).
 */
export function triggerPdfDownload(action: () => void | Promise<void> = () => window.print()): void {
  emitToast('Preparing PDF...', { type: 'info', durationMs: 1800 });
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>)
        .then(() => {
          emitToast('Downloaded', { type: 'success', durationMs: 3000 });
        })
        .catch((err) => {
          emitErrorToast(err);
        });
    } else {
      emitToast('Downloaded', { type: 'success', durationMs: 3000 });
    }
  } catch (err) {
    emitErrorToast(err);
  }
}

/**
 * Executes a CSV download action synchronously inside the user click gesture.
 */
export function triggerCsvDownload(action: () => void | Promise<void>): void {
  emitToast('Preparing CSV...', { type: 'info', durationMs: 1800 });
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>)
        .then(() => {
          emitToast('Downloaded', { type: 'success', durationMs: 3000 });
        })
        .catch((err) => {
          emitErrorToast(err);
        });
    } else {
      emitToast('Downloaded', { type: 'success', durationMs: 3000 });
    }
  } catch (err) {
    emitErrorToast(err);
  }
}

/**
 * Triggers a generic file download synchronously inside the user click gesture.
 */
export function triggerFileDownload(label: string, action: () => void | Promise<void>): void {
  emitToast(`Preparing ${label}...`, { type: 'info', durationMs: 1800 });
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>)
        .then(() => {
          emitToast('Downloaded', { type: 'success', durationMs: 3000 });
        })
        .catch((err) => {
          emitErrorToast(err);
        });
    } else {
      emitToast('Downloaded', { type: 'success', durationMs: 3000 });
    }
  } catch (err) {
    emitErrorToast(err);
  }
}
