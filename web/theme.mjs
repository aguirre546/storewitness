/** Appearance and release notes. Only explicit display choices are stored. */
const APPEARANCE_KEY = 'storewitness-appearance-v1';
const RELEASE_KEY = 'storewitness-release-dismissed-v1';
const RELEASE = '2026-12-06-phone-setup';
const modes = ['system', 'light', 'dark'];
const root = document.documentElement;
const media = window.matchMedia?.('(prefers-color-scheme: dark)');
function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
function write(key, value) { try { localStorage.setItem(key, value); } catch { /* Session still works. */ } }
let choice = modes.includes(read(APPEARANCE_KEY)) ? read(APPEARANCE_KEY) : 'system';

function applyAppearance() {
  const theme = choice === 'system' ? (media?.matches ? 'dark' : 'light') : choice;
  root.dataset.theme = theme;
  root.dataset.appearance = choice;
  root.style.colorScheme = theme;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = theme === 'dark' ? '#0a1522' : '#f5f8fc';
}
applyAppearance();
media?.addEventListener?.('change', () => { if (choice === 'system') applyAppearance(); });

const header = document.querySelector('body > header');
const tools = document.createElement('div');
tools.className = 'appearance-tools';
const appearanceLabel = document.createElement('label');
appearanceLabel.className = 'appearance-label';
appearanceLabel.htmlFor = 'site-appearance';
appearanceLabel.textContent = 'Appearance';
const select = document.createElement('select');
select.id = 'site-appearance';
select.setAttribute('aria-label', 'Appearance');
for (const [value, text] of [['system', 'System theme'], ['light', 'Light theme'], ['dark', 'Dark theme']]) {
  const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option);
}
select.value = choice;
select.addEventListener('change', () => { choice = select.value; applyAppearance(); write(APPEARANCE_KEY, choice); });
const newsButton = document.createElement('button');
newsButton.type = 'button';
newsButton.className = 'release-open';
newsButton.textContent = 'What’s new';
newsButton.setAttribute('aria-haspopup', 'dialog');
newsButton.setAttribute('aria-controls', 'site-release-dialog');
tools.append(appearanceLabel, select, newsButton);
if (header) header.append(tools); else document.body.prepend(tools);

const banner = document.createElement('aside');
banner.className = 'release-banner';
banner.setAttribute('aria-label', 'StoreWitness update');
const bannerText = document.createElement('p');
const bannerTitle = document.createElement('strong'); bannerTitle.textContent = 'Easier camera setup. StoreWitness on your phone.';
const bannerCopy = document.createElement('span'); bannerCopy.textContent = 'A guided Windows setup, Android and iPhone installation, and clearer live-status checks.';
bannerText.append(bannerTitle, bannerCopy);
const bannerOpen = document.createElement('button'); bannerOpen.type = 'button'; bannerOpen.className = 'release-details'; bannerOpen.textContent = 'See what changed';
const dismiss = document.createElement('button'); dismiss.type = 'button'; dismiss.className = 'release-dismiss'; dismiss.textContent = '×'; dismiss.setAttribute('aria-label', 'Dismiss update announcement');
banner.append(bannerText, bannerOpen, dismiss);
banner.hidden = read(RELEASE_KEY) === RELEASE;
if (header) header.after(banner); else tools.after(banner);
function dismissBanner() { banner.hidden = true; write(RELEASE_KEY, RELEASE); }
dismiss.addEventListener('click', () => { dismissBanner(); newsButton.focus(); });

const dialog = document.createElement('dialog');
dialog.id = 'site-release-dialog';
dialog.className = 'release-dialog';
dialog.setAttribute('aria-labelledby', 'site-release-title');
dialog.setAttribute('aria-describedby', 'site-release-intro');
// Static trusted copy. No server content or camera information enters this panel.
dialog.innerHTML = `<div class="release-dialog-top"><p class="release-kicker">STOREWITNESS / PRODUCT UPDATE</p><button type="button" class="release-close" aria-label="Close what’s new">×</button></div>
  <p class="release-date">6 December 2026</p><h2 id="site-release-title">Your store. Easier to connect.</h2>
  <p id="site-release-intro">New setup and phone features, with repairs from the latest audit.</p>
  <ul class="release-list">
    <li><span aria-hidden="true">01</span><div><h3>Install StoreWitness on your phone</h3><p>Open Phone app for Android and iPhone instructions. Paste a public store link or Store ID. You can choose to remember that public ID after accepting optional storage; no private key is saved.</p></div></li>
    <li><span aria-hidden="true">02</span><div><h3>A guided Windows camera setup</h3><p>Version 2026.12.06 guides you through the store connection, camera choice and local test. Advanced sign-area and hours settings stay available. Monitoring unlocks after a completed test.</p></div></li>
    <li><span aria-hidden="true">03</span><div><h3>Old status cannot look current</h3><p>Offline help does not cache store status. Expired readings become Unavailable even while a request stalls. Returning to the app checks fresh status before displaying it.</p></div></li>
    <li><span aria-hidden="true">04</span><div><h3>Navigation and setup repairs</h3><p>Back and Forward keep the store page matched to its URL. Setup buttons stay locked during pending actions. A failed encrypted settings save keeps the previous store connected.</p></div></li>
  </ul>
  <p class="release-limit"><strong>A clear sign still matters.</strong> A 10-metre reading range needs a real camera test. Sign size, lens, focus and lighting affect the result. Darkness or an empty view alone does not mean closed.</p>
  <div class="release-dialog-actions"><button type="button" class="release-done">Got it</button><a href="/mobile">Get the phone app</a><a href="/establishment">Set up the CCTV connector</a></div>`;
document.body.append(dialog);
let returnFocus = null;
function openNews(event) {
  returnFocus = event?.currentTarget ?? document.activeElement;
  if (dialog.open) return;
  dialog.showModal();
  dialog.querySelector('.release-close').focus();
}
function closeNews() { dialog.close(); }
newsButton.addEventListener('click', openNews);
bannerOpen.addEventListener('click', openNews);
dialog.querySelector('.release-close').addEventListener('click', closeNews);
dialog.querySelector('.release-done').addEventListener('click', () => { dismissBanner(); closeNews(); });
dialog.addEventListener('close', () => {
  const target = returnFocus?.isConnected && !returnFocus.closest('[hidden]') ? returnFocus : newsButton;
  target.focus();
});
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeNews();
});
window.addEventListener('storage', event => {
  if (event.key === APPEARANCE_KEY || event.key === null) {
    const saved = read(APPEARANCE_KEY); choice = modes.includes(saved) ? saved : 'system'; select.value = choice; applyAppearance();
  }
  if (event.key === RELEASE_KEY || event.key === null) banner.hidden = read(RELEASE_KEY) === RELEASE;
});
