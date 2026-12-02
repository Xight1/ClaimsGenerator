const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const projectRoot = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(path.join(projectRoot, 'assets/js/app.js'), 'utf8');

function createApp(initialValues, savedDefaults = null) {
  const elements = Object.fromEntries(
    Object.entries(initialValues).map(([id, properties]) => [
      id,
      {
        id,
        checked: false,
        value: '',
        style: {},
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {} },
        dispatchEvent() {},
        ...properties
      }
    ])
  );

  const context = vm.createContext({
    console,
    Event,
    document: {
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll(selector) {
        return selector === '[data-required="true"]'
          ? Object.values(elements).filter(element => element.dataset.required === 'true')
          : [];
      },
      getElementById(id) {
        return elements[id] || null;
      }
    },
    localStorage: {
      getItem() {
        return JSON.stringify(savedDefaults);
      },
      setItem() {}
    },
    requestAnimationFrame(callback) {
      callback();
      return 1;
    },
    window: {}
  });

  vm.runInContext(
    `${appSource}\nglobalThis.__app = { composeEmail, ensureSentenceEnding, fields, validate, updateProgressBar, savePreserved, restorePreserved, applySavedDefaultsToCurrentForm };`,
    context
  );

  return { app: context.__app, elements };
}

function commonValues(type) {
  return {
    claimType: { value: type },
    senderName: { value: 'Kevin' },
    recipient: { value: 'Kimberly' },
    client: { value: 'CenterPoint Energy' },
    customClient: { value: '' },
    clientClaim: { value: 'SR2026275140-RR' },
    tccClaim: { value: '2MN380316' },
    insuranceClaim: { value: '' },
    cost: { value: '1554.91' },
    deadlineDate: { value: '2026-11-30' },
    damageStreet: { value: '24500 Cinco Terrace Dr' },
    damageCity: { value: 'Katy, TX' },
    hasLetter: { checked: true },
    hasPhotos: { checked: false },
    hasReport: { checked: false },
    hasTicket: { checked: true }
  };
}

function collectFieldIds(definitions) {
  return definitions.flatMap((field) => {
    if (field.type === 'row') return collectFieldIds(field.fields);
    if (field.type === 'checkbox-group') return field.options.map((option) => option.id);
    if (!field.id) return [];
    return field.customInput ? [field.id, field.customInput.id] : [field.id];
  });
}

test('Gas and Streetlight retain their editable fields', () => {
  const { app } = createApp(commonValues('gas'));

  assert.deepEqual(Array.from(collectFieldIds(app.fields.gas)), [
    'recipient',
    'client',
    'customClient',
    'clientClaim',
    'tccClaim',
    'cost',
    'damageStreet',
    'damageCity',
    'incidentDetails',
    'hasLetter',
    'hasPhotos',
    'hasReport',
    'hasTicket'
  ]);
  assert.deepEqual(Array.from(collectFieldIds(app.fields.streetlight)), [
    'recipient',
    'client',
    'customClient',
    'clientClaim',
    'tccClaim',
    'cost',
    'damageStreet',
    'damageCity',
    'locateTicket',
    'incidentDescription',
    'hasLetter',
    'hasPhotos',
    'hasReport',
    'hasTicket'
  ]);
});

test('Gas email uses editable values and includes the dispute path', () => {
  const initialValues = {
    ...commonValues('gas'),
    incidentDetails: {
      value: 'the contractor struck the gas main while performing excavation at the listed address'
    }
  };
  const { app, elements } = createApp(initialValues);
  const valuesBeforeCompose = JSON.stringify(elements);
  const { body } = app.composeEmail();

  assert.match(body, /^Good (morning|afternoon|evening), Kimberly,/);
  assert.match(body, /open claim involving damage to a gas facility/);
  assert.match(body, /damage appears to have occurred when the contractor struck the gas main/);
  assert.match(body, /I have attached the locate ticket for your review\./);
  assert.match(body, /If you dispute responsibility for the damage or any portion of the amount claimed/);
  assert.match(body, /We will review the information provided with our client/);
  assert.equal(JSON.stringify(elements), valuesBeforeCompose);
});

