/* global Zotero, Services, ChromeUtils, IOUtils, Cc, Ci, APP_SHUTDOWN */
var paneID, chromeHandle, api;
var itemMenuListeners = new Map();
const PREF = 'extensions.zotero-ablesci.';
const LOGIN = 'https://www.ablesci.com/site/login';
const LOGIN_ACTOR = 'AblesciLogin';
const LIBRARY_ACTOR = 'AblesciLibraryLogin';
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
  ChromeUtils.registerWindowActor(LIBRARY_ACTOR, {
    child: { esModuleURI: 'chrome://zotero-ablesci/content/library-login-actor-child.mjs' },
    matches: ['https://lib.plagh.cn/*']
  });
  let contextID = Zotero.Prefs.get(PREF + 'userContextId', true);
  if (!Number.isInteger(contextID) || contextID < 100000) {
    contextID = Zotero.HTTP.newCookieContext().id;
    Zotero.Prefs.set(PREF + 'userContextId', contextID, true);
  }
  let libraryContextID = Zotero.Prefs.get(PREF + 'libraryContextId', true);
  if (!Number.isInteger(libraryContextID) || libraryContextID < 100000 || libraryContextID === contextID) {
    libraryContextID = Zotero.HTTP.newCookieContext().id;
    Zotero.Prefs.set(PREF + 'libraryContextId', libraryContextID, true);
  }
  api = {
    contextID, libraryContextID, windows: new Map(), libraryJobs: new Map(), alive: true,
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
    async requestSelectedLibraryItem() {
      const win = Zotero.getMainWindow();
      const items = win.ZoteroPane.getSelectedItems();
      if (items.length !== 1 || !items[0].isRegularItem()) {
        Services.prompt.alert(win, '301 图书馆', '请先选中一条文献记录。'); return;
      }
      const jobKey = items[0].libraryID + ':' + items[0].key;
      const running = this.libraryJobs.get(jobKey);
      if (running) { if (!running.window.closed) running.window.focus(); return; }
      const progress = this.openLibraryProgress(items[0]);
      this.libraryJobs.set(jobKey, progress);
      const menu = win.document.getElementById('ablesci-library-menu');
      if (menu) menu.setAttribute('label', '301 图书馆：正在获取 PDF…');
      try {
        const attachment = await this.library.fetchAndAttach(items[0], progress.update);
        progress.finish('PDF 已添加到 Zotero', attachment.getField('title'));
      }
      catch (error) {
        if (error.message === 'LOGIN_CANCELLED' || error.message === 'VERIFICATION_CANCELLED') {
          progress.close();
        }
        else {
          Zotero.logError(error);
          const messages = {
            MISSING_DOI:'该条目没有可用 DOI，请先补充或核对 DOI。',
            UNSUPPORTED_PUBLISHER:'该 DOI 未解析到目前支持的图书馆期刊平台。',
            ALREADY_DOWNLOADING:'该条目正在下载中。',
            DOI_RESOLUTION_FAILED:'暂时无法把 DOI 定位到出版社文章。',
            ELSEVIER_PII_MISSING:'已定位到 Elsevier，但未找到文章编号。',
            ARTICLE_ACCESS_FAILED:'无法打开出版社文章页，请稍后重试。',
            PROVIDER_ENTRY_FAILED:'无法进入图书馆的出版社数据库入口；请重试，或在图书馆网页中确认该数据库可访问。',
            LIBRARY_SESSION_EXPIRED:'图书馆登录会话已失效，请重试登录。',
            LIBRARY_UNREACHABLE:'无法连接图书馆网站，请检查网络或 VPN 后重试。',
            LIBRARY_LOGIN_PAGE_FAILED:'无法打开图书馆登录页，请检查网络后重试。',
            LIBRARY_LOGIN_TIMEOUT:'图书馆登录请求超时，请稍后重试。',
            LIBRARY_LOGIN_CONFLICT:'图书馆账号已在其他设备登录。请先在图书馆网页完成“继续访问”，然后重试。',
            LIBRARY_CAPTCHA_REQUIRED:'图书馆登录需要验证码。请先在浏览器中登录图书馆，再重试。',
            MISSING_CREDENTIALS:'未输入图书馆账号或密码。',
            DOI_PUBLISHER_MISMATCH:'DOI 没有指向支持的出版社。',
            UNSUPPORTED_NATURE_DOI:'该 Nature DOI 格式无法直接定位文章。',
            UNTRUSTED_LIBRARY_URL:'图书馆返回了不受信任的地址，已停止。',
            UNTRUSTED_FINAL_URL:'请求被重定向到不受信任的地址，已停止。',
            UNTRUSTED_PDF_URL:'出版社返回了不受信任的 PDF 地址，已停止。',
            PARENT_DOI_MISMATCH:'条目 DOI 已更改，未添加附件。',
            ARTICLE_DOI_MISMATCH:'出版社页面的 DOI 与选中条目不一致，已停止下载。',
            PDF_ACCESS_FAILED:'已找到文章，但 PDF 请求失败，请稍后重试。',
            PDF_FORBIDDEN:'出版社拒绝了 PDF 请求；请确认验证已完成，以及图书馆是否订阅该文章。',
            PDF_TIMEOUT:'PDF 下载超时。请稍后重试，或在图书馆网页中检查这篇文章。',
            PDF_CONNECTION_FAILED:'PDF 下载连接中断，已重试；请检查网络后重试。',
            PDF_LINK_MISSING:'文章页没有提供可识别的 PDF 链接。',
            INVALID_LIBRARY_PDF:'下载响应不是有效 PDF，未添加附件。',
            INCOMPLETE_LIBRARY_PDF:'PDF 数据不完整，未添加附件。请重新尝试下载。',
            LIBRARY_LOGIN_FAILED:'图书馆登录失败，请检查账号或重试。'
          };
          const detail = error.status ? `（HTTP ${error.status}）` : '';
          const networkError = /NS_ERROR|NetworkError|Failed to fetch|timed out/i.test(String(error.message || ''));
          const message = (messages[error.message] || (networkError ? messages.LIBRARY_UNREACHABLE : '获取 PDF 失败：' + error.message)) + detail;
          if (progress.window.closed) Services.prompt.alert(win, '301 图书馆', message);
          else progress.fail(message);
        }
      }
      finally {
        this.libraryJobs.delete(jobKey);
        if (menu) menu.setAttribute('label', '301 图书馆：通过 DOI 获取 PDF…');
      }
    },
    openLibraryProgress(item) {
      const arg = {
        title: item.getField('title') || item.getField('DOI') || '文献',
        startedAt: Date.now(),
        state: { step: 0, status: '正在检查 DOI…', detail: '', done: false, error: false }
      };
      arg.wrappedJSObject = arg;
      const window = Services.ww.openWindow(null,
        'chrome://zotero-ablesci/content/library-progress-window.xhtml', '_blank',
        'chrome,dialog=no,resizable,centerscreen,width=480,height=470', arg);
      const render = () => { if (!window.closed) window.AblesciLibraryProgress?.render(); };
      return {
        window,
        update(step, status, detail = '') {
          Object.assign(arg.state, { step, status, detail }); render();
        },
        finish(status, detail = '') {
          Object.assign(arg.state, { step: 7, status, detail, done: true, error: false }); render();
          if (!window.closed) window.setTimeout(() => { if (!window.closed) window.close(); }, 8000);
        },
        fail(detail) {
          Object.assign(arg.state, { status: '获取 PDF 失败', detail, done: true, error: true }); render();
        },
        close() { if (!window.closed) window.close(); }
      };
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
  const scope = { Zotero, Services, ChromeUtils, IOUtils, Cc, Ci, URL: main.URL, URLSearchParams: main.URLSearchParams, TextDecoder: main.TextDecoder };
  Services.scriptloader.loadSubScript(rootURI + 'content/tasks.js', scope);
  api.tasks = new scope.AblesciTasks(api);
  Services.scriptloader.loadSubScript(rootURI + 'content/library.js', scope);
  api.library = new scope.LibraryPDF(api, libraryContextID);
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
    const libraryItem = window.document.createXULElement('menuitem'); libraryItem.id = 'ablesci-library-menu';
    libraryItem.setAttribute('label', '301 图书馆：通过 DOI 获取 PDF…');
    libraryItem.addEventListener('command', () => api.requestSelectedLibraryItem().catch(error => Zotero.logError(error)));
    popup.appendChild(libraryItem);
    const listener = () => {
      const items = window.ZoteroPane.getSelectedItems();
      const disabled = items.length !== 1 || !items[0].isRegularItem();
      item.disabled = disabled; libraryItem.disabled = disabled;
    };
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
  for (const id of ['ablesci-request-menu', 'ablesci-library-menu', 'ablesci-settings-menu']) window.document.getElementById(id)?.remove();
}
function shutdown(_data, reason) {
  api?.tasks?.stop();
  api?.library?.stop();
  if (reason === APP_SHUTDOWN) return;
  if (api) {
    api.alive = false;
    if (api.loginTimer) Zotero.getMainWindow()?.clearInterval(api.loginTimer);
    if (api.loginWindow && !api.loginWindow.closed) api.loginWindow.close();
    for (const job of api.libraryJobs.values()) job.close();
    for (const win of api.windows.values()) if (!win.closed) win.close();
  }
  ChromeUtils.unregisterWindowActor(LOGIN_ACTOR);
  ChromeUtils.unregisterWindowActor(LIBRARY_ACTOR);
  for (const win of Zotero.getMainWindows()) onMainWindowUnload({ window: win });
  if (paneID) Zotero.PreferencePanes.unregister(paneID);
  chromeHandle?.destruct(); delete Zotero.AblesciLogin;
}
