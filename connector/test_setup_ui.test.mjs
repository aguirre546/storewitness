import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('./setup.html', import.meta.url), 'utf8');
const script = await readFile(new URL('./setup.js', import.meta.url), 'utf8');
const store = '11111111-1111-4111-8111-111111111111';
const origin = 'https://studio.victoraguirre.site';
const setup = () => ({ origin, store, kind: 'usb', roi: [0, 0, 100, 100], mirror: false,
  schedule: { open: '08:00', close: '20:00', days: [0, 1, 2, 3, 4, 5, 6] } });
const snapshot = (extra = {}) => ({ setup: setup(), running: false, phase: 'Connected', saved: false,
  error: null, last: null, published: false, publicUrl: origin + '/?store=' + store + '&view=customer', ...extra });
const noSetup = () => snapshot({ setup: null, publicUrl: null });
const capture = (time = 1000, status = 'CLOSED') => ({ status, capturedAt: time, reason: 'A controlled scanner result.', brightness: 80 });

function element(attributes = {}) {
  const classes = new Set();
  let currentValue = String(attributes.value || '');
  const node = { hidden: false, disabled: false, required: false, checked: false, type: '', textContent: '', attrs: {}, ...attributes,
    classList: { toggle(name, force) { if (force) classes.add(name); else classes.delete(name); }, contains(name) { return classes.has(name); } },
    setAttribute(name, value) { this.attrs[name] = value; }, removeAttribute(name) { delete this.attrs[name]; if (name === 'href') this.href = ''; },
    setCustomValidity(value) { this.invalid = value; }, focus() { this.focused = true; },
    checkValidity() { return !this.invalid && !(this.required && !this.value); },
    reportValidity() { this.reported = true; return this.checkValidity(); }
  };
  Object.defineProperty(node, 'value', { get: () => currentValue, set: value => { currentValue = String(value); } });
  return node;
}

async function harness(initial = noSetup()) {
  const nodes = new Map();
  for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
    const tag = match[0];
    nodes.set(match[1], element({ value: tag.match(/\bvalue="([^"]*)"/)?.[1] || '',
      type: tag.match(/\btype="([^"]*)"/)?.[1] || '', hidden: /\shidden[\s>]/.test(tag),
      required: /\srequired[\s>]/.test(tag) }));
  }
  nodes.get('origin').value = origin;
  nodes.get('origin').options = [origin, 'https://storewitness.pages.dev', 'http://127.0.0.1:4330'].map(value => ({ value }));
  nodes.get('kind').value = 'usb'; nodes.get('demo-sign').value = 'OPEN';
  const days = Array.from({ length: 7 }, (_, index) => element({ checked: true, value: String(index) }));
  let status = initial;
  const calls = [], queued = new Map(), timers = new Map();
  let timerId = 0, copied;
  const document = { getElementById: id => { if (!nodes.has(id)) throw Error('Unknown DOM id: ' + id); return nodes.get(id); },
    querySelector: () => ({ content: 'setup-csrf-fixture' }),
    querySelectorAll: selector => selector === '[name=day]:checked' ? days.filter(day => day.checked) : days };
  const context = vm.createContext({ document, URL, URLSearchParams, AbortController,
    navigator: { clipboard: { writeText: async value => { copied = value; } } },
    setTimeout: (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; }, clearTimeout: id => timers.delete(id),
    fetch: async (url, options) => {
      const action = url.replace('/api/', '');
      calls.push({ action, options, body: options.body ? JSON.parse(options.body) : null });
      if (queued.has(action)) return queued.get(action)();
      return { ok: true, json: async () => status };
    }
  });
  vm.runInContext(script, context, { filename: 'connector/setup.js' });
  const flush = async () => { await new Promise(resolve => setImmediate(resolve)); };
  await flush();
  return { nodes, days, calls, timers, context, get copied() { return copied; },
    setStatus(value) { status = value; }, queue(action, callback) { queued.set(action, callback); },
    poll: async () => { await vm.runInContext('poll()', context); },
    click: async id => { await nodes.get(id).onclick(); await flush(); },
    submit: async () => { await nodes.get('setup').onsubmit({ preventDefault() {} }); await flush(); }, flush };
}

