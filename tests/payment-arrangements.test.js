const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/payment-arrangements.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function createElement() {
  const classes = new Set();
  return {
    value: '', textContent: '', disabled: true, style: {}, dataset: {}, listeners: {}, attributes: {},
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); }
    },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name]; },
    removeAttribute(name) { delete this.attributes[name]; },
    replaceChildren(...children) { this.children = children; },
    scrollIntoView() { this.scrolled = true; }
  };
}

function createCalculator(clipboardFailure = false) {
  const ids = ['arrangementTotal', 'arrangementMonths', 'arrangementFirstDate', 'arrangementSummary',
    'arrangementStatement', 'arrangementError', 'copyArrangementBtn', 'resetArrangementBtn', 'arrangementCopyFeedback'];
  const elements = Object.fromEntries(ids.map(id => [id, createElement()]));
  const copied = [];
  const ready = [];
  const context = vm.createContext({
    console,
    document: {
      getElementById: id => elements[id] || null,
      addEventListener(name, callback) { if (name === 'DOMContentLoaded') ready.push(callback); }
    },
    navigator: { clipboard: { async writeText(value) {
      if (clipboardFailure) throw new Error('Clipboard denied');
      copied.push(value);
    } } }
  });
  vm.runInContext(source, context);
  ready.forEach(callback => callback());
  function calculate(total = '1000', months = '3', firstDate = '2027-01-31') {
    elements.arrangementTotal.value = total;
    elements.arrangementMonths.value = months;
    elements.arrangementFirstDate.value = firstDate;
    return context.calculatePaymentArrangement();
  }
  return { context, elements, copied, calculate };
}

test('Equal monthly installments and copyable proposed wording', () => {
  const { context } = createCalculator();
  const plan = context.buildPaymentArrangement('$1,500.00', '6', '2027-01-15');
  assert.equal(plan.totalCents, 150000);
  assert.deepEqual(Array.from(plan.payments, payment => payment.cents), Array(6).fill(25000));
  assert.match(plan.summary, /6 monthly payments of \$250.00/);
  assert.match(plan.statement, /- January 15, 2027 — \$250.00/);
  assert.match(plan.statement, /- June 15, 2027 — \$250.00/);
  assert.match(plan.statement, /Please let us know if this schedule works for you so we can confirm the arrangement\./);
  assert.match(plan.statement, /If paying by check, please include the claim number on each check so we can apply your payment correctly\./);
  assert.doesNotMatch(plan.statement, /Include the claim number with each payment/);
  assert.doesNotMatch(plan.statement, /remaining cents|fully resolved|late fee|penalty|interest/i);
});

test('Arrangement uses the approved conversational wording without repeating installments', () => {
  const { context } = createCalculator();
  const plan = context.buildPaymentArrangement('1000', '3', '2026-12-09');
  assert.equal(plan.statement, 'To help resolve this claim, we can offer a monthly payment plan for the total balance of $1,000.00:\n\n- December 9, 2026 — $333.33\n- January 9, 2027 — $333.33\n- February 9, 2027 — $333.34\n\nPlease let us know if this schedule works for you so we can confirm the arrangement.\n\nIf paying by check, please include the claim number on each check so we can apply your payment correctly.\n\nIf you expect any difficulty making a payment, please reach out before the due date so we can discuss the next steps.');
});

test('Rounding remainder goes into the final payment and all cents are retained', () => {
  const { context } = createCalculator();
  const plan = context.buildPaymentArrangement('1000', '3', '2027-01-31');
  assert.deepEqual(Array.from(plan.payments, payment => payment.cents), [33333, 33333, 33334]);
  assert.match(plan.summary, /2 monthly payments of \$333.33 and a final payment of \$333.34/);
  assert.doesNotMatch(plan.statement, /remaining cents/);
  assert.match(plan.statement, /If paying by check, please include the claim number on each check/);
  for (const total of ['0.01', '1.00', '10.01', '1000.00', '1000.01', '1554.91']) {
    for (const count of [1, 2, 3, 6, 12, 24, 120]) {
      if (context.parseArrangementCents(total) < count) continue;
      const result = context.buildPaymentArrangement(total, String(count), '2027-01-15');
      assert.equal(result.payments.length, count);
      assert.equal(result.payments.reduce((sum, payment) => sum + payment.cents, 0), result.totalCents);
      assert.ok(result.payments.every(payment => Number.isSafeInteger(payment.cents) && payment.cents > 0));
      assert.ok(result.payments.slice(0, -1).every(payment => payment.cents === result.payments[0].cents));
    }
  }
});

