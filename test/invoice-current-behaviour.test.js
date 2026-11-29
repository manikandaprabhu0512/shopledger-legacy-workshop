const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

function riceItem(overrides) {
  return Object.assign({
    id: 1,
    sku: 'RICE-5KG',
    name: 'Indrayani Basmati Rice 5kg',
    hsn: '1006',
    price: 100,
    qty: 2
  }, overrides || {});
}

function orderFromCheckout(items, coupon) {
  const totals = pricing.computeTotals(items, coupon || '');
  return {
    id: 9001,
    customer: 'Walk-in',
    status: 'completed',
    items,
    coupon: coupon || '',
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  };
}

test('CORRECT BEHAVIOUR: invoice uses the same HSN slab as checkout when gstRate is absent', () => {
  const items = [riceItem()];
  const checkout = pricing.computeTotals(items, '');
  const printedInvoice = invoice.computeInvoiceFigures({ items, coupon: '' });

  assert.equal(checkout.subtotal, 200);
  assert.equal(checkout.lines[0].gstPercent, 5);
  assert.equal(checkout.lines[0].tax, 10);
  assert.equal(checkout.cgst, 5);
  assert.equal(checkout.sgst, 5);
  assert.equal(checkout.total, 210);

  assert.equal(printedInvoice.rows[0].gstPercent, 5);
  assert.equal(printedInvoice.rows[0].lineTax, 10);
  assert.equal(printedInvoice.cgst, 5);
  assert.equal(printedInvoice.sgst, 5);
  assert.equal(printedInvoice.total, 210);
});

test('CORRECT BEHAVIOUR: invoice uses the same coupon discount and taxable value as checkout', () => {
  const items = [riceItem({ price: 600, qty: 1 })];
  const order = orderFromCheckout(items, 'SAVE10');
  const printedInvoice = invoice.computeInvoiceFigures(order);

  assert.deepEqual({
    subtotal: order.subtotal,
    discount: order.discount,
    tax: order.tax,
    total: order.total
  }, {
    subtotal: 600,
    discount: 60,
    tax: 27,
    total: 567
  });

  assert.deepEqual({
    subtotal: printedInvoice.subtotal,
    discount: printedInvoice.discount,
    tax: printedInvoice.tax,
    total: printedInvoice.total
  }, {
    subtotal: 600,
    discount: 60,
    tax: 27,
    total: 567
  });
});

test('CORRECT BEHAVIOUR: rendered invoice has no reconciliation notice when it matches the stored billed total', () => {
  const order = orderFromCheckout([riceItem()], '');
  const html = invoice.render(order);

  assert.doesNotMatch(html, /Accountant Reconciliation Notice:/);
  assert.match(html, /Invoice Total<\/td><td class="r">[^0-9]*210\.00/);
});

test('CORRECT BEHAVIOUR: GST reconciliation reports a match and skips cancelled orders using in-memory data', () => {
  const activeOrder = orderFromCheckout([riceItem()], '');
  const cancelledOrder = Object.assign({}, activeOrder, { id: 9002, status: 'cancelled' });
  const db = { orders: [activeOrder, cancelledOrder] };

  const reconciliation = reports.getGstReconciliation(db);

  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.totalDelta, 0);
  assert.deepEqual(reconciliation.rows[0], {
    orderId: 9001,
    date: undefined,
    customer: 'Walk-in',
    coupon: '',
    ledgerSubtotal: 200,
    ledgerDiscount: 0,
    ledgerTax: 10,
    ledgerTotal: 210,
    invoiceDiscount: 0,
    invoiceTax: 10,
    invoiceTotal: 210,
    delta: 0,
    matched: true
  });
});

test('CORRECT BEHAVIOUR: invoice figures match the checkout totals and GST breakdown', () => {
  const items = [riceItem({ price: 640, qty: 1 })];
  const order = orderFromCheckout(items, '');
  const printedInvoice = invoice.computeInvoiceFigures(order);

  assert.equal(printedInvoice.subtotal, order.subtotal);
  assert.equal(printedInvoice.discount, order.discount);
  assert.equal(printedInvoice.tax, order.tax);
  assert.equal(printedInvoice.cgst, 16);
  assert.equal(printedInvoice.sgst, 16);
  assert.equal(printedInvoice.total, order.total);
  assert.equal(printedInvoice.rows[0].gstPercent, 5);
  assert.equal(printedInvoice.rows[0].lineTax, 32);
});