test('wizard accepts a public store link, strips unrelated parameters and advances before pairing', async () => {
  const app = await harness();
  app.nodes.get('store').value = origin + '/?store=' + store + '&view=customer&token=do-not-copy#private';
  app.nodes.get('token').value = 'x'.repeat(72);
  await app.click('next');
  assert.equal(app.nodes.get('store').value, store);
  assert.equal(app.nodes.get('camera-step').hidden, false);
  assert.equal(app.nodes.get('store-step').hidden, true);
  assert.equal(app.nodes.get('kind').value, 'usb');
  assert.equal(app.calls.filter(call => call.action === 'configure').length, 0);
  assert.equal(app.nodes.get('start').disabled, true);
});

test('wrong website links and incomplete private keys cannot advance', async () => {
  const app = await harness();
  app.nodes.get('store').value = 'https://unrelated.example/?store=' + store;
  app.nodes.get('token').value = 'short';
  await app.click('next');
  assert.equal(app.nodes.get('store-step').hidden, false);
  assert.match(app.nodes.get('store').invalid, /StoreWitness/);
  app.nodes.get('store').value = store;
  await app.click('next');
  assert.match(app.nodes.get('token').invalid, /complete/);
  assert.equal(app.calls.filter(call => call.action === 'configure').length, 0);
});

test('changing a private RTSP address to USB clears it before showing a text input; demo hides it', async () => {
  const app = await harness();
  app.nodes.get('kind').value = 'rtsp'; await app.nodes.get('kind').onchange();
  app.nodes.get('source').value = 'rtsp://private:secret@camera/stream';
  assert.equal(app.nodes.get('source').type, 'password');
  app.nodes.get('kind').value = 'usb'; await app.nodes.get('kind').onchange();
  assert.equal(app.nodes.get('source').value, '0');
  assert.equal(app.nodes.get('source').type, 'text');
  app.nodes.get('kind').value = 'demo'; await app.nodes.get('kind').onchange();
  assert.equal(app.nodes.get('source-group').hidden, true);
  assert.equal(app.nodes.get('demo-help').hidden, false);
  assert.equal(app.nodes.get('source').required, false);
});

test('monitoring stays locked until the asynchronous local check completes; busy actions remain single flight', async () => {
  const app = await harness(snapshot());
  assert.equal(app.nodes.get('test').disabled, false);
  assert.equal(app.nodes.get('start').disabled, true);
  let finish;
  app.queue('test', () => new Promise(resolve => { finish = resolve; }));
  const checking = app.click('test');
  await app.flush();
  assert.equal(app.nodes.get('test').disabled, true);
  assert.equal(app.nodes.get('start').disabled, true);
  await app.click('start');
  assert.equal(app.calls.filter(call => call.action === 'start').length, 0);
  // A poll does not undo the action lock while the request is pending.
  await app.poll();
  assert.equal(app.nodes.get('test').disabled, true);
  finish({ ok: true, json: async () => snapshot({ running: true }) });
  await checking;
  app.setStatus(snapshot({ last: capture() })); await app.poll();
  assert.equal(app.nodes.get('start').disabled, false);
  assert.match(app.nodes.get('readiness').textContent, /Camera check complete/);
  app.setStatus(snapshot({ running: true, last: capture(), published: true }));
  await app.click('start');
  assert.equal(app.calls.filter(call => call.action === 'start').length, 1);
  assert.equal(app.nodes.get('stop').disabled, false);
});

test('a failed camera check cannot unlock monitoring, and a stale poll cannot replace a newer mutation', async () => {
  const app = await harness(snapshot());
  let stale;
  app.queue('status', () => new Promise(resolve => { stale = resolve; }));
  const polling = app.poll(); await app.flush();
  app.queue('test', async () => ({ ok: true, json: async () => snapshot({ running: true }) }));
  await app.click('test');
  stale({ ok: true, json: async () => noSetup() }); await polling;
  assert.equal(app.nodes.get('stop').disabled, false);
  app.queue('status', async () => ({ ok: true, json: async () => snapshot({ error: 'Camera is unavailable.' }) }));
  await app.poll();
  assert.equal(app.nodes.get('start').disabled, true);
  assert.equal(app.nodes.get('badge').textContent, 'NEEDS ATTENTION');
});