test('Calendar dates handle short months, leap years and year rollover without drift', () => {
  const { context } = createCalculator();
  const dates = (start, count) => Array.from(context.buildPaymentArrangement('100', String(count), start).payments,
    ({ dueDate }) => [dueDate.getFullYear(), dueDate.getMonth() + 1, dueDate.getDate()]);
  assert.deepEqual(dates('2027-01-31', 3), [[2027, 1, 31], [2027, 2, 28], [2027, 3, 31]]);
  assert.deepEqual(dates('2028-01-31', 3), [[2028, 1, 31], [2028, 2, 29], [2028, 3, 31]]);
  assert.deepEqual(dates('2027-12-30', 4), [[2027, 12, 30], [2028, 1, 30], [2028, 2, 29], [2028, 3, 30]]);
});

test('One payment uses singular wording and the chosen first date', () => {
  const { context } = createCalculator();
  const plan = context.buildPaymentArrangement('0.01', '1', '2026-12-02');
  assert.match(plan.summary, /1 monthly payment of \$0.01/);
  assert.equal(plan.payments.length, 1);
  assert.match(plan.summary, /Final Payment: December 2, 2026/);
  assert.doesNotMatch(plan.statement, /remaining cents/);
});

test('Currency parsing is exact at the safe-integer boundary', () => {
  const { context } = createCalculator();
  assert.equal(context.parseArrangementCents('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  assert.equal(context.formatArrangementMoney(Number.MAX_SAFE_INTEGER), '$90,071,992,547,409.91');
  assert.throws(() => context.parseArrangementCents('90071992547409.92'));
});

for (const [total, months, date] of [
  ['', '3', '2027-01-01'], ['0', '3', '2027-01-01'], ['-100', '3', '2027-01-01'],
  ['abc', '3', '2027-01-01'], ['1,00', '3', '2027-01-01'], ['1.234', '3', '2027-01-01'],
  ['1e3', '3', '2027-01-01'], ['Infinity', '3', '2027-01-01'], ['90071992547409.92', '3', '2027-01-01'],
  ['100', '', '2027-01-01'], ['100', '0', '2027-01-01'], ['100', '-1', '2027-01-01'],
  ['100', '1.5', '2027-01-01'], ['100', '121', '2027-01-01'], ['100', '1e2', '2027-01-01'],
  ['0.02', '3', '2027-01-01'], ['100', '3', ''], ['100', '3', '2027-02-29'],
  ['100', '3', '2027-04-31'], ['100', '3', '2027-00-01'], ['100', '3', '2027-01-00'],
  ['100', '3', '2027-13-01'], ['100', '3', '0099-01-01'], ['100', '3', '9999-12-01']
]) {
  test(`Invalid plan ${total}/${months}/${date} clears stale output and blocks copying`, async () => {
    const { context, elements, copied, calculate } = createCalculator();
    assert.equal(calculate(), true);
    assert.equal(calculate(total, months, date), false);
    assert.equal(elements.copyArrangementBtn.disabled, true);
    assert.equal(elements.arrangementError.style.display, 'block');
    assert.doesNotMatch(elements.arrangementStatement.textContent, /\$333|Payment Schedule/);
    assert.doesNotMatch(elements.arrangementSummary.textContent, /\$1,000/);
    await context.copyPaymentArrangement();
    assert.deepEqual(copied, []);
    assert.equal(calculate('1500', '6', '2027-02-01'), true);
    assert.equal(elements.copyArrangementBtn.disabled, false);
    assert.equal(elements.arrangementError.style.display, 'none');
  });
}

test('Input/change events update previews, copy revalidates, and reset clears the plan', async () => {
  const { elements, calculate, copied } = createCalculator();
  calculate();
  elements.arrangementTotal.value = '1200';
  elements.arrangementTotal.listeners.input();
  assert.match(elements.arrangementSummary.textContent, /3 monthly payments of \$400.00/);
  elements.arrangementMonths.value = '6';
  elements.arrangementMonths.listeners.change();
  assert.match(elements.arrangementSummary.textContent, /6 monthly payments of \$200.00/);
  elements.arrangementTotal.value = '600';
  await elements.copyArrangementBtn.listeners.click();
  assert.equal(copied.length, 1);
  assert.equal(copied[0].split('— $100.00').length - 1, 6);
  assert.match(copied[0], /total balance of \$600.00/);
  assert.equal(elements.arrangementCopyFeedback.textContent, 'Payment arrangement copied!');
  elements.resetArrangementBtn.listeners.click();
  for (const id of ['arrangementTotal', 'arrangementMonths', 'arrangementFirstDate']) assert.equal(elements[id].value, '');
  assert.equal(elements.copyArrangementBtn.disabled, true);
  assert.equal(elements.arrangementError.style.display, 'none');
  assert.equal(elements.arrangementCopyFeedback.textContent, '');
  assert.doesNotMatch(elements.arrangementStatement.textContent, /Payment Schedule/);
  await elements.copyArrangementBtn.listeners.click();
  assert.equal(copied.length, 1);
});

test('Clipboard failures and unavailable clipboard display feedback', async () => {
  for (const missing of [false, true]) {
    const { context, calculate, elements } = createCalculator(true);
    if (missing) delete context.navigator.clipboard;
    calculate();
    await context.copyPaymentArrangement();
    assert.match(elements.arrangementCopyFeedback.textContent, /Copy failed/);
  }
});

test('Navigation switches among arrangements, settlement and emails without losing the plan', async () => {
  const { context, elements, calculate } = createCalculator();
  const navigation = html.match(/<nav class="topbar-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const buttons = Array.from(navigation.matchAll(/onclick="(setClaimTypeFromShortcut\('[^']+'\))"/g), match => {
    const button = createElement();
    button.attributes.onclick = match[1];
    return button;
  });
  for (const id of ['claimType', 'claimTemplateSelect', 'claimWorkspace', 'settlementCalculatorPanel', 'paymentArrangementsPanel', 'selectedTemplateIndicator']) {
    elements[id] = createElement();
  }
  elements.claimType.querySelector = () => ({ textContent: elements.claimType.value });
  context.document.querySelectorAll = () => buttons;
  context.document.createElement = createElement;
  context.window = context;
  context.requestAnimationFrame = callback => callback();
  let rendered = 0;
  context.renderForm = () => { rendered++; };
  context.calculateSettlement = () => {};
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/navigation.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/ui.js'), 'utf8'), context);
  calculate();
  const statement = elements.arrangementStatement.textContent;
  context.setClaimTypeFromShortcut('arrangements');
  assert.equal(elements.paymentArrangementsPanel.style.display, 'grid');
  assert.equal(elements.claimWorkspace.style.display, 'none');
  assert.equal(elements.settlementCalculatorPanel.style.display, 'none');
  assert.equal(elements.paymentArrangementsPanel.scrolled, true);
  assert.equal(elements.claimTemplateSelect.value, '');
  assert.equal(elements.claimTemplateSelect.attributes['aria-current'], undefined);
  assert.equal(buttons.find(button => button.attributes.onclick.includes("'arrangements'")).attributes['aria-current'], 'page');
  context.setClaimTypeFromShortcut('settlement');
  await Promise.resolve();
  assert.equal(elements.paymentArrangementsPanel.style.display, 'none');
  assert.equal(elements.settlementCalculatorPanel.style.display, 'grid');
  context.setClaimTypeFromShortcut('gas');
  assert.equal(elements.claimWorkspace.style.display, 'grid');
  assert.equal(elements.settlementCalculatorPanel.style.display, 'none');
  assert.equal(rendered, 1);
  for (const type of ['gas', 'streetlight', 'fiber']) {
    elements.claimTemplateSelect.value = type;
    context.setClaimTypeFromShortcut(elements.claimTemplateSelect.value);
    assert.equal(elements.claimType.value, type);
    assert.equal(elements.claimTemplateSelect.value, type);
    assert.equal(elements.claimTemplateSelect.attributes['aria-current'], 'page');
    assert.equal(elements.claimWorkspace.style.display, 'grid');
    assert.equal(elements.paymentArrangementsPanel.style.display, 'none');
    assert.equal(elements.selectedTemplateIndicator.children[1].textContent, type);
    assert.ok(buttons.every(button => button.attributes['aria-current'] === undefined));
  }
  context.setClaimTypeFromShortcut('payment');
  assert.equal(elements.claimTemplateSelect.value, '');
  assert.equal(elements.claimTemplateSelect.attributes['aria-current'], undefined);
  context.setClaimTypeFromShortcut('arrangements');
  assert.equal(elements.arrangementStatement.textContent, statement);
  assert.equal(elements.arrangementTotal.value, '1000');
});

test('Arrangement changes do not schedule email previews or overwrite saved defaults', () => {
  const listeners = {};
  let stored = 0;
  let frames = 0;
  const context = vm.createContext({
    document: {
      addEventListener(name, callback) { listeners[name] = callback; },
      getElementById(id) { return id === 'claimType' ? { value: 'arrangements' } : null; }
    },
    window: {},
    requestAnimationFrame() { frames++; },
    localStorage: { setItem() { stored++; } }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/app.js'), 'utf8'), context);
  listeners.input();
  listeners.change();
  assert.equal(stored, 0);
  assert.equal(frames, 0);
});

test('Markup wires all calculator elements and script and starts hidden with copy disabled', () => {
  const ids = Array.from(source.matchAll(/getElementById\('([^']+)'\)/g), match => match[1]);
  for (const id of [...ids, 'arrangementTotal', 'arrangementMonths', 'arrangementFirstDate']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /id="paymentArrangementsPanel" style="display:none;"/);
  assert.match(html, /id="copyArrangementBtn" disabled/);
  assert.match(html, /src="assets\/js\/payment-arrangements.js" defer/);
});
