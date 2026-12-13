/* 301 Hospital Library access with a separate cookie context. */
var LibraryPDF = class {
  static ORIGIN = 'https://lib.plagh.cn';
  static LOGIN_REALM = 'Zotero AbleSci 301 Library';
  static PORTAL = '/s/26/137/16/172/G.http/newjiansuo/index.php';
  static PROXIES = {
    nature: '/s/com/nature/www/G.https',
    elsevier: '/s/com/sciencedirect/www/G.https',
    cell: '/s/com/cell/www/G.https',
    science: '/s/org/science/www/G.https',
    wiley: '/s/com/wiley/onlinelibrary/G.https',
    nejm: '/s/org/nejm/www/G.https',
    nejmevidence: '/s/org/nejm/evidence/G.https',
    nejmcatalyst: '/s/org/nejm/catalyst/G.https',
    nejmwatch: '/s/org/jwatch/www/G.https',
    lww: '/s/com/lww/journals/G.https',
    proquest: '/s/com/proquest/www/G.https',
    jama: '/s/com/jamanetwork/G.https',
    bmj: '/s/com/bmj/www/G.https',
    aha: '/s/org/ahajournals/www/G.https',
    springer: '/s/com/springer/link/G.https',
    annual: '/s/org/annualreviews/www/G.https',
    taylor: '/s/com/tandfonline/www/G.https',
    acs: '/s/org/acs/pubs/G.https',
    asm: '/s/org/asm/journals/G.https',
    rsna: '/s/org/rsna/pubs/G.https',
    acp: '/s/org/acpjournals/www/G.https',
    ieee: '/s/org/ieee/ieeexplore/G.https',
    acm: '/s/org/acm/dl/G.https',
    karger: '/s/com/karger/www/G.https',
    jns: '/s/org/thejns/G.https',
    ajnr: '/s/org/ajnr/www/G.https',
    healthaffairs: '/s/org/healthaffairs/www/G.https',
    ajtmh: '/s/org/ajtmh/www/G.https',
    cochrane: '/s/com/cochranelibrary/www/G.https',
    genetics: '/s/com/oup/academic/G.https',
    bioscience: '/s/com/oup/academic/G.https',
    ajhp: '/s/com/oup/academic/G.https'
  };
  static HOSTS = {
    nature:'www.nature.com', elsevier:'www.sciencedirect.com', cell:'www.cell.com', science:'www.science.org',
    wiley:'onlinelibrary.wiley.com', nejm:'www.nejm.org', nejmevidence:'evidence.nejm.org',
    nejmcatalyst:'catalyst.nejm.org', nejmwatch:'www.jwatch.org', lww:'journals.lww.com',
    proquest:'www.proquest.com', jama:'jamanetwork.com', bmj:'www.bmj.com',
    aha:'www.ahajournals.org', springer:'link.springer.com', annual:'www.annualreviews.org',
    taylor:'www.tandfonline.com', acs:'pubs.acs.org', asm:'journals.asm.org', rsna:'pubs.rsna.org',
    acp:'www.acpjournals.org', ieee:'ieeexplore.ieee.org', acm:'dl.acm.org', karger:'www.karger.com',
    jns:'thejns.org', ajnr:'www.ajnr.org', healthaffairs:'www.healthaffairs.org', ajtmh:'www.ajtmh.org',
    cochrane:'www.cochranelibrary.com', genetics:'academic.oup.com', bioscience:'academic.oup.com', ajhp:'academic.oup.com'
  };
  static ENTRIES = {
    nature: 'nature301.php',
    elsevier: 'sd301.php',
    cell:'cell301.php', science:'science301.php', wiley: 'wiley301.php', nejm:'nejm301.php',
    nejmevidence:'nejmevidence2024.php', nejmcatalyst:'nejmca301.php', nejmwatch:'nejmwatch301.php',
    lww:'lww301.php', proquest:'proquest301.php',
    jama:'jama301.php', bmj:'bmj301.php', aha:'301cir.php', springer:'spring301.php',
    annual:'annual301.php', taylor:'taylor301.php', acs:'acs301.php', asm:'asm301.php',
    rsna:'rsna.php', acp:'301acpjournals.php', ieee:'iel2025.php', acm:'301acm.php',
    karger:'karger301.php', jns:'jns301.php', ajnr:'301ajnr.php', healthaffairs:'301healthaffairs.php',
    ajtmh:'301ajtmh.php', cochrane:'301cochrane.php', genetics:'301genetics.php',
    bioscience:'bioscience_nstl.php', ajhp:'301ajhp.php'
  };
  static ENTRY_ALIASES = {
    bmj: ['/s/com/bmj/journals/G.https', '/s/com/bmj/journals/G.http'],
    wiley: ['/s/com/wiley/interscience/G.http', '/s/com/wiley/interscience/G.https'],
    lww: ['/s/com/ovid/ovidsp/G.http', '/s/com/ovid/ovidsp/G.https', '/s/com/ovid/www/G.https'],
    proquest: ['/s/com/proquest/search/G.http', '/s/com/proquest/search/G.https']
  };

  constructor(api, contextID) {
    this.api = api;
    this.contextID = contextID;
    this.busy = new Set();
    this.verificationWindow = null;
  }

  static provider(doi) {
    if (/^10\.1038\//.test(doi)) return 'nature';
    if (/^10\.1016\/j\.cell\./.test(doi)) return 'cell';
    if (/^10\.1016\//.test(doi)) return 'elsevier';
    if (/^10\.1126\/(?:science|sciadv)\./.test(doi)) return 'science';
    if (/^10\.(?:1002|1111)\//.test(doi)) return 'wiley';
    return null;
  }

  static doiPath(doi) {
    return doi.split('/').map(encodeURIComponent).join('/');
  }

  static proxied(provider, value) {
    const source = new URL(value);
    if (source.protocol !== 'https:' || source.hostname !== LibraryPDF.HOSTS[provider] || source.username || source.password || source.port) {
      throw new Error('UNTRUSTED_PDF_URL');
    }
    return LibraryPDF.ORIGIN + LibraryPDF.PROXIES[provider] + source.pathname + source.search;
  }

  async request(method, url, options = {}) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'lib.plagh.cn' || parsed.username || parsed.password || parsed.port) {
      throw new Error('UNTRUSTED_LIBRARY_URL');
    }
    return Zotero.HTTP.request(method, parsed.href, {
      userContextId: this.contextID, timeout: options.timeout || 60000,
      errorDelayMax: 0, successCodes: false, logBodyLength: 0,
      ...options
    });
  }

  static finalURL(xhr) {
    return xhr.responseURL || xhr.channel?.URI?.spec || '';
  }

  static isLogin(xhr) {
    return /\/assets\/theme-[^/]+\/login\.html(?:[?#]|$)|\/login(?:[?#]|$)/.test(LibraryPDF.finalURL(xhr));
  }

  static isLoginURL(value) {
    try {
      const url = new URL(value);
      return /\/assets\/theme-[^/]+\/login\.html$/.test(url.pathname) || /\/login$/.test(url.pathname);
    }
    catch (_) { return false; }
  }

  static isChallenge(xhr) {
    let body = xhr.response?.body?.textContent || '';
    if (!body) {
      try { body = xhr.responseText || ''; } catch (_) { /* Non-text response type. */ }
    }
    return /are you a robot|captcha challenge|人机验证|验证码/i.test(body);
  }

  async sessionValid() {
    let xhr;
    try {
      xhr = await this.request('GET', LibraryPDF.ORIGIN + LibraryPDF.PORTAL, {
        responseType: 'document', timeout: 15000
      });
    }
    catch (error) {
      if (/NS_ERROR|NetworkError|Failed to fetch|timed out/i.test(String(error?.message))) {
        throw new Error('LIBRARY_UNREACHABLE');
      }
      throw error;
    }
    if (xhr.status !== 200) return false;
    try {
      const final = new URL(LibraryPDF.finalURL(xhr));
      return final.origin === LibraryPDF.ORIGIN && !LibraryPDF.isLogin(xhr);
    }
    catch (_) { return false; }
  }

  async waitForSession() {
    const win = Zotero.getMainWindow();
    let lastError = null;
    for (let i = 0; i < 2; i++) {
      try {
        if (await this.sessionValid()) return true;
      }
      catch (error) { lastError = error; }
      if (i < 1) await new Promise(resolve => win.setTimeout(resolve, 500));
    }
    if (lastError) throw lastError;
    return false;
  }

  async savedLogin() {
    await Services.logins.initializationPromise;
    const entries = await Services.logins.searchLoginsAsync({
      origin: LibraryPDF.ORIGIN, httpRealm: LibraryPDF.LOGIN_REALM
    });
    return entries.find(entry => /^[a-f0-9]{32}$/i.test(entry.password) && entry.username) || null;
  }

  async saveLogin(username, hash) {
    const old = await this.savedLogin();
    const entry = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo);
    entry.init(LibraryPDF.ORIGIN, null, LibraryPDF.LOGIN_REALM, username, hash, '', '');
    if (old) await Services.logins.modifyLoginAsync(old, entry);
    else await Services.logins.addLoginAsync(entry);
  }

  async forgetLogin() {
    try {
      const old = await this.savedLogin();
      if (old) await Services.logins.removeLoginAsync(old);
    }
    finally { this.logout(); }
  }

  async login(forcePrompt = false, onProgress = () => {}) {
    onProgress(1, '正在检查图书馆会话…', '正在连接图书馆。');
    if (await this.sessionValid()) return;
    let saved = null;
    try { if (!forcePrompt) saved = await this.savedLogin(); }
    catch (error) { Zotero.logError(error); }
    let username = saved?.username || '';
    let hash = saved?.password || '';
    let remember = false;
    if (!saved) {
      onProgress(1, '请输入图书馆账号…', '请在登录窗口输入账号和密码。');
      const user = { value: '' }, password = { value: '' }, check = { value: true };
      const accepted = Services.prompt.promptUsernameAndPassword(Zotero.getMainWindow(), '301 图书馆登录',
        '请输入图书馆账号。勾选后会在 Zotero 密码管理器中保存登录凭据，以便会话过期时自动重新登录。',
        user, password, '记住账号并自动重新登录', check);
      if (!accepted) throw new Error('LOGIN_CANCELLED');
      username = user.value.trim();
      if (!username || !password.value) throw new Error('MISSING_CREDENTIALS');
      hash = Zotero.Utilities.Internal.md5(password.value);
      password.value = '';
      remember = check.value;
    }
    const { HiddenBrowser } = ChromeUtils.importESModule('chrome://zotero/content/HiddenBrowser.mjs');
    const browser = new HiddenBrowser({ userContextId: this.contextID });
    const win = Zotero.getMainWindow();
    let result;
    try {
      onProgress(1, '正在打开图书馆登录页…');
      let loaded = false;
      try {
        loaded = await browser.load(LibraryPDF.ORIGIN + '/assets/theme-1.2/login.html', { requireSuccessfulStatus: true });
      }
      catch (error) {
        Zotero.debug('301 library login page failed: ' + error.message, 2);
        throw new Error('LIBRARY_LOGIN_PAGE_FAILED');
      }
      if (!loaded) throw new Error('LIBRARY_LOGIN_PAGE_FAILED');
      let documentTimer;
      try {
        await Promise.race([
          browser.waitForDocument({ allowInteractiveAfter: 500 }),
          new Promise((_, reject) => { documentTimer = win.setTimeout(() => reject(new Error('LIBRARY_LOGIN_PAGE_FAILED')), 12000); })
        ]);
      }
      finally { win.clearTimeout(documentTimer); }
      const actor = browser.browsingContext.currentWindowGlobal.getActor('AblesciLibraryLogin');
      onProgress(1, '正在登录图书馆…', '如账号在其他设备登录，将自动继续访问。');
      let timer;
      try {
        result = await Promise.race([
          actor.sendQuery('login', { username, passwordHash: hash }),
          new Promise((_, reject) => { timer = win.setTimeout(() => reject(new Error('LIBRARY_LOGIN_TIMEOUT')), 45000); })
        ]);
      }
      finally { win.clearTimeout(timer); }
    }
    catch (error) {
      if (['LIBRARY_LOGIN_PAGE_FAILED', 'LIBRARY_LOGIN_TIMEOUT', 'LOGIN_CANCELLED', 'MISSING_CREDENTIALS'].includes(error.message)) throw error;
      Zotero.logError(error);
      throw new Error('LIBRARY_LOGIN_FAILED');
    }
    finally { browser.destroy(); }
    if (saved && result?.status === 400 && !['session.deny.online', 'captcha.required'].includes(result.reasonCode)) {
      await this.forgetLogin();
      return this.login(true, onProgress);
    }
    if (result?.status < 200 || result?.status >= 300) {
      if (result?.reasonCode === 'session.deny.online') throw new Error('LIBRARY_LOGIN_CONFLICT');
      if (result?.reasonCode === 'captcha.required') throw new Error('LIBRARY_CAPTCHA_REQUIRED');
      throw new Error('LIBRARY_LOGIN_FAILED');
    }
    onProgress(1, '正在确认登录状态…');
    if (!await this.waitForSession()) throw new Error('LIBRARY_LOGIN_FAILED');
    if (remember) {
      try { await this.saveLogin(username, hash); }
      catch (error) {
        Zotero.logError(error);
        Services.prompt.alert(Zotero.getMainWindow(), '301 图书馆', '已登录，但无法保存账号；下次会话过期时需要重新输入。');
      }
    }
  }

  async elsevierPII(doi) {
    const xhr = await Zotero.HTTP.request('HEAD', 'https://doi.org/' + LibraryPDF.doiPath(doi), {
      followRedirects: false, successCodes: false, timeout: 30000, errorDelayMax: 0
    });
    const location = xhr.getResponseHeader('Location');
    if (!location) throw new Error('DOI_RESOLUTION_FAILED');
    const url = new URL(location);
    if (!['linkinghub.elsevier.com', 'www.sciencedirect.com'].includes(url.hostname) || url.protocol !== 'https:') {
      throw new Error('DOI_PUBLISHER_MISMATCH');
    }
    const pii = url.pathname.match(/\/pii\/(S[0-9A-Z]+)/i)?.[1];
    if (!pii) throw new Error('ELSEVIER_PII_MISSING');
    return pii;
  }

  async resolveProvider(doi) {
    const known = LibraryPDF.provider(doi);
    if (known) return { provider: known, resolved: null };
    const xhr = await Zotero.HTTP.request('HEAD', 'https://doi.org/' + LibraryPDF.doiPath(doi), {
      followRedirects: false, successCodes: false, timeout: 30000, errorDelayMax: 0
    });
    const location = xhr.getResponseHeader('Location');
    if (!location) throw new Error('DOI_RESOLUTION_FAILED');
    const url = new URL(location);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('DOI_PUBLISHER_MISMATCH');
    const oup = url.hostname === 'academic.oup.com' && url.pathname.match(/^\/(genetics|bioscience|ajhp)(?:\/|$)/i)?.[1]?.toLowerCase();
    const provider = oup || (url.hostname === 'academic.oup.com' ? null :
      Object.keys(LibraryPDF.HOSTS).find(key => LibraryPDF.HOSTS[key] === url.hostname));
    if (!provider) throw new Error('UNSUPPORTED_PUBLISHER');
    return { provider, resolved: url.href };
  }

  async articleURL(provider, doi, resolved) {
    if (provider === 'nature') {
      const suffix = doi.slice('10.1038/'.length);
      if (!/^[a-z0-9._-]+$/i.test(suffix)) throw new Error('UNSUPPORTED_NATURE_DOI');
      return LibraryPDF.proxied(provider, 'https://www.nature.com/articles/' + suffix);
    }
    if (provider === 'wiley') {
      return LibraryPDF.proxied(provider, 'https://onlinelibrary.wiley.com/doi/' + LibraryPDF.doiPath(doi));
    }
    if (provider === 'science') return LibraryPDF.proxied(provider, 'https://www.science.org/doi/' + LibraryPDF.doiPath(doi));
    if (provider === 'cell') {
      const pii = await this.elsevierPII(doi);
      const formatted = pii.replace(/^S(\d{4})(\d{4})(\d{2})(\d{5})(\d)$/i, 'S$1-$2($3)$4-$5');
      return LibraryPDF.proxied(provider, 'https://www.cell.com/cell/fulltext/' + formatted);
    }
    if (resolved) return LibraryPDF.proxied(provider, resolved);
    const pii = await this.elsevierPII(doi);
    return LibraryPDF.proxied(provider, 'https://www.sciencedirect.com/science/article/pii/' + pii);
  }

  async enterProvider(provider) {
    const url = LibraryPDF.ORIGIN + LibraryPDF.PORTAL.replace('index.php', 'php/' + LibraryPDF.ENTRIES[provider]);
    const proxyBase = LibraryPDF.ORIGIN + LibraryPDF.PROXIES[provider];
    const { HiddenBrowser } = ChromeUtils.importESModule('chrome://zotero/content/HiddenBrowser.mjs');
    const win = Zotero.getMainWindow();
    const deadline = Date.now() + 45000;
    let browser;
    try {
      browser = new HiddenBrowser({ userContextId: this.contextID });
      if (!await browser.load(url)) throw new Error('PROVIDER_ENTRY_FAILED');
      let firstProviderAt = 0, stableSince = Date.now(), lastPath = '';
      let sawIdentity = false, sawProviderAfterIdentity = false;
      while (Date.now() < deadline) {
        const current = browser.currentURI?.spec || '';
        let path = current;
        try { path = new URL(current).pathname; } catch (_) { /* about:blank */ }
        if (path !== lastPath) {
          lastPath = path;
          stableSince = Date.now();
          if (!/\/idp\//.test(path)) Zotero.debug('301 library entry: ' + path, 4);
        }
        if (LibraryPDF.isLoginURL(current)) throw new Error('LIBRARY_SESSION_EXPIRED');
        if (/\/idp\//.test(path)) {
          sawIdentity = true;
          sawProviderAfterIdentity = false;
        }
        else if ([proxyBase, proxyBase.replace('/G.https', '/G.http'),
          ...(LibraryPDF.ENTRY_ALIASES[provider] || []).map(path => LibraryPDF.ORIGIN + path)]
          .some(prefix => current === prefix || current.startsWith(prefix + '/') || current.startsWith(prefix + '?'))) {
          if (!firstProviderAt) firstProviderAt = Date.now();
          if (sawIdentity) sawProviderAfterIdentity = true;
          const settled = Date.now() - stableSince >= 3000;
          const authSettled = sawIdentity ? sawProviderAfterIdentity : Date.now() - firstProviderAt >= 7000;
          if (settled && authSettled) return;
        }
        await new Promise(resolve => win.setTimeout(resolve, 250));
      }
      throw new Error('PROVIDER_ENTRY_FAILED');
    }
    finally { browser?.destroy(); }
  }

  async page(url, timeout) {
    const xhr = await this.request('GET', url, { responseType: 'document', timeout });
    const final = new URL(LibraryPDF.finalURL(xhr));
    if (final.origin !== LibraryPDF.ORIGIN) throw new Error('UNTRUSTED_FINAL_URL');
    return xhr;
  }

  async verifiedPage(url, timeout, onProgress = () => {}) {
    let xhr = await this.page(url, timeout);
    if (LibraryPDF.isLogin(xhr)) {
      await this.login(false, onProgress);
      xhr = await this.page(url, timeout);
    }
    if (xhr.status === 403 || LibraryPDF.isChallenge(xhr)) {
      onProgress(4, '等待你完成人机验证…', '请在弹出的网页中完成验证，再点击“验证完成，继续下载”。');
      await this.showVerification(url, async () => {
        const check = await this.page(url, timeout);
        return check.status === 200 && !LibraryPDF.isChallenge(check) && !LibraryPDF.isLogin(check);
      });
      xhr = await this.page(url, timeout);
    }
    if (xhr.status !== 200 || LibraryPDF.isLogin(xhr) || LibraryPDF.isChallenge(xhr)) {
      const error = new Error('ARTICLE_ACCESS_FAILED');
      error.status = xhr.status;
      error.url = LibraryPDF.finalURL(xhr);
      throw error;
    }
    return xhr;
  }

  showVerification(url, check) {
    return new Promise((resolve, reject) => {
      if (this.verificationWindow && !this.verificationWindow.closed) this.verificationWindow.close();
      const arg = { url, contextID: this.contextID, check,
        complete: () => { this.verificationWindow = null; resolve(); },
        cancel: () => { this.verificationWindow = null; reject(new Error('VERIFICATION_CANCELLED')); } };
      arg.wrappedJSObject = arg;
      this.verificationWindow = Services.ww.openWindow(null,
        'chrome://zotero-ablesci/content/verification-window.xhtml', '_blank',
        'chrome,dialog=no,resizable,centerscreen,width=1000,height=800', arg);
    });
  }

  static pdfCandidates(doc, provider, doi, articleURL, verifiedDOI = false) {
    const candidates = [];
    if (provider === 'wiley') {
      candidates.push('https://onlinelibrary.wiley.com/doi/pdfdirect/' + LibraryPDF.doiPath(doi));
    }
    if (provider === 'science') candidates.push('https://www.science.org/doi/pdf/' + LibraryPDF.doiPath(doi));
    if (provider === 'cell') candidates.push(LibraryPDF.unproxy(provider, articleURL).replace('/fulltext/', '/pdf/') + '.pdf');
    const meta = doc.querySelector('meta[name="citation_pdf_url"]')?.content;
    if (meta) candidates.push(meta);
    if (!['nature', 'wiley', 'cell', 'elsevier', 'science'].includes(provider)) {
      candidates.push('https://' + LibraryPDF.HOSTS[provider] + '/doi/pdf/' + LibraryPDF.doiPath(doi));
    }
    if (provider === 'elsevier') {
      const link = doc.querySelector('a[href*="/pdfft"],a[href*="/pdf?"]')?.getAttribute('href');
      if (link) candidates.push(link);
      candidates.push(LibraryPDF.unproxy(provider, articleURL).replace(/\?.*$/, '') + '/pdfft?isDTMRedir=true&download=true');
    }
    const publicArticleURL = LibraryPDF.unproxy(provider, articleURL);
    const expectedPII = provider === 'elsevier' ? new URL(publicArticleURL).pathname.match(/\/pii\/(S[0-9A-Z]+)/i)?.[1] : null;
    return [...new Set(candidates.flatMap(value => {
      try {
        const publicURL = value.startsWith(LibraryPDF.ORIGIN)
          ? LibraryPDF.unproxy(provider, value) : new URL(value, publicArticleURL).href;
        return [{ url: LibraryPDF.proxied(provider, publicURL), verifiedMeta: !!meta && value === meta && verifiedDOI }];
      } catch (_) { return []; }
    }).filter(candidate => {
      const url = candidate.url;
      const path = decodeURIComponent(new URL(url).pathname).toLowerCase();
      if (provider === 'nature') return path.endsWith('/' + doi.slice('10.1038/'.length).toLowerCase() + '.pdf');
      if (provider === 'wiley') return path.endsWith('/' + doi.toLowerCase());
      if (provider === 'elsevier') return expectedPII && path.includes('/pii/' + expectedPII.toLowerCase() + '/');
      if (provider === 'cell') return path.includes(new URL(publicArticleURL).pathname.split('/').pop().toLowerCase());
      return path.includes(doi.toLowerCase()) || candidate.verifiedMeta;
    }).map(candidate => candidate.url))];
  }

  static unproxy(provider, value) {
    const url = new URL(value);
    const prefix = LibraryPDF.PROXIES[provider];
    if (url.origin !== LibraryPDF.ORIGIN || !url.pathname.startsWith(prefix + '/')) {
      throw new Error('UNTRUSTED_PDF_URL');
    }
    return 'https://' + LibraryPDF.HOSTS[provider] + url.pathname.slice(prefix.length) + url.search;
  }

  async pdfRequest(url, timeout, onProgress, referer) {
    let cancel;
    let timer;
    let timedOut = false;
    let lastUpdate = 0;
    const timerWindow = Zotero.getMainWindow();
    let rejectDeadline;
    const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
    const resetDeadline = () => {
      timerWindow.clearTimeout(timer);
      timer = timerWindow.setTimeout(() => {
        timedOut = true;
        cancel?.();
        rejectDeadline(new Error('PDF_TIMEOUT'));
      }, timeout);
    };
    resetDeadline();
    const request = this.request('GET', url, {
      responseType: 'arraybuffer', timeout: 0,
      cancellerReceiver: callback => { cancel = callback; },
      requestObserver: xhr => {
        if (referer) {
          try { xhr.channel.setRequestHeader('Referer', referer, false); }
          catch (error) { Zotero.debug('Unable to set PDF referer: ' + error.message, 2); }
        }
        xhr.onprogress = event => {
          resetDeadline();
          const now = Date.now();
          if (now - lastUpdate < 250 && event.loaded !== event.total) return;
          lastUpdate = now;
          const received = (event.loaded / 1048576).toFixed(2);
          const detail = event.lengthComputable && event.total
            ? `已接收 ${received} / ${(event.total / 1048576).toFixed(2)} MB`
            : `已接收 ${received} MB`;
          onProgress(5, '正在下载 PDF…', detail);
        };
      }
    });
    try { return await Promise.race([request, deadline]); }
    catch (error) {
      if (timedOut || error instanceof Zotero.HTTP.TimeoutException) throw new Error('PDF_TIMEOUT');
      throw error;
    }
    finally { timerWindow.clearTimeout(timer); }
  }

  async pdfBytes(url, timeout, onProgress = () => {}, referer) {
    let xhr = await this.pdfRequest(url, timeout, onProgress, referer);
    if (xhr.status === 403) {
      onProgress(5, '正在检查 PDF 访问状态…', '出版社拒绝了下载请求，正在检查是否需要人机验证。');
      const page = await this.page(url, timeout);
      if (page.status === 403 || LibraryPDF.isChallenge(page)) {
        onProgress(5, '等待 PDF 页面的人机验证…', '请在弹出的网页中完成验证，再点击“验证完成，继续下载”。');
        await this.showVerification(url, async () => {
          const check = await this.page(url, timeout);
          return check.status === 200 && !LibraryPDF.isChallenge(check) && !LibraryPDF.isLogin(check);
        });
        xhr = await this.pdfRequest(url, timeout, onProgress, referer);
      }
    }
    if (xhr.status !== 200 || !xhr.response) {
      const error = new Error(xhr.status === 403 ? 'PDF_FORBIDDEN' : !xhr.status ? 'PDF_CONNECTION_FAILED' : 'PDF_ACCESS_FAILED');
      error.status = xhr.status;
      error.url = LibraryPDF.finalURL(xhr);
      throw error;
    }
    const bytes = new Uint8Array(xhr.response);
    if (bytes.length < 1024 || bytes.length > 100 * 1024 * 1024 ||
        String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') throw new Error('INVALID_LIBRARY_PDF');
    const tail = String.fromCharCode(...bytes.slice(Math.max(0, bytes.length - 4096)));
    if (!tail.includes('%%EOF')) throw new Error('INCOMPLETE_LIBRARY_PDF');
    const final = new URL(LibraryPDF.finalURL(xhr));
    if (final.origin !== LibraryPDF.ORIGIN) throw new Error('UNTRUSTED_FINAL_URL');
    return bytes;
  }

  async fetchAndAttach(item, onProgress = () => {}) {
    onProgress(0, '正在检查 DOI…');
    const doi = this.api.tasks.constructor.normalizeDOI(item.getField('DOI'));
    if (!/^10\.\d{4,9}\/\S+$/i.test(doi)) throw new Error('MISSING_DOI');
    const key = item.libraryID + ':' + item.key;
    if (this.busy.has(key)) throw new Error('ALREADY_DOWNLOADING');
    this.busy.add(key);
    let tempPath;
    try {
      onProgress(0, '正在识别出版社…');
      const { provider, resolved } = await this.resolveProvider(doi);
      onProgress(1, '正在登录图书馆…', '已有有效会话时会直接继续。');
      await this.login(false, onProgress);
      onProgress(2, '正在进入出版社数据库…');
      let entryError = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await this.enterProvider(provider);
          entryError = null;
          break;
        }
        catch (error) {
          entryError = error;
          if (error.message === 'LIBRARY_SESSION_EXPIRED') {
            onProgress(1, '图书馆会话已过期，正在重新登录…');
            await this.login(false, onProgress);
            continue;
          }
          if (attempt === 0) {
            await new Promise(resolve => Zotero.getMainWindow().setTimeout(resolve, 1000));
            continue;
          }
        }
      }
      if (entryError) throw entryError;
      onProgress(3, '正在定位出版社文章…', provider === 'elsevier' ? '正在通过 DOI 查找文章编号。' : '');
      const articleURL = await this.articleURL(provider, doi, resolved);
      onProgress(4, '正在打开文章页…', '出版社页面可能需要较长时间加载。');
      const article = await this.verifiedPage(articleURL, provider === 'nature' ? 120000 : 60000, onProgress);
      const actualDOI = article.response.querySelector('meta[name="citation_doi"]')?.content;
      if (actualDOI && this.api.tasks.constructor.normalizeDOI(actualDOI) !== doi) throw new Error('ARTICLE_DOI_MISMATCH');
      const candidates = LibraryPDF.pdfCandidates(article.response, provider, doi, articleURL, !!actualDOI);
      if (!candidates.length) throw new Error('PDF_LINK_MISSING');
      let bytes, lastError;
      for (const [index, candidate] of candidates.entries()) {
        for (let attempt = 0; attempt < 2; attempt++) {
          onProgress(5, '正在获取 PDF…', `正在尝试 PDF 地址 ${index + 1}/${candidates.length}。${attempt ? '连接中断，正在重试。' : ''}`);
          try { bytes = await this.pdfBytes(candidate, provider === 'nature' ? 120000 : 60000, onProgress, LibraryPDF.finalURL(article)); break; }
          catch (error) {
            if (error.message === 'VERIFICATION_CANCELLED') throw error;
            lastError = error;
            if (!['PDF_CONNECTION_FAILED', 'PDF_TIMEOUT', 'INCOMPLETE_LIBRARY_PDF'].includes(error.message)) break;
          }
        }
        if (bytes) break;
      }
      if (!bytes) throw lastError || new Error('PDF_ACCESS_FAILED');
      const current = await Zotero.Items.getByLibraryAndKeyAsync(item.libraryID, item.key);
      if (!current?.isRegularItem() || current.deleted || this.api.tasks.constructor.normalizeDOI(current.getField('DOI')) !== doi) {
        throw new Error('PARENT_DOI_MISMATCH');
      }
      onProgress(6, '正在添加到 Zotero…', '正在校验 PDF 并检查重复附件。');
      const directory = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
      directory.append('zotero-ablesci'); directory.append('downloads');
      await IOUtils.makeDirectory(directory.path, { ignoreExisting: true, permissions: 0o700 });
      const file = directory.clone(); file.append('301-' + Zotero.Utilities.randomString(16) + '.pdf');
      tempPath = file.path;
      await IOUtils.write(tempPath, bytes);
      const hash = await Zotero.Utilities.Internal.md5Async(tempPath);
      for (const id of current.getAttachments()) {
        const attachment = await Zotero.Items.getAsync(id);
        if (attachment.attachmentContentType !== 'application/pdf') continue;
        const path = await attachment.getFilePathAsync();
        if (path && await IOUtils.exists(path) && await Zotero.Utilities.Internal.md5Async(path) === hash) return attachment;
      }
      const attachment = await Zotero.Attachments.importFromFile({
        file: tempPath, parentItemID: current.id, title: '全文（301 图书馆）',
        contentType: 'application/pdf',
        fileBaseName: Zotero.File.getValidFileName(current.getField('title') || doi)
      });
      attachment.setField('url', articleURL);
      await attachment.saveTx();
      return attachment;
    }
    finally {
      if (tempPath) await IOUtils.remove(tempPath, { ignoreAbsent: true });
      this.busy.delete(key);
    }
  }

  stop() {
    if (this.verificationWindow && !this.verificationWindow.closed) this.verificationWindow.close();
  }

  logout() {
    this.stop();
    Services.cookies.removeCookiesWithOriginAttributes(JSON.stringify({ userContextId: this.contextID }));
  }
};
