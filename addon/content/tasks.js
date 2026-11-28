/* Loaded in a privileged scope supplied by bootstrap.js. No credentials are persisted. */
var AblesciTasks = class {
  constructor(api) {
    this.api = api;
    this.tasks = [];
    this.running = false;
    this.busy = new Set();
    this.stopped = false;
    this.saveChain = Promise.resolve();
    const directory = Zotero.File.pathToFile(Zotero.DataDirectory.dir);
    directory.append('zotero-ablesci');
    this.directory = directory.path;
    const state = directory.clone(); state.append('tasks.json');
    this.statePath = state.path;
  }
  static normalizeDOI(value) {
    return String(value || '').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();
  }
  static requestPath(value, kind = 'detail') {
    const url = new URL(value, 'https://www.ablesci.com');
    if (url.origin !== 'https://www.ablesci.com' || url.pathname !== '/assist/' + kind ||
        !/^[A-Za-z0-9]+$/.test(url.searchParams.get('id') || '') || [...url.searchParams.keys()].some(x => x !== 'id')) {
      throw new Error('INVALID_REQUEST_PATH');
    }
    return url.pathname + '?' + url.searchParams.toString();
  }
  static downloadURL(data, config) {
    const url = new URL(data.host, 'https://www.ablesci.com');
    const normal = data.channel === 'normal' && data.transport === 'normal';
    const highspeed = data.channel === 'highspeed' && ['vip','cdn'].includes(data.transport);
    const cdn = highspeed && data.transport === 'cdn' && url.origin === 'https://www.ablesci.com' && url.pathname === '/file/download';
    const node = data.transport !== 'cdn' && /^filehub\d+(?:vip)?\.ablesci\.com$/.test(url.hostname) && config.allowedNodeHosts.includes(url.hostname);
    if ((!normal && !highspeed) || (!cdn && !node) || url.protocol !== 'https:' || url.username || url.password || url.port || typeof data.token !== 'string' || !data.token) throw new Error('INVALID_DOWNLOAD_NODE');
    url.searchParams.set('token', data.token); return url;
  }
  async init() {
    await IOUtils.makeDirectory(this.directory, { ignoreExisting: true, permissions: 0o700 });
    if (await IOUtils.exists(this.statePath)) {
      const data = JSON.parse(await IOUtils.readUTF8(this.statePath));
      if (data.version !== 1 || !Array.isArray(data.tasks)) throw new Error('INVALID_TASK_STATE');
      this.tasks = data.tasks;
      for (const task of this.tasks) {
        task.id ||= Zotero.Utilities.randomString(12);
        if (['downloading','importing'].includes(task.phase)) task.phase = 'waiting-upload';
        if (task.phase === 'publishing') task.phase = 'publication-uncertain';
        if (task.phase === 'checking') task.phase = 'review';
        if (task.phase === 'lookup') task.phase = 'lookup-error';
      }
    }
    await this.save(); await this.emit();
  }
  async save() {
    const content = JSON.stringify({ version: 1, tasks: this.tasks }, null, 2);
    this.saveChain = this.saveChain.catch(() => {}).then(async () => {
      await IOUtils.writeUTF8(this.statePath, content, { tmpPath: this.statePath + '.tmp' });
      await IOUtils.setPermissions(this.statePath, 0o600);
    });
    return this.saveChain;
  }
  async emit() {
    if (this.stopped) return;
    await this.api.update({ tasks: this.tasks.map(task => ({
      id:task.id, doi:task.doi, itemKey:task.itemKey, phase:task.phase,
      bytesDownloaded:task.bytesDownloaded || 0, totalBytes:task.totalBytes || 0,
      attachmentKey:task.attachmentKey, error:task.error, channel:task.downloadChannel, points:task.points
    })) });
  }
  interval() { return 10000; }
  label(task) {
    return ({ draft:'准备求助', lookup:'正在识别 DOI', 'lookup-error':'文献信息提取失败', review:'请确认文献信息',
      'review-warning':'发布前请确认提示', checking:'正在检查求助信息', publishing:'正在发布求助',
      'awaiting-publication':'正在定位求助', 'publication-uncertain':'正在核查发布结果', 'waiting-upload':'等待文献上传',
      'choose-channel':'请选择下载通道', downloading:'正在下载 PDF', importing:'正在添加到 Zotero', imported:'已添加到 Zotero',
      'needs-login':'需要登录 AbleSci', error:'暂时无法完成任务', closed:'求助已关闭', cancelled:'已停止跟踪' })[task.phase] || task.phase;
  }
  static channelDecision(points, choice) {
    if (Number.isFinite(points) && points >= 500) return 'highspeed';
    return ['normal', 'highspeed'].includes(choice) ? choice : null;
  }
  async parent(task) {
    const item = await Zotero.Items.getByLibraryAndKeyAsync(task.libraryID, task.itemKey);
    if (!item?.isRegularItem() || item.deleted || AblesciTasks.normalizeDOI(item.getField('DOI')) !== task.doi) throw new Error('PARENT_DOI_MISMATCH');
    return item;
  }
  async attachment(task) {
    return task.attachmentKey ? Zotero.Items.getByLibraryAndKeyAsync(task.libraryID, task.attachmentKey) : null;
  }
  openPDF(id) { return Zotero.getMainWindow().ZoteroPane.viewAttachment(id); }
  async add(preview) {
    const doi = AblesciTasks.normalizeDOI(preview.doi);
    const parent = await this.parent({ ...preview, doi });
    let task = this.tasks.find(x => x.libraryID === parent.libraryID && x.itemKey === parent.key && x.doi === doi && x.phase !== 'cancelled');
    if (task) return task;
    task = { id: Zotero.Utilities.randomString(12), doi, itemKey: parent.key, libraryID: parent.libraryID,
      title: parent.getField('title'), phase: 'draft', createdAt: new Date().toISOString(), nextCheckAt: 0, failures: 0 };
    this.tasks.push(task); await this.save(); await this.emit(); return task;
  }
  pointsFrom(doc) {
    const value = doc.querySelector('#point-has')?.textContent?.replace(/,/g, '').trim();
    return value && /^\d+$/.test(value) ? Number(value) : null;
  }
  async lookupMetadata(doi) {
    const page = await this.document('/assist/create');
    let response = await this.post('/assist/onekey-query', { onekey: doi }, page);
    const deadline = Date.now() + 45000;
    while (['queued', 'running'].includes(response?.status) && response.job_uuid) {
      if (Date.now() >= deadline) throw new Error('LOOKUP_TIMEOUT');
      const uuid = response.job_uuid;
      await Zotero.Promise.delay(1500);
      response = await this.post('/assist/paper-lookup-status', { job_uuid: uuid }, page);
      // Some status responses omit the UUID while the same job is still running.
      if (['queued', 'running'].includes(response?.status)) response.job_uuid ||= uuid;
    }
    if (Number(response?.code) !== 0 || !response?.data?.title) throw new Error('LOOKUP_FAILED');
    const data = response.data;
    if (data.doi && AblesciTasks.normalizeDOI(data.doi) !== doi) throw new Error('LOOKUP_DOI_MISMATCH');
    const metadata = {};
    for (const field of ['title','journal','authors','publish_at','url']) metadata[field] = this.api.text(data[field]);
    metadata.doi = doi; metadata.type = String(data.type ?? 1);
    metadata.min_point = Math.max(10, Number(data.min_point) || 10);
    return { metadata, points: this.pointsFrom(page) };
  }
  async prepare(task) {
    if (this.busy.has(task.id)) return;
    this.busy.add(task.id);
    try {
      await this.parent(task); task.phase = 'lookup'; task.message = '正在根据 DOI 提取文献信息…'; await this.emit();
      const result = await this.lookupMetadata(task.doi);
      Object.assign(task, result, { phase:'review', minPoint:result.metadata.min_point, point:result.metadata.min_point,
        message:'请核对标题、DOI、作者及期刊。确认后将自动发布求助。' });
      delete task.warning; delete task.warningKey; delete task.error;
    }
    catch (e) {
      task.phase = e.message === 'NEEDS_LOGIN' ? 'needs-login' : 'lookup-error';
      task.message = e.message === 'NEEDS_LOGIN' ? '请先登录账号，再点击重试。' : '暂未能提取文献信息，请稍后重试。';
      task.error = this.errorCode(e);
    }
    finally { this.busy.delete(task.id); await this.save(); await this.emit(); }
  }
  errorCode(error) { return /^[A-Z_]+$/.test(error.message || '') ? error.message : 'REQUEST_FAILED'; }
  defaults(page) {
    const result = {};
    for (const field of page.querySelectorAll('[name^="Assist["]')) {
      if (['radio','checkbox'].includes(field.type) && !field.checked) continue;
      result[field.name] = field.value || '';
    }
    if (!result['Assist[close_at]']) {
      const source = [...page.scripts].map(script => script.textContent).join('\n');
      const date = source.match(/\bvalue:\s*['"](\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})['"]/);
      if (!date) throw new Error('FORM_CHANGED');
      result['Assist[close_at]'] = date[1];
    }
    return result;
  }
  async submit(task, point, warningKey) {
    if (this.busy.has(task.id) || !['review','review-warning'].includes(task.phase)) return;
    if (!Number.isInteger(point) || point < task.minPoint) {
      task.message = '悬赏积分不能低于 ' + task.minPoint + ' 分。'; await this.emit(); return;
    }
    this.busy.add(task.id);
    let sent = false;
    try {
      await this.parent(task); task.phase = 'checking'; task.point = point; task.message = '正在检查求助信息…'; await this.emit();
      const page = await this.document('/assist/create'); task.points = this.pointsFrom(page);
      if (Number.isFinite(task.points) && point > task.points) {
        task.phase = 'review'; task.message = '当前积分不足，请核对余额和悬赏。'; return;
      }
      const meta = task.metadata;
      const check = await this.post('/assist/check-before-assist-create', { title:meta.title, doi:task.doi, url:meta.url, point:String(point) }, page);
      if (Number(check?.code) === 2) {
        const warning = this.api.text(check.content_html || check.msg);
        const required = Math.max(task.minPoint, Number(check.point) || 0);
        const key = JSON.stringify([warning, required, point]);
        if (warningKey !== key || point < required) {
          task.warning = warning; task.minPoint = required; task.point = Math.max(point, required);
          task.warningKey = JSON.stringify([warning, required, task.point]);
          task.phase = 'review-warning'; task.message = '请确认网站返回的提示及悬赏积分后继续。'; return;
        }
      }
      else if (Number(check?.code) !== 0) {
        task.warning = this.api.text(check?.msg || '网站未通过求助检查。');
        task.phase = 'review-warning'; task.message = '请核对求助信息后重试。'; delete task.warningKey; return;
      }
      const fields = { ...this.defaults(page), onekey:task.doi,
        'Assist[doi]':task.doi, 'Assist[title]':meta.title, 'Assist[url]':meta.url,
        'Assist[type]':meta.type, 'Assist[point]':String(point), 'Assist[suppl]':'0',
        'Assist[note]':('期刊：' + meta.journal + '\r\n作者：' + meta.authors + '\r\n出版日期：' + meta.publish_at).slice(0,1000) };
      task.phase = 'publishing'; task.message = '正在发布求助…'; await this.save(); await this.emit();
      sent = true;
      const result = await this.post('/assist/create', fields, page);
      if (Number(result?.code) !== 0 || !result.data?.url) {
        // A definite application-level rejection is safe to return for correction.
        if (result && Number(result.code) !== 0) {
          sent = false; task.phase = 'review-warning'; task.warning = this.api.text(result.msg || '发布未成功。');
          delete task.warningKey; task.message = '求助未发布，请核对提示后重试。'; return;
        }
        throw new Error('PUBLICATION_UNKNOWN');
      }
      task.requestPath = AblesciTasks.requestPath(result.data.url);
      task.phase = 'waiting-upload'; task.message = '求助已发布，正在等待文献上传。每 10 秒自动检查一次。';
      task.nextCheckAt = 0; task.publishedAt = new Date().toISOString(); delete task.warning; delete task.warningKey;
    }
    catch (e) {
      task.error = this.errorCode(e);
      task.phase = sent ? 'publication-uncertain' : (e.message === 'NEEDS_LOGIN' ? 'needs-login' : 'review');
      task.message = sent ? '尚未确认发布结果，正在后台核查，请勿重复发布。' : '暂时无法发布，请检查登录状态或稍后重试。';
    }
    finally { this.busy.delete(task.id); await this.save(); await this.emit(); this.tick().catch(() => {}); }
  }
  async chooseChannel(task, channel) {
    if (task.phase !== 'choose-channel' || !['normal','highspeed'].includes(channel)) return;
    if (channel === 'highspeed' && Number.isFinite(task.points) && task.points < 2) return;
    task.channelChoice = channel; task.channelChoiceFile = task.fileID;
    task.phase = 'waiting-upload'; task.nextCheckAt = 0; await this.save(); await this.emit();
    this.tick(true).catch(() => {});
  }
  async retry(task) {
    if (this.busy.has(task.id) || ['publishing','checking','downloading','importing'].includes(task.phase)) return;
    if (!task.metadata && !task.requestPath) return this.prepare(task);
    if (!task.requestPath && ['lookup-error','needs-login'].includes(task.phase)) return this.prepare(task);
    task.nextCheckAt = 0; task.phase = task.requestPath ? 'waiting-upload' : 'publication-uncertain';
    await this.save(); await this.emit(); return this.tick(true);
  }
  async cancel(task) {
    if (this.busy.has(task.id) || ['downloading','importing'].includes(task.phase)) return;
    task.phase = 'cancelled'; task.message = '已停止跟踪；网站上的求助不会被关闭。'; await this.save(); await this.emit();
  }
  async document(path) {
    const xhr = await Zotero.HTTP.request('GET', 'https://www.ablesci.com' + path, {
      userContextId: this.api.contextID, responseType: 'document', timeout: 30000, errorDelayMax: 0
    });
    const url = xhr.responseURL || xhr.channel?.URI?.spec || '';
    const doc = xhr.response;
    if (/\/site\/login(?:[?#]|$)/.test(url) || doc.querySelector('#login2-form')) throw new Error('NEEDS_LOGIN');
    return doc;
  }
  async post(path, fields, doc) {
    const csrf = doc.querySelector('meta[name="csrf-token"]')?.content;
    if (!csrf) throw new Error('MISSING_CSRF');
    const xhr = await Zotero.HTTP.request('POST', 'https://www.ablesci.com' + path, {
      userContextId: this.api.contextID, responseType: 'json', timeout: 30000, errorDelayMax: 0,
      logBodyLength: 0,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-CSRF-Token': csrf },
      body: new URLSearchParams(fields).toString()
    });
    return xhr.response;
  }
  async discover(task) {
    const doc = await this.document('/my/assist-my');
    const normalized = value => String(value).replace(/\s+/g, ' ').trim().toLowerCase();
    const link = [...doc.querySelectorAll('a[href*="/assist/detail?"]')]
      .find(a => [task.title, task.metadata?.title].filter(Boolean).some(title => normalized(a.textContent) === normalized(title)));
    if (!link) return false;
    const path = AblesciTasks.requestPath(link.getAttribute('href'));
    const detail = await this.document(path);
    if (!detail.body.textContent.toLowerCase().includes(task.doi)) return false;
    task.requestPath = path;
    task.phase = 'waiting-upload';
    return true;
  }
  async tick(force = false) {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      for (const task of this.tasks) {
        if (this.stopped) break;
        if (this.busy.has(task.id) || !['waiting-upload','awaiting-publication','publication-uncertain','error','needs-login'].includes(task.phase)) continue;
        if (!task.requestPath && !['awaiting-publication','publication-uncertain'].includes(task.phase)) continue;
        if (!force && task.nextCheckAt > Date.now()) continue;
        try {
          await this.check(task);
          task.failures = 0;
          delete task.error;
        }
        catch (error) {
          task.failures = (task.failures || 0) + 1;
          task.phase = error.message === 'NEEDS_LOGIN' ? 'needs-login' : 'error';
          // Only known error identifiers are stored; an HTTP exception can contain a signed URL.
          task.error = this.errorCode(error);
          task.message = task.phase === 'needs-login' ? '登录已过期，请重新登录后重试。' : '暂时无法完成检查或下载，将自动重试。';
        }
        task.lastCheckedAt = new Date().toISOString();
        task.nextCheckAt = Date.now() + Math.max(this.interval(),
          task.failures ? Math.min(900000, 60000 * 2 ** Math.min(task.failures - 1, 4)) : 0);
        await this.save(); await this.emit();
      }
    }
    finally { this.running = false; }
  }
  async check(task) {
    const parent = await this.parent(task);
    if (!task.requestPath && !await this.discover(task)) return;
    const doc = await this.document(AblesciTasks.requestPath(task.requestPath));
    if (!doc.body.textContent.toLowerCase().includes(task.doi)) throw new Error('REQUEST_DOI_MISMATCH');
    const status = doc.querySelector('.assist-badge')?.textContent.trim() || '';
    if (status === '已关闭') { task.phase = 'closed'; task.message = '求助已关闭。'; return; }
    const file = doc.querySelector('.file-info a[href*="/assist/download?"]');
    if (!file || !['待确认', '已完成', '已采纳'].includes(status)) {
      task.phase = 'waiting-upload'; task.message = '正在等待文献上传，每 10 秒自动检查一次。'; return;
    }
    task.downloadEntry = AblesciTasks.requestPath(file.getAttribute('href'), 'download');
    await this.downloadAndImport(task, parent);
  }
  async validatePDF(path, expected = 0) {
    const stat = await IOUtils.stat(path);
    if (stat.size < 32 || (expected > 0 && stat.size !== expected)) throw new Error('PDF_SIZE_MISMATCH');
    const head = await IOUtils.read(path, { maxBytes: 1024 });
    if (!new TextDecoder().decode(head).includes('%PDF-')) throw new Error('INVALID_PDF');
    return stat.size;
  }
  async downloadAndImport(task, parent) {
    const folder = Zotero.File.pathToFile(this.directory); folder.append('downloads');
    await IOUtils.makeDirectory(folder.path, { ignoreExisting: true });
    const cache = folder.clone(); cache.append(task.libraryID + '-' + task.itemKey + '.pdf');
    let filename;
    if (task.fileMD5 && await IOUtils.exists(cache.path)) {
      await this.validatePDF(cache.path, task.totalBytes || 0);
      if (await Zotero.Utilities.Internal.md5Async(cache.path) !== task.fileMD5) throw new Error('CACHED_PDF_CHANGED');
    }
    else {
      const page = await this.document(task.downloadEntry);
      const source = [...page.scripts].map(script => script.textContent).join('\n');
      const match = source.match(/\bconst config\s*=\s*(\{[^\r\n]+\});/);
      if (!match) throw new Error('DOWNLOAD_CONFIG_NOT_FOUND');
      const config = JSON.parse(match[1]);
      if (config.tokenUrl !== '/file/request-download-token' || !config.hashid ||
          !Array.isArray(config.allowedNodeHosts) || !Array.isArray(config.normalServers)) throw new Error('INVALID_DOWNLOAD_CONFIG');
      task.message = '已检测到应助文件，正在检查积分与下载通道…'; await this.emit();
      const accountPage = await this.document('/assist/create');
      task.points = this.pointsFrom(accountPage);
      task.fileID = String(config.hashid);
      const choice = task.channelChoiceFile === task.fileID ? task.channelChoice : null;
      const channel = AblesciTasks.channelDecision(task.points, choice);
      if (!channel) {
        task.phase = 'choose-channel';
        task.message = Number.isFinite(task.points) ? '文献已上传。当前积分少于 500，请选择普通或高速下载。' : '文献已上传，暂未读取到积分余额，请选择下载通道。';
        await this.save(); await this.emit(); this.api.openTask(task); return;
      }
      const automaticFree = Number.isFinite(task.points) && task.points >= 500;
      task.channelNotice = automaticFree ? (task.points > 500
        ? '检测到剩余积分大于500，直接走高速通道免积分下载'
        : '检测到剩余积分为500，直接走高速通道免积分下载')
        : (channel === 'highspeed' ? '已按您的选择使用高速通道；少于500积分时扣2积分，同一文件不重复扣分。' : '已按您的选择使用免费普通通道。');
      task.phase = 'downloading'; task.message = '正在连接下载通道…'; await this.save(); await this.emit();
      const servers = [...new Set([String(config.defaultServerId), ...config.normalServers.map(x => String(x.id))])]
        .filter(id => config.normalServers.some(x => String(x.id) === id));
      const attempts = channel === 'highspeed' ? [{channel:'highspeed', server:'0', fallback:'0'}, {channel:'highspeed', server:'0', fallback:'1'}] : [];
      attempts.push(...servers.map(server => ({channel:'normal', server, fallback:'0'})));
      let downloaded = false;
      for (const attempt of attempts) {
        if (this.stopped) throw new Error('CANCELLED');
        let data;
        try {
          if (channel === 'highspeed' && attempt.channel === 'normal') {
            task.message = '高速通道暂不可用，正在切换免费普通通道…'; await this.emit();
          }
          const result = await this.post('/file/request-download-token', {
            type:'assistFile', id:config.hashid, channel:attempt.channel, highspeed:attempt.channel === 'normal' ? '0' : '1',
            fallback:attempt.fallback, file_server:attempt.server, remove_sensitive:'1'
          }, page);
          if (Number(result?.code) !== 0 || !result?.data) throw new Error('DOWNLOAD_TOKEN_FAILED');
          data = result.data;
          if (data.channel !== attempt.channel) throw new Error('DOWNLOAD_CHANNEL_MISMATCH');
          const url = AblesciTasks.downloadURL(data, config);
          task.downloadChannel = data.channel; task.message = '正在下载 PDF…';
          task.bytesDownloaded = 0; task.totalBytes = Number(data.expected_size) || Number(config.expectedSize) || 0;
          await this.emit();
          let lastProgress = 0;
          const response = await Zotero.HTTP.download(url.href, cache.path, {
            displayURL:url.origin + url.pathname + '?token=[redacted]', timeout:60000, noCache:true, errorDelayMax:0,
            headers:{ Referer:'https://www.ablesci.com' + task.downloadEntry },
            cancellerReceiver:cancel => { this.cancelDownload = cancel; },
            onProgress:(loaded, total) => {
              task.bytesDownloaded = loaded; task.totalBytes = total || Number(data.expected_size) || Number(config.expectedSize) || 0;
              if (Date.now() - lastProgress > 250) { lastProgress = Date.now(); this.emit().catch(() => {}); }
            }
          });
          const finalURL = new URL(response.url);
          const trusted = data.transport === 'cdn' ? /^(?:[a-z0-9-]+\.)*ablesci\.com$/i.test(finalURL.hostname) : config.allowedNodeHosts.includes(finalURL.hostname);
          if (finalURL.protocol !== 'https:' || !trusted) throw new Error('INVALID_FINAL_NODE');
          const size = await this.validatePDF(cache.path, Number(response.headers.get('Content-Length')) || Number(data.expected_size) || 0);
          task.totalBytes = task.bytesDownloaded = size;
          filename = Zotero.File.getValidFileName(String(data.output_filename || '全文.pdf'));
          task.fileMD5 = await Zotero.Utilities.Internal.md5Async(cache.path);
          downloaded = true; delete task.lastDownloadError; break;
        }
        catch (error) {
          task.lastDownloadError = this.errorCode(error);
          await IOUtils.remove(cache.path, { ignoreAbsent:true });
        }
        finally { this.cancelDownload = null; }
      }
      if (!downloaded) throw new Error('DOWNLOAD_FAILED');
    }
    task.phase = 'importing'; task.message = 'PDF 下载完成，正在添加到原 Zotero 条目…';
    await this.save(); await this.emit();
    let attachment;
    for (const id of parent.getAttachments()) {
      const candidate = await Zotero.Items.getAsync(id);
      if (candidate.attachmentContentType !== 'application/pdf') continue;
      const path = await candidate.getFilePathAsync();
      if (path && await IOUtils.exists(path) && await Zotero.Utilities.Internal.md5Async(path) === task.fileMD5) {
        attachment = candidate; break;
      }
    }
    if (!attachment) {
      if (this.stopped) throw new Error('CANCELLED');
      attachment = await Zotero.Attachments.importFromFile({
        file: cache.path, parentItemID: parent.id, title: '全文（AbleSci）', contentType: 'application/pdf',
        fileBaseName: Zotero.File.getValidFileName((filename || parent.getField('title') || task.itemKey).replace(/\.pdf$/i, ''))
      });
      attachment.setField('url', 'https://www.ablesci.com' + task.requestPath);
      await attachment.saveTx();
    }
    task.attachmentKey = attachment.key;
    task.phase = 'imported'; task.message = 'PDF 已下载完成，并自动添加到原 Zotero 条目。';
    task.importedAt = new Date().toISOString();
    await this.save(); await this.emit();
    await IOUtils.remove(cache.path, { ignoreAbsent: true });
    const progress = new Zotero.ProgressWindow({ closeOnClick: true });
    progress.changeHeadline('AbleSci：PDF 已添加');
    progress.addDescription(parent.getField('title'));
    progress.show(); progress.startCloseTimer(10000);
  }
  start() {
    this.timer = Zotero.getMainWindow().setInterval(() => this.tick().catch(() => {}), 1000);
    this.tick().catch(() => {});
  }
  stop() {
    this.stopped = true;
    if (this.timer) Zotero.getMainWindow()?.clearInterval(this.timer);
    if (this.cancelDownload) this.cancelDownload();
  }
};
