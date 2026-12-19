import { formatKesDecimal, type MonetisationInvoice } from './monetisation';
import { buildReportPdfBlob, type PdfRow } from './pdfGenerator';

export function buildInvoicePdfBlob(invoice: MonetisationInvoice): Blob {
  const issuedDate = new Date(invoice.issuedAt).toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const detailRows: PdfRow[] = [
    { cells: ['Invoice Number', { text: invoice.invoiceNumber, bold: true, tone: 'navy' }] },
    { cells: ['Transaction Reference', invoice.transactionId] },
    { cells: ['Issued Date & Time', issuedDate] },
    { cells: ['Customer / Account', `${invoice.customerName} (${invoice.accountType})`] },
    { cells: ['School / Workspace', invoice.schoolName || 'Mwalimu Hub Workspace'] },
    { cells: ['Payment Method', invoice.paymentMethod] },
    { cells: ['Status', { text: invoice.status.toUpperCase(), bold: true, tone: invoice.status === 'completed' ? 'ee' : 'ae' }] },
  ];

  const chargeRows: PdfRow[] = [
    {
      cells: [
        invoice.serviceDescription,
        String(invoice.quantity),
        formatKesDecimal(invoice.unitPriceKes),
        { text: formatKesDecimal(invoice.totalServiceChargeKes), bold: true },
      ],
    },
  ];

  if (invoice.externalProviderCostKes > 0) {
    chargeRows.push({
      cells: [
        { text: '  Included External Provider Cost', tone: 'muted' },
        '-',
        '-',
        { text: formatKesDecimal(invoice.externalProviderCostKes), tone: 'muted' },
      ],
    });
  }

  chargeRows.push({
    cells: [
      { text: '  Included PLATFORM FEES', tone: 'primary', bold: true },
      '-',
      '-',
      { text: formatKesDecimal(invoice.platformFeesKes), tone: 'primary', bold: true },
    ],
  });

  if (invoice.taxKes > 0) {
    chargeRows.push({
      cells: ['Applicable Tax', '-', '-', formatKesDecimal(invoice.taxKes)],
    });
  }

  chargeRows.push({
    highlight: 'primary',
    cells: [
      { text: 'TOTAL DEDUCTED', bold: true, tone: 'navy' },
      '',
      '',
      { text: formatKesDecimal(invoice.totalDeductedKes), bold: true, tone: 'navy' },
    ],
  });

  return buildReportPdfBlob({
    brand: {
      schoolName: 'MWALIMU HUB',
      motto: 'Official Platform Service Invoice · Hart Technologies',
      contacts: 'Support: support@mwalimuhub.co.ke · Kenya CBC School Management Platform',
    },
    reportTitle: `INVOICE ${invoice.invoiceNumber}`,
    subtitle: `${invoice.serviceDescription} · ${issuedDate}`,
    footerNote: `Ref: ${invoice.transactionId}`,
    orientation: 'portrait',
    sections: [
      {
        kind: 'stats',
        items: [
          { label: 'Account Type', value: invoice.accountType },
          { label: 'PLATFORM FEES', value: formatKesDecimal(invoice.platformFeesKes) },
          { label: 'Total Paid', value: formatKesDecimal(invoice.totalDeductedKes) },
        ],
      },
      {
        kind: 'table',
        title: 'Invoice Details',
        columns: [
          { header: 'Field', weight: 1.3 },
          { header: 'Details', weight: 2.5 },
        ],
        rows: detailRows,
      },
      {
        kind: 'table',
        title: 'Transparent Cost Breakdown',
        columns: [
          { header: 'Description', weight: 2.6 },
          { header: 'Qty', align: 'right', weight: 0.6 },
          { header: 'Unit Price', align: 'right', weight: 1.0 },
          { header: 'Amount (KES)', align: 'right', weight: 1.1 },
        ],
        rows: chargeRows,
      },
      {
        kind: 'note',
        title: 'Important Billing Note',
        lines: [
          'External service provider costs and PLATFORM FEES are itemized components inside your total charge.',
          'They are never added twice or billed as hidden deductions.',
          'Retain this invoice for school audit, PTA, or Ministry of Education financial records.',
        ],
      },
    ],
  });
}

export function downloadInvoicePdf(invoice: MonetisationInvoice): void {
  const blob = buildInvoicePdfBlob(invoice);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${invoice.invoiceNumber}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printInvoiceDocument(invoice: MonetisationInvoice): void {
  const blob = buildInvoicePdfBlob(invoice);
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = url;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      downloadInvoicePdf(invoice);
    }
    window.setTimeout(() => {
      document.body.removeChild(iframe);
      URL.revokeObjectURL(url);
    }, 3000);
  };
  document.body.appendChild(iframe);
}
