// Money helpers. All amounts are integer halalas (1 SAR = 100 halalas).

// Rounds half away from zero, applied to a basis-point share of an integer amount.
export function bpsOf(amount, bps) {
  const raw = (amount * bps) / 10000;
  return Math.sign(raw) * Math.round(Math.abs(raw));
}

export function priceOrder(lines, vatBps) {
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const vat = bpsOf(subtotal, vatBps);
  return { subtotal, vat, total: subtotal + vat };
}

// Splits a sale into ledger lines: FASILY commission on the subtotal, the rest to the store,
// VAT held separately. The three always add up to the order total.
export function saleSplit({ subtotal, vat }, commissionBps) {
  const commission = bpsOf(subtotal, commissionBps);
  return {
    platform_commission: commission,
    store_payable: subtotal - commission,
    vat_payable: vat,
  };
}

// Proportionally reverses a split for a refund of `refund` out of `total`.
// Returns negative amounts that sum exactly to -refund.
export function refundSplit(split, total, refund) {
  const keys = Object.keys(split);
  const out = {};
  let allocated = 0;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) {
      out[k] = -(refund - allocated);
    } else {
      const part = Math.round((split[k] * refund) / total);
      out[k] = -part;
      allocated += part;
    }
  });
  return out;
}

export const formatSar = (halalas) => `${(halalas / 100).toFixed(2)} SAR`;
