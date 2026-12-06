const $ = id => document.getElementById(id);
const csrf = document.querySelector('meta[name="setup-token"]').content;
const origins = new Set([...$('origin').options].map(option => option.value));
const storePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
let state = { setup: null, running: false, phase: 'Connect your store first.' };
let busy = false, editing = false, step = 0, revision = 0, disconnected = false;
let testReady = false, testPending = null, previousKind = $('kind').value;

async function request(path, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET', signal: controller.signal,
      headers: { 'X-Setup-Token': csrf, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'The local app could not complete this step. Try again.');
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw Error('The local app took too long to reply. Check that it is still running, then try again.');
    throw error;
  } finally { clearTimeout(timeout); }
}

function message(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
}

function goTo(next, focus = false) {
  step = next;
  $('store-step').hidden = next !== 0;
  $('camera-step').hidden = next !== 1;
  $('setup').hidden = next === 2;
  $('setup-step').textContent = 'STEP ' + (next + 1) + ' OF 3';
  $('setup-heading').textContent = ['Connect your store', 'Choose your camera', 'Your store is connected'][next];
  ['store', 'camera', 'test'].forEach((name, index) => {
    const element = $('progress-' + name);
    if (index === next) element.setAttribute('aria-current', 'step');
    else element.removeAttribute('aria-current');
    element.classList.toggle('complete', index < next);
  });
  if (focus) $('setup-heading').focus();
}

function cameraFields() {
  const kind = $('kind').value;
  // Do not turn an RTSP address into visible text when changing input type.
  if (kind !== previousKind) $('source').value = kind === 'usb' ? '0' : '';
  previousKind = kind;
  $('source-group').hidden = kind === 'demo';
  $('demo-help').hidden = kind !== 'demo';
  $('source').required = kind !== 'demo';
  $('source').type = kind === 'rtsp' ? 'password' : 'text';
  $('source').inputMode = kind === 'usb' ? 'numeric' : 'text';
  $('source').placeholder = kind === 'usb' ? '0' : 'rtsp://camera-address/stream';
  $('source-label').textContent = kind === 'usb' ? 'USB camera number' : 'Private RTSP / RTSPS camera address';
  $('source-help').textContent = kind === 'usb'
    ? 'Start with 0 for the first camera. If the wrong camera opens, stop and try 1. The local check will confirm it works.'
    : 'Ask the camera owner or installer for this address. It stays on this computer, including any camera username and password.';
  $('camera-help').textContent = kind === 'demo'
    ? 'No camera is needed. The app generates a sample sign to try the workflow.'
    : kind === 'usb' ? 'Plug in the webcam before checking. A built-in laptop camera also works.'
      : 'Connect the camera and this computer to the same local network. Cloud-only camera apps may not provide a usable stream.';
}

function storeDetailsValid() {
  let value = $('store').value.trim();
  if (!storePattern.test(value)) {
    try {
      const link = new URL(value);
      const id = link.searchParams.get('store');
      if (origins.has(link.origin) && storePattern.test(id || '')) {
        value = id;
        $('origin').value = link.origin;
      }
    } catch { /* A plain Store ID is also accepted. */ }
  }
  $('store').value = value;
  $('store').setCustomValidity(storePattern.test(value) ? '' : 'Paste your Store ID or a StoreWitness customer link.');
  const token = $('token').value.trim();
  $('token').setCustomValidity(token.length >= 32 && token.length <= 200 && !/\s/.test(token)
    ? '' : 'Paste the complete private connector key from Owner controls.');
  for (const id of ['store', 'token']) if (!$(id).reportValidity()) return false;
  return true;
}

function formValid() {
  if (!storeDetailsValid()) { goTo(0, true); return false; }
  $('source').setCustomValidity('');
  if ($('kind').value === 'usb' && !/^\d{1,2}$/.test($('source').value.trim()))
    $('source').setCustomValidity('Use a camera number from 0 to 99. Start with 0.');
  const roi = ['x', 'y', 'w', 'h'].map(key => Number($('roi-' + key).value));
  const invalidArea = roi.some(value => !Number.isFinite(value) || value < 0 || value > 100)
    || roi[2] < 5 || roi[3] < 5 || roi[0] + roi[2] > 100 || roi[1] + roi[3] > 100;
  $('roi-w').setCustomValidity(invalidArea ? 'Keep the sign rectangle inside the image. Use 0, 0, 100, 100 for the full image.' : '');
  $('closes').setCustomValidity($('opens').value === $('closes').value ? 'Opening and closing times must differ.' : '');
  const days = [...document.querySelectorAll('[name=day]:checked')];
  if (!days.length) {
    $('camera-settings').open = true;
    message('Choose at least one opening day under Sign area and opening hours.', true);
    return false;
  }
  for (const id of ['source', 'roi-x', 'roi-y', 'roi-w', 'roi-h', 'opens', 'closes']) {
    if (!$(id).checkValidity()) {
      if (id !== 'source') $('camera-settings').open = true;
      $(id).reportValidity();
      return false;
    }
  }
  return true;
}

