function parseArrangementCents(raw) {
  const text = String(raw ?? '').trim();
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) {
    throw new Error('Enter a positive total with no more than two decimal places.');
  }
  const [whole, fraction = ''] = text.replace(/[$,]/g, '').split('.');
  const cents = Number(whole + fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error('Enter a positive total small enough to calculate accurately.');
  }
  return cents;
}

function formatArrangementMoney(cents) {
  return `$${Math.floor(cents / 100).toLocaleString('en-US')}.${String(cents % 100).padStart(2, '0')}`;
}

function parseArrangementDate(raw) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? ''));
  if (!match) throw new Error('Choose a valid first payment date.');
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(year, month - 1, day);
  if (year < 1000 || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error('Choose a valid first payment date.');
  }
  return date;
}

function buildPaymentArrangement(total, months, firstDate) {
  const totalCents = parseArrangementCents(total);
  const monthText = String(months ?? '').trim();
  const paymentCount = Number(monthText);
  if (!/^\d+$/.test(monthText) || !Number.isInteger(paymentCount) || paymentCount < 1 || paymentCount > 120) {
    throw new Error('Enter a whole number of monthly payments from 1 to 120.');
  }
  if (totalCents < paymentCount) throw new Error('Each monthly payment must be at least $0.01.');
  const start = parseArrangementDate(firstDate);
  const regularCents = Math.floor(totalCents / paymentCount);
  const finalCents = totalCents - regularCents * (paymentCount - 1);
  const payments = Array.from({ length: paymentCount }, (_, index) => {
    const monthStart = new Date(start.getFullYear(), start.getMonth() + index, 1);
    if (monthStart.getFullYear() > 9999) throw new Error('Choose an earlier first payment date.');
    const lastDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
    const dueDate = new Date(monthStart.getFullYear(), monthStart.getMonth(), Math.min(start.getDate(), lastDay));
    return { dueDate, cents: index === paymentCount - 1 ? finalCents : regularCents };
  });
  const formatDate = date => date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const schedule = payments.map(payment => `- ${formatDate(payment.dueDate)} — ${formatArrangementMoney(payment.cents)}`).join('\n');
  const installmentDescription = finalCents === regularCents
    ? `${paymentCount} monthly payment${paymentCount === 1 ? '' : 's'} of ${formatArrangementMoney(regularCents)}`
    : `${paymentCount - 1} monthly payment${paymentCount === 2 ? '' : 's'} of ${formatArrangementMoney(regularCents)} and a final payment of ${formatArrangementMoney(finalCents)}`;
  const summary = `Total Amount: ${formatArrangementMoney(totalCents)}\nInstallments: ${installmentDescription}\nFirst Payment: ${formatDate(payments[0].dueDate)}\nFinal Payment: ${formatDate(payments[payments.length - 1].dueDate)}`;
  const statement = `To help resolve this claim, we can offer a monthly payment plan for the total balance of ${formatArrangementMoney(totalCents)}:\n\n${schedule}\n\nPlease let us know if this schedule works for you so we can confirm the arrangement.\n\nIf paying by check, please include the claim number on each check so we can apply your payment correctly.\n\nIf you expect any difficulty making a payment, please reach out before the due date so we can discuss the next steps.`;
  return { totalCents, payments, summary, statement };
}

function clearPaymentArrangement(message = '') {
  document.getElementById('arrangementSummary').textContent = 'Enter a total, number of payments, and first payment date.';
  document.getElementById('arrangementStatement').textContent = 'Complete the fields to generate a payment arrangement.';
  document.getElementById('copyArrangementBtn').disabled = true;
  const error = document.getElementById('arrangementError');
  error.textContent = message;
  error.style.display = message ? 'block' : 'none';
  const feedback = document.getElementById('arrangementCopyFeedback');
  feedback.textContent = '';
  feedback.classList.remove('show');
}

function calculatePaymentArrangement() {
  clearPaymentArrangement();
  try {
    const plan = buildPaymentArrangement(
      document.getElementById('arrangementTotal').value,
      document.getElementById('arrangementMonths').value,
      document.getElementById('arrangementFirstDate').value
    );
    document.getElementById('arrangementSummary').textContent = plan.summary;
    document.getElementById('arrangementStatement').textContent = plan.statement;
    document.getElementById('copyArrangementBtn').disabled = false;
    return true;
  } catch (error) {
    clearPaymentArrangement(error.message);
    return false;
  }
}

function resetPaymentArrangement() {
  for (const id of ['arrangementTotal', 'arrangementMonths', 'arrangementFirstDate']) {
    document.getElementById(id).value = '';
  }
  clearPaymentArrangement();
}

async function copyPaymentArrangement() {
  if (!calculatePaymentArrangement()) return;
  const feedback = document.getElementById('arrangementCopyFeedback');
  try {
    await navigator.clipboard.writeText(document.getElementById('arrangementStatement').textContent);
    feedback.textContent = 'Payment arrangement copied!';
  } catch {
    feedback.textContent = 'Copy failed. Select and copy the statement manually.';
  }
  feedback.classList.add('show');
}

document.addEventListener('DOMContentLoaded', () => {
  for (const id of ['arrangementTotal', 'arrangementMonths', 'arrangementFirstDate']) {
    const input = document.getElementById(id);
    input.addEventListener('input', calculatePaymentArrangement);
    input.addEventListener('change', calculatePaymentArrangement);
  }
  document.getElementById('resetArrangementBtn').addEventListener('click', resetPaymentArrangement);
  document.getElementById('copyArrangementBtn').addEventListener('click', copyPaymentArrangement);
});
