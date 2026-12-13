const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const scope = { URL, URLSearchParams, Zotero: { HTTP: {} }, Services: {}, ChromeUtils: {}, IOUtils: {},
  Cc: { '@mozilla.org/login-manager/loginInfo;1': { createInstance: () => ({
    init(origin, formActionOrigin, httpRealm, username, password) {
      Object.assign(this, { origin, formActionOrigin, httpRealm, username, password });
    }
  }) } }, Ci: { nsILoginInfo: {} } };
vm.createContext(scope);
vm.runInContext(fs.readFileSync('addon/content/library.js', 'utf8'), scope);
const LibraryPDF = scope.LibraryPDF;

assert.equal(LibraryPDF.provider('10.1038/s41586-021-03819-2'), 'nature');
assert.equal(LibraryPDF.provider('10.1016/j.cell.2024.11.015'), 'cell');
assert.equal(LibraryPDF.provider('10.1016/j.lancet.2024.01.001'), 'elsevier');
assert.equal(LibraryPDF.provider('10.1126/science.aef7772'), 'science');
assert.equal(LibraryPDF.provider('10.1002/anie.201912119'), 'wiley');
assert.equal(LibraryPDF.provider('10.9999/example'), null);

const wileyArticle = 'https://lib.plagh.cn/s/com/wiley/onlinelibrary/G.https/doi/10.1002/anie.201912119';
const wileyDoc = { querySelector: selector => selector.includes('citation_pdf_url')
  ? { content: 'https://onlinelibrary.wiley.com/doi/pdf/10.1002/anie.201912119' } : null };
const candidates = LibraryPDF.pdfCandidates(wileyDoc, 'wiley', '10.1002/anie.201912119', wileyArticle);
assert.equal(candidates[0], 'https://lib.plagh.cn/s/com/wiley/onlinelibrary/G.https/doi/pdfdirect/10.1002/anie.201912119');
assert.equal(candidates[1], 'https://lib.plagh.cn/s/com/wiley/onlinelibrary/G.https/doi/pdf/10.1002/anie.201912119');
const natureArticle = 'https://lib.plagh.cn/s/com/nature/www/G.https/articles/s41586-021-03819-2';
const natureDoc = { querySelector: () => ({ content: 'https://www.nature.com/articles/s41586-021-03819-2.pdf' }) };
assert.deepEqual([...LibraryPDF.pdfCandidates(natureDoc, 'nature', '10.1038/s41586-021-03819-2', natureArticle)],
  ['https://lib.plagh.cn/s/com/nature/www/G.https/articles/s41586-021-03819-2.pdf']);
const scienceArticle = 'https://lib.plagh.cn/s/org/science/www/G.https/doi/10.1126/science.aef7772';
assert.deepEqual([...LibraryPDF.pdfCandidates({ querySelector: () => null }, 'science', '10.1126/science.aef7772', scienceArticle)],
  ['https://lib.plagh.cn/s/org/science/www/G.https/doi/pdf/10.1126/science.aef7772']);
const cellArticle = 'https://lib.plagh.cn/s/com/cell/www/G.https/cell/fulltext/S0092-8674(24)00592-0';
assert.deepEqual([...LibraryPDF.pdfCandidates({ querySelector: () => null }, 'cell', '10.1016/j.cell.2024.05.048', cellArticle)],
  ['https://lib.plagh.cn/s/com/cell/www/G.https/cell/pdf/S0092-8674(24)00592-0.pdf']);
const jamaArticle = 'https://lib.plagh.cn/s/com/jamanetwork/G.https/journals/jama/fullarticle/2823962';
const jamaDoc = { querySelector: () => ({ content: 'https://jamanetwork.com/journals/jama/articlepdf/2823962/paper.pdf' }) };
assert.ok(LibraryPDF.pdfCandidates(jamaDoc, 'jama', '10.1001/jama.2024.13933', jamaArticle, true)
  .some(url => url.endsWith('/articlepdf/2823962/paper.pdf')));
assert.ok(!LibraryPDF.pdfCandidates(jamaDoc, 'jama', '10.1001/jama.2024.13933', jamaArticle, false)
  .some(url => url.endsWith('/articlepdf/2823962/paper.pdf')));
const evilDoc = { querySelector: () => ({ content: 'https://evil.example/paper.pdf' }) };
assert.ok(LibraryPDF.pdfCandidates(evilDoc, 'jama', '10.1001/jama.2024.13933', jamaArticle, true)
  .every(url => !url.includes('evil.example')));
for (const bad of ['https://evil.example/steal.pdf', 'http://onlinelibrary.wiley.com/doi/pdf/10.1002/example',
  'https://onlinelibrary.wiley.com.evil.example/doi/pdf/10.1002/example']) {
  assert.throws(() => LibraryPDF.proxied('wiley', bad), /UNTRUSTED_PDF_URL/);
}