function controls() {
  const connected = !!state.setup;
  const locked = busy || state.running || editing || disconnected;
  $('test').disabled = !connected || locked;
  $('start').disabled = !connected || locked || !testReady;
  $('stop').disabled = !state.running || busy || disconnected;
  $('reconnect').disabled = state.running || busy || disconnected;
  $('demo-sign').disabled = state.running || busy || editing;
  for (const id of ['connect', 'next', 'back', 'cancel-edit']) $(id).disabled = busy || state.running;
  $('reconnect').hidden = !connected || editing;
  $('cancel-edit').hidden = !connected || !editing;
  $('demo-control').hidden = state.setup?.kind !== 'demo';
  $('monitor-help').textContent = !connected ? 'Finish the setup on the left to unlock the camera check.'
    : state.setup.kind === 'demo' ? 'Choose a sample sign and run one check. This is a replay demonstration, not a real store observation.'
      : 'Place a large OPEN, CLOSE or CLOSED sign in view. Check once without publishing before starting updates.';
  $('readiness').textContent = disconnected ? 'The local app is not connected. Restart it or wait for it to reconnect.'
    : editing ? 'Finish or cancel the setup change before using the current connection.'
      : state.running ? 'A check is running. You can stop it here.'
        : testReady ? (state.last?.status === 'UNCERTAIN' ? 'The camera check worked, but the sign is Uncertain. Improve the sign or area before relying on updates.'
          : 'Camera check complete. Start monitoring when you are ready to share fresh observations.')
          : 'Run one local camera check first. It does not publish a store status.';
  $('test').textContent = busy && testPending ? 'Starting camera check…' : '1. Check camera · no publishing';
}

