/** Installable phone experience. Only an explicitly chosen public UUID may be saved. */
export const MOBILE_STORE_KEY = 'storewitness-mobile-store-v1';
const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parsePublicStore(value, origin) {
  const input = String(value ?? '').trim();
  if (PUBLIC_ID.test(input)) return input.toLowerCase();
  if (!input || input.length > 2048) return null;
  try {
    const url = new URL(input);
    const allowed = new Set([origin, 'https://studio.victoraguirre.site', 'https://storewitness.pages.dev']);
    if (!allowed.has(url.origin) || url.username || url.password || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === origin && ['127.0.0.1','localhost'].includes(url.hostname))) return null;
    if (url.searchParams.getAll('store').length !== 1 || url.searchParams.getAll('view').length > 1) return null;
    for (const [key, value] of url.searchParams) if (!['store','view'].includes(key) || (key === 'view' && value !== 'customer')) return null;
    const id = url.searchParams.get('store');
    return PUBLIC_ID.test(id) ? id.toLowerCase() : null;
  } catch { return null; }
}
export function readMobileStore(storage, allowed) {
  try {
    if (!allowed) { storage?.removeItem(MOBILE_STORE_KEY); return null; }
    const id = storage?.getItem(MOBILE_STORE_KEY);
    if (typeof id === 'string' && PUBLIC_ID.test(id)) return id.toLowerCase();
    storage?.removeItem(MOBILE_STORE_KEY);
  } catch { /* Device storage may be blocked. Opening a public link still works. */ }
  return null;
}
export function saveMobileStore(storage, id, allowed) {
  try {
    if (!allowed || !PUBLIC_ID.test(id)) { storage?.removeItem(MOBILE_STORE_KEY); return false; }
    storage.setItem(MOBILE_STORE_KEY, id.toLowerCase());
    return true;
  } catch { return false; }
}
export function installGuide({userAgent='', platform='', maxTouchPoints=0} = {}) {
  const ios = /iPad|iPhone|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
  if (ios) return {platform:'iPhone or iPad', steps:['Open this website in Safari. If you are inside another app, open the link in Safari first.','Tap Share, then Add to Home Screen. You may need to scroll through the share options.','Keep Open as Web App enabled if shown, then tap Add. Open StoreWitness from your home screen.']};
  if (/Android/i.test(userAgent)) return {platform:'Android', steps:['Open this website in Chrome or another browser that supports installation.','Open the browser menu (⋮), then choose Install app or Add to Home screen. If an Install StoreWitness button is available here, you can use that instead.','Confirm the installation, then open StoreWitness from your home screen. The wording depends on your browser.']};
  return {platform:'Your browser', steps:['On a phone, open this page in Safari on iPhone or Chrome on Android.','On a supported desktop browser, use the install icon in the address bar or the browser menu. On Safari for Mac, choose File, then Add to Dock if available.','If installation is unavailable, bookmark this website and use it normally.']};
}
export function publicPhoneLink(id) { return PUBLIC_ID.test(id) ? '/mobile?store=' + encodeURIComponent(id.toLowerCase()) : '/mobile'; }

