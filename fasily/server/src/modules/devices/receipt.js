// Print layouts for the SUNMI V2 built-in 58 mm printer (32 characters per line at the
// default font). The device app prints `lines` in order and renders `qr` as a QR code.

// ZATCA (Fatoora) phase 1 simplified invoice QR: TLV of seller name, VAT number, time,
// total with VAT and VAT amount, base64-encoded.
export function zatcaQr({ sellerName, vatNumber, timestamp, total, vat }) {
  const parts = [sellerName, vatNumber, timestamp, total, vat].map((v, i) => {
    const value = Buffer.from(String(v), 'utf8');
    return Buffer.concat([Buffer.from([i + 1, value.length]), value]);
  });
  return Buffer.concat(parts).toString('base64');
}

const sar = (h) => (h / 100).toFixed(2);
const WIDTH = 32;
const row = (left, right) => {
  const l = String(left), r = String(right);
  const space = Math.max(1, WIDTH - l.length - r.length);
  return l + ' '.repeat(space) + r;
};
const LABEL = {
  collar: 'الياقة', cuff: 'الأساور', fabric: 'القماش', color: 'اللون',
  neck: 'الرقبة', chest: 'الصدر', shoulderWidth: 'الكتف', sleeveLength: 'طول الكم', thobeLength: 'طول الثوب',
  waist: 'الخصر', hip: 'الورك', wrist: 'المعصم', upperArm: 'العضد', collarSize: 'مقاس الياقة',
};

export function buildReceipt(type, { order, store, items, measurements, customerName }) {
  const lines = [];
  const add = (text, opts = {}) => lines.push({ text, align: opts.align ?? 'right', bold: Boolean(opts.bold), size: opts.size ?? 'normal' });
  const hr = () => add('-'.repeat(WIDTH), { align: 'center' });
  const isTaxInvoice = type === 'customer' && Boolean(store.vat_number);
  const createdAt = new Date(order.paid_at ?? order.created_at);

  add('FASILY | فَصْلِي', { align: 'center', bold: true, size: 'large' });
  add(store.name, { align: 'center', bold: true });
  if (type === 'customer') {
    add(isTaxInvoice ? 'فاتورة ضريبية مبسطة' : 'إيصال', { align: 'center' });
    if (store.vat_number) add(`الرقم الضريبي: ${store.vat_number}`, { align: 'center' });
  } else {
    add('أمر تفصيل — نسخة المتجر', { align: 'center' });
  }
  hr();
  add(row(`#${order.number}`, 'رقم الطلب'));
  add(row(createdAt.toISOString().slice(0, 16).replace('T', ' '), 'التاريخ'));
  if (customerName) add(row(customerName, 'العميل'));
  hr();
  for (const i of items) {
    add(`${i.name} × ${i.quantity}`, { bold: true });
    if (type === 'store') {
      for (const [k, v] of [['fabric', i.fabric_type], ['color', i.color], ['collar', i.collar_type], ['cuff', i.cuff_type]]) if (v) add(row(v, LABEL[k]));
    }
    add(row(sar(i.unit_price_halalas * i.quantity), 'ر.س'));
  }
  if (type === 'store' && measurements?.thobe) {
    hr();
    add('المقاسات (سم)', { bold: true });
    for (const [k, v] of Object.entries(measurements.thobe)) if (typeof v === 'number') add(row(v, LABEL[k] ?? k));
  }
  hr();
  add(row(sar(order.subtotal_halalas), 'المجموع قبل الضريبة'));
  add(row(sar(order.vat_halalas), 'ضريبة القيمة المضافة'));
  add(row(sar(order.total_halalas), 'الإجمالي'), { bold: true });
  add(row(order.paid_at ? 'مدفوع' : 'غير مدفوع', 'حالة الدفع'));
  hr();
  add('شكراً لاختيارك فصلي', { align: 'center' });

  const qr = isTaxInvoice
    ? zatcaQr({ sellerName: store.trade_name || store.name, vatNumber: store.vat_number, timestamp: createdAt.toISOString(), total: sar(order.total_halalas), vat: sar(order.vat_halalas) })
    : null;
  return { type, width_chars: WIDTH, tax_invoice: isTaxInvoice, lines, qr, plain_text: lines.map((l) => l.text).join('\n') };
}