function render(data) {
  const changed = JSON.stringify(data.setup) !== JSON.stringify(state.setup);
  const lostSetup = !!state.setup && !data.setup;
  state = data;
  disconnected = false;
  if (changed || !data.last || data.error) testReady = false;
  if (testPending && !data.running) {
    testReady = !!data.last && !data.error && data.last.capturedAt !== testPending.before;
    testPending = null;
  }
  $('connected-summary').hidden = !data.setup;
  if (data.setup) {
    const kind = { usb: 'USB camera', rtsp: 'IP camera / RTSP', demo: 'Built-in demo · replay only' }[data.setup.kind];
    $('connected-summary').textContent = kind + ' connected · Store ' + data.setup.store + ' · Hours ' + data.setup.schedule.open + '–' + data.setup.schedule.close + ' Philippine time';
    if (!editing) goTo(2);
  } else if (lostSetup) {
    editing = false; $('token').value = ''; $('source').value = '0';
    goTo(0);
    message('The app restarted without a saved connection. Connect your store again to continue.');
  }
  $('badge').textContent = data.running ? 'CHECKING' : data.error ? 'NEEDS ATTENTION' : testReady ? 'READY' : data.setup ? 'CONNECTED' : 'SETUP NEEDED';
  $('phase').textContent = data.phase;
  $('error').textContent = data.error || '';
  $('saved').textContent = data.saved ? 'Setup is encrypted for this Windows user. Monitoring does not start automatically.'
    : data.setup ? 'This setup lasts for this app session. Choose Change connection to save it with Windows encryption.' : '';
  if (data.last) {
    $('reading').textContent = data.last.status + ' · ' + data.last.reason;
    $('captured').textContent = new Date(data.last.capturedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' PHT';
    $('brightness').textContent = data.last.brightness + '/255 · context only';
    const q = data.last.quality;
    $('quality').textContent = q ? 'Source ' + q.frameWidth + ' × ' + q.frameHeight + ' · Sign area ' + q.roiWidth + ' × ' + q.roiHeight + ' · OCR ' + q.ocrWidth + ' × ' + q.ocrHeight
      + (q.nativeTextBoxHeight !== null ? ' · Native text box ' + q.nativeTextBoxHeight + ' pixels high' : '') + '. ' + q.advice : 'No camera detail available.';
  } else {
    // Never leave a previous store's capture or reading visible after replacing setup.
    $('reading').textContent = 'No check yet'; $('captured').textContent = '—';
    $('brightness').textContent = '—'; $('quality').textContent = 'Not checked';
  }
  $('delivery').textContent = data.published ? 'Website acknowledged the latest observation' : data.last ? 'Latest check not published' : 'Nothing sent';
  let publicUrl = null;
  try { if (data.publicUrl) publicUrl = new URL(data.publicUrl); } catch { /* No customer link until it is valid. */ }
  const safePublic = publicUrl && origins.has(publicUrl.origin) && publicUrl.pathname === '/'
    && storePattern.test(publicUrl.searchParams.get('store') || '') && publicUrl.searchParams.get('view') === 'customer';
  $('public').hidden = !safePublic;
  $('phone-handoff').hidden = !safePublic;
  if (safePublic) {
    // Build only the public parameters; never pass arbitrary query fields to a customer's phone.
    publicUrl.search = new URLSearchParams({ store: publicUrl.searchParams.get('store'), view: 'customer' });
    publicUrl.hash = '';
    $('public').href = publicUrl.href;
  } else $('public').removeAttribute('href');
  if (changed) $('copy-message').textContent = '';
  controls();
}

$('kind').onchange = cameraFields;
for (const id of ['store', 'token', 'source', 'roi-w', 'closes']) $(id).oninput = () => $(id).setCustomValidity('');
$('next').onclick = () => { if (!busy && storeDetailsValid()) { message(''); goTo(1, true); } };
$('back').onclick = () => { if (!busy) goTo(0, true); };
$('reconnect').onclick = () => {
  if (busy || state.running) return;
  editing = true;
  const config = state.setup;
  $('store').value = config.store; $('origin').value = config.origin; $('kind').value = config.kind;
  $('token').value = ''; $('source').value = ''; cameraFields();
  if (config.kind === 'usb') $('source').value = config.cameraIndex ?? '0';
  ['x', 'y', 'w', 'h'].forEach((key, index) => $('roi-' + key).value = config.roi[index]);
  $('mirror').checked = config.mirror; $('opens').value = config.schedule.open; $('closes').value = config.schedule.close;
  $('remember').checked = state.saved;
  $('schedule-hint').textContent = 'Current hours: ' + config.schedule.open + '–' + config.schedule.close + ' Philippine time on your selected days. Review them below if they need changing.';
  document.querySelectorAll('[name=day]').forEach(element => element.checked = config.schedule.days.includes(Number(element.value)));
  message('Your current setup stays active until the replacement connects. Re-enter the private key and camera address; saved credentials are never displayed.');
  goTo(0, true); controls();
};
$('cancel-edit').onclick = () => {
  if (busy) return;
  editing = false; $('token').value = ''; $('source').value = '';
  message('Kept the current connection.'); goTo(2, true); controls();
};

$('setup').onsubmit = async event => {
  event.preventDefault();
  if (busy || state.running) return;
  // Enter on the first step advances instead of submitting hidden camera settings.
  if (step === 0) { $('next').onclick(); return; }
  if (!formValid()) return;
  const body = { origin: $('origin').value, store: $('store').value.trim(), token: $('token').value.trim(), kind: $('kind').value,
    source: $('kind').value === 'demo' ? '' : $('source').value.trim(), roi: ['x', 'y', 'w', 'h'].map(key => Number($('roi-' + key).value)),
    mirror: $('mirror').checked, remember: $('remember').checked,
    schedule: { open: $('opens').value, close: $('closes').value, days: [...document.querySelectorAll('[name=day]:checked')].map(element => Number(element.value)) } };
  busy = true; ++revision; controls(); message('Connecting to your store…');
  try {
    const connected = await request('configure', body);
    editing = false; testReady = false; testPending = null;
    $('token').value = ''; $('source').value = '';
    render(connected); message('Connected. Run a camera check before sharing updates.'); goTo(2, true);
  } catch (error) { message(error.message, true); }
  finally { busy = false; controls(); }
};

for (const action of ['test', 'start', 'stop']) $(action).onclick = async () => {
  if (busy || $(action).disabled) return;
  busy = true; ++revision;
  if (action === 'test') { testPending = { before: state.last?.capturedAt }; testReady = false; }
  if (action === 'stop') { testReady = false; testPending = null; }
  controls(); message('');
  try { render(await request(action, { demoSign: $('demo-sign').value })); }
  catch (error) { testPending = null; testReady = false; message(error.message, true); }
  finally { busy = false; controls(); }
};

$('copy-public').onclick = async () => {
  if ($('public').hidden) return;
  try { await navigator.clipboard.writeText($('public').href); $('copy-message').textContent = 'Customer link copied. Send it to your phone or a customer.'; }
  catch { $('copy-message').textContent = 'Copy is unavailable in this browser. Open the customer page and copy its address.'; }
};

async function poll() {
  if (!busy) {
    const run = revision;
    try { const data = await request('status'); if (run === revision && !busy) render(data); }
    catch {
      if (run === revision && !busy) {
        disconnected = true; testReady = false; testPending = null;
        $('badge').textContent = 'APP DISCONNECTED';
        $('error').textContent = 'The local app is not responding. Start the connector again from its desktop shortcut. This page will retry.';
        controls();
      }
    }
  }
  setTimeout(poll, 2000);
}
cameraFields(); goTo(0); controls(); poll();