const elsevierArticle = 'https://lib.plagh.cn/s/com/sciencedirect/www/G.https/science/article/pii/S0092867424013321';
const elsevierDoc = { querySelector: selector => selector.includes('citation_pdf_url') ? null
  : { getAttribute: () => '/science/article/pii/S0092867424013321/pdfft?download=true' } };
assert.ok(LibraryPDF.pdfCandidates(elsevierDoc, 'elsevier', '10.1016/j.cell.2024.11.015', elsevierArticle)
  .some(url => url.endsWith('/pdfft?download=true')));

assert.equal(LibraryPDF.isChallenge({ status: 403, response: { body: { textContent: 'Are you a robot? Complete the captcha challenge.' } } }), true);
assert.equal(LibraryPDF.isChallenge({ status: 200, response: { body: { textContent: 'Article page' } } }), false);

scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://linkinghub.elsevier.com/retrieve/pii/S0092867424013321' });
(async () => {
  const library = new LibraryPDF({}, 100001);
  scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://jamanetwork.com/journals/jama/fullarticle/2823962' });
  assert.equal((await library.resolveProvider('10.1001/jama.2024.13933')).provider, 'jama');
  scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://evil.example/doi/10.1001/example' });
  await assert.rejects(library.resolveProvider('10.1001/example'), /UNSUPPORTED_PUBLISHER/);
  scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://academic.oup.com/genetics/article/12/2/99' });
  assert.equal((await library.resolveProvider('10.1093/genetics/iyad001')).provider, 'genetics');
  scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://academic.oup.com/unrelated/article/1/2' });
  await assert.rejects(library.resolveProvider('10.1093/example/abc'), /UNSUPPORTED_PUBLISHER/);
  scope.Zotero.HTTP.request = async () => ({ getResponseHeader: () => 'https://linkinghub.elsevier.com/retrieve/pii/S0092867424013321' });
  assert.equal(await library.elsevierPII('10.1016/j.cell.2024.11.015'), 'S0092867424013321');
  assert.equal(await library.articleURL('cell', '10.1016/j.cell.2024.11.015'),
    'https://lib.plagh.cn/s/com/cell/www/G.https/cell/fulltext/S0092-8674(24)01332-1');
  let sessionChecks = 0;
  library.sessionValid = async () => ++sessionChecks > 1;
  let storedLogin = null;
  scope.Services.logins = {
    initializationPromise: Promise.resolve(),
    searchLoginsAsync: async () => storedLogin ? [storedLogin] : [],
    addLoginAsync: async entry => { storedLogin = entry; },
    modifyLoginAsync: async (_old, entry) => { storedLogin = entry; },
    removeLoginAsync: async () => { storedLogin = null; }
  };
  scope.Services.cookies = { removeCookiesWithOriginAttributes: () => {} };
  scope.Services.prompt = { promptUsernameAndPassword: (_win, _title, _text, user, password) => {
    user.value = 'reader'; password.value = 'secret'; return true;
  } };
  scope.Zotero.getMainWindow = () => ({ setTimeout, clearTimeout });
  scope.Zotero.logError = () => {};
  scope.Zotero.debug = () => {};
  scope.Zotero.Utilities = { Internal: { md5: () => 'a'.repeat(32) } };
  let browserDestroyed = false, actorData, loginPage, readyOptions;
  scope.ChromeUtils.importESModule = () => ({ HiddenBrowser: class {
    browsingContext = { currentWindowGlobal: { getActor: () => ({ sendQuery: async (_name, data) => {
      actorData = data; return { status: 200, forward: '/' };
    } }) } };
    async load(url) { loginPage = url; return true; }
    async waitForDocument(options) { readyOptions = options; }
    destroy() { browserDestroyed = true; }
  } });
  await library.login();
  assert.equal(loginPage, 'https://lib.plagh.cn/assets/theme-1.2/login.html');
  assert.equal(readyOptions.allowInteractiveAfter, 500);
  assert.equal(actorData.username, 'reader');
  assert.equal(actorData.passwordHash, 'a'.repeat(32));
  assert.equal(browserDestroyed, true);
  assert.equal(storedLogin.username, 'reader');
  assert.equal(storedLogin.password, 'a'.repeat(32));
  sessionChecks = 0;
  scope.Services.prompt.promptUsernameAndPassword = () => { throw new Error('Prompted for saved login'); };
  await library.login();
  assert.equal(actorData.username, 'reader');
  await library.forgetLogin();
  assert.equal(storedLogin, null);

  let entryURL;
  scope.Zotero.getMainWindow = () => ({ setTimeout: callback => setTimeout(callback, 1) });
  let testClock = 0;
  scope.Date = class extends Date { static now() { return testClock += 1000; } };
  scope.ChromeUtils.importESModule = () => ({ HiddenBrowser: class {
    currentURI = { spec: LibraryPDF.ORIGIN + LibraryPDF.PROXIES.nature + '/nature/' };
    async load(url) { entryURL = url; return true; }
    destroy() {}
  } });
  await library.enterProvider('nature');
  assert.equal(entryURL, LibraryPDF.ORIGIN + '/s/26/137/16/172/G.http/newjiansuo/php/nature301.php');
  scope.Date = Date;

  scope.JSWindowActorChild = class {};
  vm.runInContext(fs.readFileSync('addon/content/library-login-actor-child.mjs', 'utf8')
    .replace('export class AblesciLibraryLoginChild', 'var AblesciLibraryLoginChild = class'), scope);
  const child = new scope.AblesciLibraryLoginChild();
  const calls = [];
  child.contentWindow = { URLSearchParams, fetch: async (path, options) => {
    calls.push([path, options]);
    const data = path === '/pass/login' && options.method === 'POST'
      ? { reason: { code: 'session.deny.online' } }
      : path === '/login/retry' ? { forward: '/' } : {};
    return { status: path === '/pass/login' && options.method === 'POST' ? 400 : 200,
      text: async () => JSON.stringify(data) };
  } };
  const loginResult = await child.receiveMessage({ name: 'login', data: {
    username: 'reader', passwordHash: 'a'.repeat(32)
  } });
  assert.equal(loginResult.forward, '/');
  assert.deepEqual(calls.map(([path]) => path), ['/pass/login', '/pass/login', '/login/retry?force=true', '/login/retry']);
  assert.equal(calls[3][1].body, 'force=true');
  assert.ok(calls[1][1].body.includes('a'.repeat(32)));

  const article = { status: 200, response: { body: { textContent: 'Article page' } }, responseURL: wileyArticle };
  let pageCalls = 0, prompts = 0;
  library.page = async () => ++pageCalls === 1
    ? { status: 403, response: { body: { textContent: 'Are you a robot? Complete the captcha challenge.' } }, responseURL: wileyArticle }
    : article;
  library.showVerification = async (_url, check) => { prompts++; assert.equal(await check(), true); };
  assert.equal(await library.verifiedPage(wileyArticle, 60000), article);
  assert.equal(prompts, 1);
  pageCalls = 0;
  library.page = async () => ++pageCalls === 1
    ? { status: 403, response: { body: { textContent: 'Access check' } }, responseURL: wileyArticle }
    : article;
  assert.equal(await library.verifiedPage(wileyArticle, 60000), article);
  assert.equal(prompts, 2);

  scope.Zotero.getMainWindow = () => ({ setTimeout, clearTimeout });
  let progressDetail;
  library.request = async (_method, _url, options) => {
    const xhr = {};
    options.requestObserver(xhr);
    options.cancellerReceiver(() => {});
    xhr.onprogress({ loaded: 1048576, total: 2097152, lengthComputable: true });
    return { status: 200 };
  };
  assert.equal((await library.pdfRequest(wileyArticle, 1000, (_step, _status, detail) => {
    progressDetail = detail;
  })).status, 200);
  assert.match(progressDetail, /1\.00 \/ 2\.00 MB/);
  scope.Zotero.getMainWindow = () => ({
    setTimeout: callback => { queueMicrotask(callback); return 1; }, clearTimeout: () => {}
  });
  library.request = async (_method, _url, options) => {
    options.cancellerReceiver(() => {});
    return new Promise(() => {});
  };
  await assert.rejects(library.pdfRequest(wileyArticle, 1000, () => {}), /PDF_TIMEOUT/);
  const pdfData = new Uint8Array(1024);
  pdfData.set([37, 80, 68, 70, 45]);
  pdfData.set([37, 37, 69, 79, 70], 1019);
  let pdfCalls = 0;
  library.pdfRequest = async () => ++pdfCalls === 1
    ? { status: 403, responseURL: wileyArticle }
    : { status: 200, responseURL: wileyArticle, response: pdfData.buffer };
  library.page = async () => ({ status: 403, responseURL: wileyArticle });
  library.showVerification = async () => {};
  assert.equal((await library.pdfBytes(wileyArticle, 1000)).length, 1024);
  assert.equal(pdfCalls, 2);
  const incomplete = pdfData.slice(); incomplete.fill(0, 1019);
  library.pdfRequest = async () => ({ status: 200, responseURL: wileyArticle, response: incomplete.buffer });
  await assert.rejects(library.pdfBytes(wileyArticle, 1000), /INCOMPLETE_LIBRARY_PDF/);
  library.pdfRequest = async () => ({ status: 0, response: null });
  await assert.rejects(library.pdfBytes(wileyArticle, 1000), /PDF_CONNECTION_FAILED/);
  console.log('Passed: trusted proxy routing, DOI-to-PII, PDF candidates, browser login and conflict, challenge handoff.');
})().catch(error => { console.error(error); process.exitCode = 1; });