async function bootMobile() {
  const $ = id => document.getElementById(id);
  let pendingPrompt = null, installed = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  const installButtons = [...document.querySelectorAll('[data-mobile-install]')];
  function syncInstall() {
    document.documentElement.dataset.mobileInstalled = installed ? 'true' : 'false';
    for (const button of installButtons) { button.disabled = !!installed; button.textContent = installed ? 'Added to this device' : pendingPrompt ? 'Install StoreWitness' : 'Show installation steps'; }
    if (installed && $('mobile-install-status')) $('mobile-install-status').textContent = 'You are using the installed app. Live store status still needs internet.';
  }
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); pendingPrompt = event; syncInstall(); });
  window.addEventListener('appinstalled', () => { pendingPrompt = null; installed = true; syncInstall(); });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', event => { installed = event.matches || navigator.standalone === true; syncInstall(); });
  syncInstall();

  let guideDialog, previousFocus;
  function showGuide() {
    if (!guideDialog) {
      const guide = installGuide(navigator);
      guideDialog = document.createElement('dialog'); guideDialog.className = 'mobile-install-dialog'; guideDialog.setAttribute('aria-labelledby','mobile-guide-title');
      const top = document.createElement('div'); top.className = 'mobile-dialog-top';
      const platform = document.createElement('span'); platform.className = 'mobile-guide-platform'; platform.textContent = guide.platform;
      const close = document.createElement('button'); close.type = 'button'; close.className = 'mobile-dialog-close'; close.textContent = '×'; close.setAttribute('aria-label','Close installation steps'); close.onclick = () => guideDialog.close(); top.append(platform,close);
      const title = document.createElement('h2'); title.id = 'mobile-guide-title'; title.textContent = 'Add StoreWitness to your home screen';
      const list = document.createElement('ol'); for (const text of guide.steps) { const item = document.createElement('li'); item.textContent = text; list.append(item); }
      const note = document.createElement('p'); note.textContent = 'This is a web app. Installation is optional. It does not provide locked-screen alerts, background CCTV monitoring or offline store status.';
      const done = document.createElement('button'); done.type = 'button'; done.className = 'mobile-button'; done.textContent = 'Got it'; done.onclick = () => guideDialog.close();
      guideDialog.append(top,title,list,note,done); document.body.append(guideDialog);
      guideDialog.addEventListener('close', () => previousFocus?.focus());
    }
    previousFocus = document.activeElement; guideDialog.showModal();
  }
  for (const button of installButtons) button.addEventListener('click', async () => {
    if (!pendingPrompt) return showGuide();
    const prompt = pendingPrompt; pendingPrompt = null; button.disabled = true;
    try { await prompt.prompt(); const choice = await prompt.userChoice; if ($('mobile-install-status')) $('mobile-install-status').textContent = choice?.outcome === 'accepted' ? 'Installation requested. Follow your browser to finish.' : 'You can install later or keep using the website.'; }
    catch { showGuide(); }
    finally { syncInstall(); }
  });

  const {canSavePreferences} = await import('./site-policy.mjs');
  function handoffPhone(id) {
    const href = publicPhoneLink(id);
    document.querySelectorAll('a[href="/mobile"],a[href^="/mobile?store="]').forEach(link => { link.href = href; });
  }
  handoffPhone(new URL(location.href).searchParams.get('store'));
  window.addEventListener('storewitness-status', event => { handoffPhone(event.detail?.id); });
  const storage = () => { try { return localStorage; } catch { return null; } };
  function syncBookmark() {
    const allowed = canSavePreferences(), saved = readMobileStore(storage(), allowed);
    if ($('mobile-remember')) { $('mobile-remember').disabled = !allowed; if (!allowed) $('mobile-remember').checked = false; }
    if ($('mobile-remember-note')) $('mobile-remember-note').textContent = allowed ? 'Only the public Store ID is remembered. No status, history or private key is saved.' : 'Optional storage must be accepted in Manage cookies to remember a store. You can still open a public link without saving it.';
    if ($('mobile-saved')) { $('mobile-saved').hidden = !saved; $('mobile-saved').textContent = saved ? 'Saved public store: ' + saved : ''; }
    if ($('mobile-forget')) $('mobile-forget').hidden = !saved;
    if ($('mobile-open-saved')) { $('mobile-open-saved').hidden = !saved; $('mobile-open-saved').href = saved ? '/?store=' + encodeURIComponent(saved) + '&view=customer' : '/?view=customer'; }
    return saved;
  }
  const saved = syncBookmark();
  const supplied = parsePublicStore(new URL(location.href).searchParams.get('store'), location.origin);
  if ($('mobile-store-link')) { $('mobile-store-link').value = supplied || saved || ''; $('mobile-remember').checked = !!saved; $('mobile-open').disabled = false; }
  window.addEventListener('storewitness-privacy-change', syncBookmark);
  window.addEventListener('storage', event => { if ([MOBILE_STORE_KEY,'storewitness-privacy-v1',null].includes(event.key)) syncBookmark(); });
  $('mobile-forget')?.addEventListener('click', () => {
    try { storage()?.removeItem(MOBILE_STORE_KEY); } catch { /* Storage can be blocked. */ }
    $('mobile-remember').checked = false; syncBookmark(); $('mobile-store-message').textContent = 'The remembered store has been removed from this device.';
  });
  $('mobile-store-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const id = parsePublicStore($('mobile-store-link').value, location.origin);
    if (!id) { $('mobile-store-message').textContent = 'Enter a public StoreWitness customer link or a valid Store ID. Private keys and camera addresses are not accepted.'; $('mobile-store-link').focus(); return; }
    if ($('mobile-remember').checked && canSavePreferences()) saveMobileStore(storage(), id, true);
    else { try { storage()?.removeItem(MOBILE_STORE_KEY); } catch { /* Open without saving. */ } }
    location.assign('/?store=' + encodeURIComponent(id) + '&view=customer');
  });

  const offlineBanner = document.createElement('aside'); offlineBanner.className = 'mobile-offline-banner'; offlineBanner.setAttribute('role','status');
  const offlineCopy = document.createElement('p'); offlineCopy.textContent = 'Your device reports no internet connection. Store status needs a fresh online check. Reconnect before relying on it.'; offlineBanner.append(offlineCopy); document.querySelector('header')?.after(offlineBanner);
  const updateConnection = () => { offlineBanner.hidden = navigator.onLine !== false; };
  window.addEventListener('online',updateConnection); window.addEventListener('offline',updateConnection); updateConnection();
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    if ($('mobile-install-status')) $('mobile-install-status').textContent = 'Use the browser installation steps above. This browser does not provide offline app support; live status needs internet.';
    return;
  }
  let refreshRequested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (refreshRequested) location.reload(); });
  try {
    const registration = await navigator.serviceWorker.register('/service-worker.js', {scope:'/', updateViaCache:'none'});
    navigator.serviceWorker.ready.then(() => { if ($('mobile-install-status') && !installed) $('mobile-install-status').textContent = 'Phone app support is ready. Use the install button or browser steps above. Live store status still needs internet.'; }).catch(() => {});
    let updatePanel;
    function showUpdate() {
      if (!registration.waiting || updatePanel) return;
      updatePanel = document.createElement('aside'); updatePanel.className = 'mobile-update'; updatePanel.setAttribute('role','status');
      const copy = document.createElement('p'); copy.textContent = 'A StoreWitness update is ready. Finish any camera setup or owner changes before refreshing.';
      const refresh = document.createElement('button'); refresh.type = 'button'; refresh.className = 'mobile-button'; refresh.textContent = 'Refresh to update'; refresh.onclick = () => { if (!registration.waiting) { location.reload(); return; } refreshRequested = true; refresh.disabled = true; registration.waiting.postMessage({type:'ACTIVATE_UPDATE'}); };
      const later = document.createElement('button'); later.type = 'button'; later.className = 'mobile-secondary'; later.textContent = 'Later'; later.onclick = () => { updatePanel.hidden = true; };
      updatePanel.append(copy,refresh,later); document.querySelector('header')?.after(updatePanel);
    }
    showUpdate();
    registration.addEventListener('updatefound', () => { const worker = registration.installing; worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(); }); });
  } catch { if ($('mobile-install-status')) $('mobile-install-status').textContent = 'Install support could not finish loading. The customer website still works online. Refresh or use the browser menu to try again.'; }
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') bootMobile().catch(() => { const status = document.getElementById('mobile-install-status'); if (status) status.textContent = 'The phone app guide could not finish loading. Refresh, or use the customer website.'; });