test('Streetlight email preserves punctuation and uses editable values', () => {
  const initialValues = {
    ...commonValues('streetlight'),
    locateTicket: { value: '2573761754' },
    incidentDescription: { value: 'directional boring efforts.' }
  };
  const { app, elements } = createApp(initialValues);
  const valuesBeforeCompose = JSON.stringify(elements);
  const { body } = app.composeEmail();

  assert.match(body, /^Good (morning|afternoon|evening), Kimberly,/);
  assert.match(body, /open claim involving damage to a streetlight/);
  assert.match(body, /associated with directional boring efforts\. Locate Ticket #2573761754/);
  assert.doesNotMatch(body, /efforts\.\./);
  assert.match(body, /most recent ticket filed for the area before our client discovered the damage/);
  assert.match(body, /If you dispute responsibility for the damage or any portion of the amount claimed/);
  assert.equal(JSON.stringify(elements), valuesBeforeCompose);
});

test('Insurance pending checkbox is optional and specific to Insurance Adjuster', () => {
  const { app } = createApp(commonValues('insurance'));
  const field = app.fields.insurance.find(field => field.id === 'insuranceDemandPending');
  assert.equal(field.type, 'checkbox');
  assert.equal(field.label, 'Demand letter pending');
  assert.equal(Boolean(field.required), false);
  for (const [type, definitions] of Object.entries(app.fields)) {
    if (type !== 'insurance') assert.equal(collectFieldIds(definitions).includes(field.id), false);
  }
});

test('Insurance pending text toggles without changing subject or other body text', () => {
  const { app, elements } = createApp({
    ...commonValues('insurance'),
    insuranceClaim: { value: 'ins-123' },
    insuranceDemandPending: { checked: false }
  });
  const original = app.composeEmail();
  const pendingText = '\n\nI am currently pending the demand letter, but can provide it once it becomes available.';
  assert.doesNotMatch(original.body, /pending the demand letter/);
  assert.match(original.body, /claim in the amount of \$1,554\.91\./);
  assert.match(original.subject, /Your Claim # INS-123/);
  elements.insuranceDemandPending.checked = true;
  const valuesBeforeCompose = JSON.stringify(elements);
  const pending = app.composeEmail();
  assert.equal(pending.subject, original.subject);
  assert.equal(pending.body.split(pendingText).length, 2);
  assert.equal(pending.body.replace(pendingText, ''), original.body);
  assert.equal(JSON.stringify(elements), valuesBeforeCompose);
  elements.insuranceDemandPending.checked = false;
  assert.deepEqual(app.composeEmail(), original);
  delete elements.insuranceDemandPending;
  assert.deepEqual(app.composeEmail(), original);
});

for (const type of ['gas', 'streetlight', 'escalation', 'payment', 'insurance']) {
  test(`${type} offers Northwestern Energy and uses it in generated output`, () => {
    const { app } = createApp({
      ...commonValues(type),
      client: { value: 'Northwestern Energy' }
    });
    const client = app.fields[type].find(field => field.id === 'client');
    const expectedClients = ['CenterPoint Energy', 'Delta Utilities', 'One Gas', 'Northwestern Energy'];
    if (!['gas', 'streetlight'].includes(type)) expectedClients.push('Brightspeed', 'Verizon', 'CenturyLink', 'Lumen Technologies');
    assert.deepEqual(Array.from(client.options, option => option.value), [...expectedClients, 'custom']);
    assert.equal(client.options.find(option => option.value === 'Northwestern Energy').text, 'Northwestern Energy');
    const { subject, body } = app.composeEmail();
    assert.match(subject, /Northwestern Energy # SR2026275140-RR/);
    assert.doesNotMatch(subject + body, /CenterPoint Energy/);
    if (type !== 'escalation') {
      assert.match(body, /Payee: Northwestern Energy/);
      assert.match(body, /Mail To:\nNorthwestern Energy\nc\/o The Claims Center LLC/);
    }
  });
}

test('Claims are grouped in a dropdown and other workflow buttons retain their order', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const navigation = html.match(/<nav class="topbar-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const selector = html.match(/<select id="claimType"[^>]*>([\s\S]*?)<\/select>/)[1];
  const expectedButtons = ['followup', 'escalation', 'settlement', 'arrangements', 'payment', 'insurance', 'demand'];
  const claimDropdown = navigation.match(/<select id="claimTemplateSelect"[^>]*>([\s\S]*?)<\/select>/)[1];
  assert.deepEqual(Array.from(claimDropdown.matchAll(/<option value="([^"]+)"/g), match => match[1]), ['gas', 'streetlight', 'fiber']);
  assert.match(navigation, /for="claimTemplateSelect"/);
  assert.match(navigation, /id="claimTemplateSelect"[^>]*aria-label="Claims"/);
  assert.match(navigation, /<span class="claims-caption" aria-hidden="true">Claims <span class="claims-chevron">▾<\/span><\/span>/);
  assert.match(navigation, /onchange="setClaimTypeFromShortcut\(this.value\)"/);
  assert.match(claimDropdown, /value="" disabled/);
  assert.match(claimDropdown, /value="gas" selected/);
  assert.deepEqual(Array.from(navigation.matchAll(/setClaimTypeFromShortcut\('([^']+)'\)/g), match => match[1]), expectedButtons);
  assert.deepEqual(Array.from(selector.matchAll(/<option value="([^"]+)"/g), match => match[1]), ['gas', 'streetlight', 'fiber', ...expectedButtons]);
});

test('Shortened tab labels match their selected-template labels', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const navigation = html.match(/<nav class="topbar-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const tabs = Object.fromEntries(Array.from(navigation.matchAll(/setClaimTypeFromShortcut\('([^']+)'\)"[^>]*>([^<]+)<\/button>/g), match => [match[1], match[2]]));
  const options = Object.fromEntries(Array.from(html.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g), match => [match[1], match[2]]));
  assert.match(navigation, /<option value="fiber">Fiber Optic<\/option>/);
  assert.match(navigation, /<option value="gas" selected>Gas<\/option>/);
  assert.equal(options.fiber, 'Fiber Optic Communications');
  assert.equal(tabs.arrangements, 'Payment Plans');
  assert.equal(options.arrangements, 'Payment Arrangements');
  for (const [type, label] of Object.entries({ payment: 'Payment Info.', insurance: 'Insurance Adj.', demand: 'Demand Req.' })) {
    assert.equal(tabs[type], label);
    assert.equal(options[type], label);
  }
  assert.match(html, /<strong>Gas<\/strong>/);
  const { app } = createApp(commonValues('payment'));
  assert.match(app.composeEmail().subject, /^Payment Information \|/);
});

test('Fiber has Gas fields with fiber-specific guidance and required incident details', () => {
  const { app } = createApp(commonValues('fiber'));
  assert.deepEqual(collectFieldIds(app.fields.fiber), collectFieldIds(app.fields.gas));
  const incident = app.fields.fiber.find(field => field.id === 'incidentDetails');
  assert.equal(incident.required, true);
  assert.match(incident.placeholder, /fiber optic communications cable/);
  assert.match(app.fields.gas.find(field => field.id === 'incidentDetails').placeholder, /gas main/);
});

test('Fiber wording, punctuation, attachments and dispute path follow Gas without gas references', () => {
  const { app, elements } = createApp({
    ...commonValues('fiber'),
    client: { value: 'Brightspeed' },
    incidentDetails: { value: 'the contractor damaged a fiber optic cable.' },
    hasPhotos: { checked: true },
    hasReport: { checked: true }
  });
  const before = JSON.stringify(elements);
  const fiber = app.composeEmail();
  assert.equal(JSON.stringify(elements), before);
  assert.match(fiber.body, /damage to fiber optic communications\./);
  assert.doesNotMatch(fiber.body, /infrastructure/i);
  assert.match(fiber.body, /when the contractor damaged a fiber optic cable\.\n/);
  assert.match(fiber.body, /I have attached the damage photos, the damage report, and the locate ticket/);
  assert.match(fiber.body, /Please see the attached demand letter/);
  assert.match(fiber.body, /If you dispute responsibility/);
  assert.doesNotMatch(fiber.body, /gas facility|gas main|streetlight|Locate Ticket #|\[fill in\]/);
  elements.claimType.value = 'gas';
  const gas = app.composeEmail();
  assert.equal(fiber.subject, gas.subject);
  assert.equal(fiber.body.replace('fiber optic communications', 'a gas facility'), gas.body);
  elements.claimType.value = 'fiber';
  for (const id of ['hasLetter', 'hasPhotos', 'hasReport', 'hasTicket']) elements[id].checked = false;
  const withoutAttachments = app.composeEmail().body;
  assert.match(withoutAttachments, /demand letter is pending/);
  assert.doesNotMatch(withoutAttachments, /I have attached|Please see the attached/i);
});

for (const clientName of ['Brightspeed', 'Verizon', 'CenturyLink', 'Lumen Technologies']) {
  for (const type of ['fiber', 'escalation', 'payment', 'insurance']) {
    test(`${clientName} is selectable and used by ${type}`, () => {
      const { app } = createApp({ ...commonValues(type), client: { value: clientName } });
      const options = app.fields[type].find(field => field.id === 'client').options;
      assert.equal(options.filter(option => option.value === clientName && option.text === clientName).length, 1);
      const { subject, body } = app.composeEmail();
      assert.ok(subject.includes(`${clientName} # SR2026275140-RR`));
      assert.doesNotMatch(subject + body, /CenterPoint Energy/);
      if (type !== 'escalation') assert.ok(body.includes(`Payee: ${clientName}`));
    });
  }
}

test('Fiber validation and progress require sender, incident, claim details and valid cost', () => {
  const { app, elements } = createApp({
    ...commonValues('fiber'), incidentDetails: { value: 'the cable was struck' },
    validationBanner: {}, formProgress: {}, formProgressBar: {}, formProgressText: {}
  });
  const requiredIds = ['client', 'clientClaim', 'tccClaim', 'cost', 'damageStreet', 'damageCity', 'incidentDetails'];
  const collectRequired = definitions => definitions.flatMap(field => field.type === 'row'
    ? collectRequired(field.fields) : field.required ? [field.id] : []);
  assert.deepEqual(Array.from(collectRequired(app.fields.fiber)), requiredIds);
  for (const id of requiredIds) elements[id].dataset.required = 'true';
  assert.equal(app.validate(), true);
  app.updateProgressBar();
  assert.equal(elements.formProgress.style.display, 'block');
  assert.equal(elements.formProgressBar.style.width, '100%');
  for (const id of ['senderName', ...requiredIds]) {
    const previous = elements[id].value;
    elements[id].value = '';
    assert.equal(app.validate(), false, id);
    app.updateProgressBar();
    assert.equal(elements.formProgressText.textContent, '7 of 8 required fields complete');
    elements[id].value = previous;
  }
  elements.cost.value = '-100';
  assert.equal(app.validate(), false);
  app.updateProgressBar();
  assert.equal(elements.formProgressText.textContent, '7 of 8 required fields complete');
});

for (const type of ['gas', 'fiber', 'streetlight']) {
  test(`${type} includes actionable dispute and response language before payment instructions`, () => {
    const { app, elements } = createApp(commonValues(type));
    const { body } = app.composeEmail();
    const wording = 'If you wish to resolve this claim through payment, please follow the payment instructions below and advise when payment is expected.';
    assert.equal(body.split(wording).length, 2);
    assert.ok(body.indexOf(wording) < body.indexOf('Payment Instructions:'));
    assert.match(body, /If you dispute responsibility for the damage or any portion of the amount claimed/);
    assert.match(body, /photographs, videos, locate tickets and responses, work records/);
    assert.match(body, /We will review the information provided with our client/);
    assert.match(body, /If you need additional documentation from us/);
    assert.doesNotMatch(body, /Please respond by|anticipated response date|11\/30\/26/);
    assert.doesNotMatch(body, /If accepting liability|If disputing, then|limited window|escalated for further recovery|To resolve this matter, please remit/);
    assert.match(body, /\$1,554\.91/);
    assert.match(body, /Payee: CenterPoint Energy/);
    assert.match(body, /master\/reference #2MN380316/);
    assert.match(body, /Memo: CenterPoint Energy #SR2026275140-RR \| TCC #2MN380316/);
    assert.match(body, /P\.O\. Box 270410\nMinneapolis, MN 55427/);
    assert.match(body, /www\.theclaimscenter\.com\/payments/);
    assert.equal(collectFieldIds(app.fields[type]).includes('deadlineDate'), false);
    elements.deadlineDate.value = '2026-12-02';
    assert.equal(app.composeEmail().body, body);
    delete elements.deadlineDate;
    assert.equal(app.composeEmail().body, body);
  });
}

test('Follow-up and escalation retain their deadline fields and wording', () => {
  const { app, elements } = createApp({
    ...commonValues('followup'), hasSoftDeadline: { checked: true }
  });
  assert.ok(collectFieldIds(app.fields.followup).includes('deadlineDate'));
  assert.ok(collectFieldIds(app.fields.escalation).includes('deadlineDate'));
  assert.match(app.composeEmail().body, /please send an update by 11\/30\/26/);
  elements.hasSoftDeadline.checked = false;
  assert.doesNotMatch(app.composeEmail().body, /11\/30\/26/);
  elements.claimType.value = 'escalation';
  assert.match(app.composeEmail().body, /If no response is received by 11\/30\/26/);
});

for (const type of ['gas', 'fiber', 'streetlight']) {
  test(`${type} retains the original check-payment paragraph`, () => {
    const { app } = createApp(commonValues(type));
    const { body } = app.composeEmail();
    const paragraph = 'If paying by check, please reference both CenterPoint Energy claim #SR2026275140-RR and TCC File #2MN380316 on the check. Once the check has been mailed, please provide images of the front and back so we can verify that payment was issued and ensure it is applied promptly.';
    assert.equal(body.split(paragraph).length, 2);
    assert.doesNotMatch(body, /Include both claim numbers on your check|help us track and apply payment/);
  });
}

test('Payment-only template retains its existing payment request', () => {
  const { app } = createApp(commonValues('payment'));
  const { body } = app.composeEmail();
  assert.match(body, /^To resolve this matter, please remit payment in the amount of \$1,554\.91/);
  assert.doesNotMatch(body, /If accepting liability|If disputing/);
});

for (const type of ['gas', 'fiber', 'streetlight']) {
  test(`${type} separates demand-letter status from the cost with a new line`, () => {
    const { app, elements } = createApp(commonValues(type));
    const costLabel = type === 'streetlight' ? 'Total repair cost' : 'Total damages';
    for (const cost of ['1554.91', '']) {
      elements.cost.value = cost;
      const amount = cost ? '$1,554.91' : '[fill in]';
      for (const attached of [true, false]) {
        elements.hasLetter.checked = attached;
        const sentence = attached
          ? 'Please see the attached demand letter.'
          : 'The demand letter is pending; we will provide it when available.';
        const { body } = app.composeEmail();
        assert.ok(body.includes(`${costLabel}: ${amount}.\n${sentence}`));
        assert.equal(body.split(`${costLabel}:`).length, 2);
        assert.equal(body.split(sentence).length, 2);
      }
    }
  });
}

for (const type of ['gas', 'streetlight', 'fiber']) {
  test(`${type} has only its approved clients plus a working Custom Client`, () => {
    const { app, elements } = createApp({
      ...commonValues(type), client: { value: 'custom' }, customClient: { value: 'Example Client' },
      validationBanner: {}
    });
    const field = app.fields[type].find(field => field.id === 'client');
    const expected = type === 'fiber'
      ? ['Brightspeed', 'Verizon', 'CenturyLink', 'Lumen Technologies', 'custom']
      : ['CenterPoint Energy', 'Delta Utilities', 'One Gas', 'Northwestern Energy', 'custom'];
    assert.deepEqual(Array.from(field.options, option => option.value), expected);
    assert.equal(field.options.find(option => option.value === 'custom').text, 'Custom Client');
    assert.equal(field.customInput.id, 'customClient');
    const output = app.composeEmail();
    assert.ok(output.subject.includes('Example Client'));
    assert.ok(output.body.includes('Payee: Example Client'));
    elements.customClient.dataset.required = 'true';
    assert.equal(app.validate(), true);
    elements.customClient.value = '';
    assert.equal(app.validate(), false);
  });
}

for (const [from, to, previous, expected] of [
  ['gas', 'fiber', 'Delta Utilities', 'Brightspeed'],
  ['fiber', 'gas', 'Verizon', 'CenterPoint Energy'],
  ['fiber', 'streetlight', 'Lumen Technologies', 'CenterPoint Energy'],
  ['gas', 'streetlight', 'Northwestern Energy', 'Northwestern Energy'],
  ['fiber', 'payment', 'CenturyLink', 'CenturyLink'],
  ['gas', 'fiber', 'custom', 'custom']
]) {
  test(`Client restoration from ${from} to ${to} handles ${previous}`, () => {
    const { app, elements } = createApp({
      ...commonValues(from), client: { value: previous }, customClient: { value: 'Example Client' }
    }, { client: previous, customClient: 'Example Client' });
    app.savePreserved();
    elements.claimType.value = to;
    const options = app.fields[to].find(field => field.id === 'client').options;
    let selection = options[0].value;
    elements.client = {
      options,
      get value() { return selection; },
      set value(value) { selection = options.some(option => option.value === value) ? value : ''; },
      dispatchEvent() {}
    };
    app.restorePreserved();
    assert.equal(elements.client.value, expected);
    app.applySavedDefaultsToCurrentForm();
    assert.equal(elements.client.value, expected);
    assert.equal(elements.customClient.value, 'Example Client');
    assert.ok(app.composeEmail().subject.includes(previous === 'custom' ? 'Example Client' : expected));
  });
}

test('Unavailable saved client does not overwrite an available preserved selection', () => {
  const { app, elements } = createApp({
    ...commonValues('gas'), client: { value: 'One Gas' }
  }, { client: 'Verizon' });
  elements.client.options = app.fields.gas.find(field => field.id === 'client').options;
  app.savePreserved();
  app.restorePreserved();
  app.applySavedDefaultsToCurrentForm();
  assert.equal(elements.client.value, 'One Gas');
});

test('Current version matches the Beta release date', () => {
  const expectedVersion = 'v2026-12-02 - Beta';
  const config = fs.readFileSync(path.join(projectRoot, 'assets/js/config.js'), 'utf8');
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');

  assert.match(config, new RegExp(expectedVersion));
  assert.match(html, new RegExp(expectedVersion));
});
