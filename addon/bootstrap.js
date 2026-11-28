/* global Zotero, Services, ChromeUtils, IOUtils, Cc, Ci, APP_SHUTDOWN */
var paneID, chromeHandle, api;
var itemMenuListeners = new Map();
const PREF = 'extensions.zotero-ablesci.';
const LOGIN = 'https://www.ablesci.com/site/login';
const LOGIN_ACTOR = 'AblesciLogin';
function install() {}
function uninstall() {}
async function startup({ id, rootURI }) {
  await Zotero.initializationPromise;
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
  const addon = await AddonManager.getAddonByID(id);
  if (addon) addon.applyBackgroundUpdates = AddonManager.AUTOUPDATE_DISABLE;
  chromeHandle = Cc['@mozilla.org/addons/addon-manager-startup;1'].getService(Ci.amIAddonManagerStartup)
    .registerChrome(Services.io.newURI(rootURI + 'manifest.json'), [['content', 'zotero-ablesci', 'content/']]);
  ChromeUtils.registerWindowActor(LOGIN_ACTOR, {
    child: { esModuleURI: 'chrome://zotero-ablesci/content/login-actor-child.mjs' },
    matches: [LOGIN + '*']
  });
  let contextID = Zotero.Prefs.get(PREF + 'userContextId', true);
  if (!Number.isInteger(contextID) || contextID < 100000) {
    contextID = Zotero.HTTP.newCookieContext().id;
    Zotero.Prefs.set(PREF + 'userContextId', contextID, true);
  }
  api = {
    contextID, windows: new Map(), alive: true,
    state: { phase: 'unchecked', message: '尚未检查登录状态' },
    async update(values) {
      if (!this.alive) return;
      Object.assign(this.state, values, { updatedAt: new Date().toISOString() });
      for (const win of Services.wm.getEnumerator('zotero:pref')) this.render(win.document);
      for (const [key, win] of this.windows) {
        if (win.closed) this.windows.delete(key);
        else win.AblesciTaskUI?.render();
      }
    },
    text(html) {
      return new (Zotero.getMainWindow().DOMParser)().parseFromString(String(html || ''), 'text/html').body.textContent.trim();
    },
    reportLoginError(error) { Zotero.logError(error); },
    openTask(task) {
      const current = this.windows.get(task.id);
      if (current && !current.closed) { current.focus(); return current; }
      const arg = { api: this, taskID: task.id }; arg.wrappedJSObject = arg;
      const win = Services.ww.openWindow(null, 'chrome://zotero-ablesci/content/task-window.xhtml',
        '_blank', 'chrome,dialog=no,resizable,centerscreen,width=740,height=800', arg);
      this.windows.set(task.id, win);
      return win;
    },
    async requestSelectedItem() {
      const win = Zotero.getMainWindow();
      const items = win.ZoteroPane.getSelectedItems();
      if (items.length !== 1 || !items[0].isRegularItem()) {
        Services.prompt.alert(win, 'AbleSci', '请先选中一条文献记录。'); return;
      }
      const item = items[0];
      const doi = this.tasks.constructor.normalizeDOI(item.getField('DOI'));
      if (!/^10\.\d{4,9}\/\S+$/i.test(doi)) {
        Services.prompt.alert(win, 'AbleSci', '该条目没有可用 DOI，请先补充或核对 DOI。'); return;
      }
      const task = await this.tasks.add({ doi, libraryID: item.libraryID, itemKey: item.key });
      this.openTask(task);
      if (['draft', 'lookup-error'].includes(task.phase)) this.tasks.prepare(task).catch(() => {});
    },
    openSettings() { return Zotero.Utilities.Internal.openPreferences('zotero-prefpane-ablesci'); },
    render(doc) {
      const status = doc.getElementById('ablesci-login-status');
      if (status) status.textContent = this.state.message;
      const list = doc.getElementById('ablesci-task-list');
      if (list && this.tasks) {
        list.replaceChildren();
        for (const task of this.tasks.tasks) {
          const row = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
          row.textContent = task.title + ' — ' + this.tasks.label(task);
          row.style.cssText = 'display:block;text-align:left;margin:6px 0;padding:8px;width:100%';
          row.addEventListener('click', () => this.openTask(task)); list.appendChild(row);
        }
        if (!this.tasks.tasks.length) list.textContent = '暂无求助任务';
      }
    },
    openLogin() {
      if (this.loginWindow && !this.loginWindow.closed) { this.loginWindow.focus(); return; }
      const arg = { api:this }; arg.wrappedJSObject = arg;
      this.loginWindow = Services.ww.openWindow(null, 'chrome://zotero-ablesci/content/login-window.xhtml',
        '_blank', 'chrome,dialog=no,resizable,centerscreen,width=420,height=530', arg);
    },
    async startBrowserLogin() {
      const { HiddenBrowser } = ChromeUtils.importESModule('chrome://zotero/content/HiddenBrowser.mjs');
      const browser = new HiddenBrowser({ userContextId: this.contextID });
      try {
        if (!await browser.load(LOGIN, { requireSuccessfulStatus: true })) throw new Error('LOGIN_PAGE_FAILED');
        await browser.waitForDocument();
        const qr = await this.browserLoginCommand(browser, 'showQR');
        if (!qr?.url) throw new Error('QR_FAILED');
        return { browser, url: qr.url, windowID: browser.browsingContext.currentWindowGlobal.innerWindowId };
      }
      catch (e) { browser.destroy(); throw e; }
    },
    browserLoginCommand(browser, name, data) {
      const actor = browser.browsingContext.currentWindowGlobal.getActor(LOGIN_ACTOR);
      return actor.sendQuery(name, data);
    },
    async browserLoginStatus(browser, windowID) {
      try {
        if (windowID && browser.browsingContext.currentWindowGlobal.innerWindowId !== windowID) return 'confirmed';
        return await this.browserLoginCommand(browser, 'status');
      }
      catch (e) {
        const currentURL = browser.currentURI?.spec || '';
        if (currentURL.startsWith('https://www.ablesci.com/') && !currentURL.startsWith(LOGIN)) {
          return 'confirmed';
        }
        throw e;
      }
    },
    loginRequest(path, responseType = 'json') {
      const url = new (Zotero.getMainWindow().URL)(path, 'https://www.ablesci.com');
      if (url.protocol !== 'https:') return Promise.reject(new Error('INVALID_LOGIN_URL'));
      return new Promise((resolve, reject) => {
        const xhr = new (Zotero.getMainWindow().XMLHttpRequest)();
        xhr.open('GET', url.href, true);
        if (xhr.setOriginAttributes) xhr.setOriginAttributes({ userContextId:this.contextID });
        xhr.responseType = responseType; xhr.timeout = 20000;
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(xhr) : reject(new Error('LOGIN_REQUEST_FAILED'));
        xhr.onerror = xhr.ontimeout = () => reject(new Error('LOGIN_REQUEST_FAILED'));
        xhr.send();
      });
    },
    async checkSession() {
      if (this.checking) return this.checking;
      const check = (async () => {
        try {
          await this.tasks.document('/my/assist-my');
          await this.update({ phase: 'authenticated', message: 'AbleSci 已登录', backgroundSessionVerified: true });
          return true;
        }
        catch (e) {
          await this.update({ phase: e.message === 'NEEDS_LOGIN' ? 'signed-out' : 'error',
            message: e.message === 'NEEDS_LOGIN' ? '请先登录 AbleSci 账号' : '暂时无法检查登录状态，请重试', backgroundSessionVerified: false });
          return false;
        }
      })();
      this.checking = check;
      try { return await check; }
      finally { if (this.checking === check) this.checking = null; }
    },
    async logout() {
      if (this.loginWindow && !this.loginWindow.closed) this.loginWindow.close();
      Services.cookies.removeCookiesWithOriginAttributes(JSON.stringify({ userContextId: this.contextID }));
      await this.update({ phase: 'signed-out', message: '本插件登录会话已清除', backgroundSessionVerified: false });
    }
  };
  Zotero.AblesciLogin = api;
  const main = Zotero.getMainWindow();
  const scope = { Zotero, IOUtils, URL: main.URL, URLSearchParams: main.URLSearchParams, TextDecoder: main.TextDecoder };
  Services.scriptloader.loadSubScript(rootURI + 'content/tasks.js', scope);
  api.tasks = new scope.AblesciTasks(api);
  await api.tasks.init();
  paneID = await Zotero.PreferencePanes.register({ pluginID: id, id: 'zotero-prefpane-ablesci', label: 'AbleSci', src: rootURI + 'content/preferences.xhtml' });
  for (const win of Zotero.getMainWindows()) onMainWindowLoad({ window: win });
  await api.checkSession();
  api.tasks.start();
}
function onMainWindowLoad({ window }) {
  const popup = window.document.getElementById('zotero-itemmenu');
  if (popup && !window.document.getElementById('ablesci-request-menu')) {
    const item = window.document.createXULElement('menuitem'); item.id = 'ablesci-request-menu';
    item.setAttribute('label', 'AbleSci：文献求助…');
    item.addEventListener('command', () => api.requestSelectedItem().catch(() => Services.prompt.alert(window, 'AbleSci', '无法打开求助任务，请重试。')));
    popup.appendChild(item);
    const listener = () => { const items = window.ZoteroPane.getSelectedItems(); item.disabled = items.length !== 1 || !items[0].isRegularItem(); };
    popup.addEventListener('popupshowing', listener); itemMenuListeners.set(window, listener);
  }
  const tools = window.document.getElementById('menu_ToolsPopup');
  if (tools && !window.document.getElementById('ablesci-settings-menu')) {
    const item = window.document.createXULElement('menuitem'); item.id = 'ablesci-settings-menu';
    item.setAttribute('label', 'AbleSci：账号与求助任务'); item.addEventListener('command', () => api.openSettings()); tools.appendChild(item);
  }
}
function onMainWindowUnload({ window }) {
  const popup = window.document.getElementById('zotero-itemmenu');
  if (itemMenuListeners.has(window)) popup?.removeEventListener('popupshowing', itemMenuListeners.get(window));
  itemMenuListeners.delete(window);
  for (const id of ['ablesci-request-menu', 'ablesci-settings-menu']) window.document.getElementById(id)?.remove();
}
function shutdown(_data, reason) {
  api?.tasks?.stop();
  if (reason === APP_SHUTDOWN) return;
  if (api) {
    api.alive = false;
    if (api.loginTimer) Zotero.getMainWindow()?.clearInterval(api.loginTimer);
    if (api.loginWindow && !api.loginWindow.closed) api.loginWindow.close();
    for (const win of api.windows.values()) if (!win.closed) win.close();
  }
  ChromeUtils.unregisterWindowActor(LOGIN_ACTOR);
  for (const win of Zotero.getMainWindows()) onMainWindowUnload({ window: win });
  if (paneID) Zotero.PreferencePanes.unregister(paneID);
  chromeHandle?.destruct(); delete Zotero.AblesciLogin;
}