test('replacement setup clears old readings and private inputs; public copy contains public fields only', async () => {
  const old = snapshot({ last: capture(), publicUrl: origin + '/?store=' + store + '&view=customer&token=secret#private' });
  const app = await harness(old);
  await app.click('copy-public');
  assert.equal(app.copied, origin + '/?store=' + store + '&view=customer');
  await app.click('reconnect');
  app.nodes.get('store').value = '22222222-2222-4222-8222-222222222222';
  app.nodes.get('token').value = 'y'.repeat(72);
  await app.click('next');
  const replacement = snapshot({ setup: { ...setup(), store: app.nodes.get('store').value } });
  app.queue('configure', async () => ({ ok: true, json: async () => replacement }));
  await app.submit();
  assert.equal(app.nodes.get('token').value, '', app.nodes.get('message').textContent);
  assert.equal(app.nodes.get('source').value, '');
  assert.equal(app.nodes.get('reading').textContent, 'No check yet');
  assert.equal(app.nodes.get('captured').textContent, '—');
  assert.equal(app.nodes.get('start').disabled, true);
  const pairing = app.calls.find(call => call.action === 'configure');
  assert.equal(pairing.options.headers['X-Setup-Token'], 'setup-csrf-fixture');
  assert.equal(pairing.body.source, '0');
  assert.equal(pairing.body.store, replacement.setup.store);
});

test('invalid advanced settings open their section instead of stranding a hidden invalid field', async () => {
  const app = await harness();
  app.nodes.get('store').value = store; app.nodes.get('token').value = 'x'.repeat(72);
  await app.click('next');
  app.nodes.get('roi-x').value = '70'; app.nodes.get('roi-w').value = '70';
  await app.submit();
  assert.equal(app.nodes.get('camera-settings').open, true);
  assert.match(app.nodes.get('roi-w').invalid, /inside the image/);
  assert.equal(app.calls.filter(call => call.action === 'configure').length, 0);
});

test('disconnect disables monitoring, preserves no false success, then reconnect requires a new test', async () => {
  const app = await harness(snapshot());
  app.queue('test', async () => ({ ok: true, json: async () => snapshot({ last: capture() }) }));
  await app.click('test');
  assert.equal(app.nodes.get('start').disabled, false);
  app.queue('status', async () => { throw Error('Offline'); });
  await app.poll();
  assert.equal(app.nodes.get('start').disabled, true);
  assert.equal(app.nodes.get('badge').textContent, 'APP DISCONNECTED');
  app.queue('status', async () => ({ ok: true, json: async () => snapshot({ last: capture() }) }));
  await app.poll();
  assert.equal(app.nodes.get('start').disabled, true);
  assert.equal(app.nodes.get('test').disabled, false);
});

test('an app restart without saved setup returns to the first setup step', async () => {
  const app = await harness(snapshot());
  assert.equal(app.nodes.get('setup').hidden, true);
  app.setStatus(noSetup()); await app.poll();
  assert.equal(app.nodes.get('setup').hidden, false);
  assert.equal(app.nodes.get('store-step').hidden, false);
  assert.equal(app.nodes.get('reconnect').hidden, true);
  assert.equal(app.nodes.get('start').disabled, true);
  assert.equal(app.nodes.get('public').hidden, true);
  assert.match(app.nodes.get('message').textContent, /restarted/);
});

test('changing a connection keeps a nonsecret USB camera number when supplied by the local app', async () => {
  const app = await harness(snapshot({ setup: { ...setup(), cameraIndex: '2' } }));
  await app.click('reconnect');
  assert.equal(app.nodes.get('source').value, '2');
  assert.equal(app.nodes.get('token').value, '');
  await app.click('cancel-edit');
  assert.equal(app.nodes.get('setup').hidden, true);
  assert.equal(app.nodes.get('source').value, '');
});

test('stopping a local test does not turn an old capture into permission to start monitoring', async () => {
  const app = await harness(snapshot());
  app.queue('test', async () => ({ ok: true, json: async () => snapshot({ running: true, last: capture() }) }));
  await app.click('test');
  app.queue('stop', async () => ({ ok: true, json: async () => snapshot({ last: capture() }) }));
  await app.click('stop');
  assert.equal(app.nodes.get('start').disabled, true);
  assert.equal(app.nodes.get('test').disabled, false);
});
