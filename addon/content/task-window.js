var AblesciTaskUI;
window.addEventListener('load', () => {
  const { api, taskID } = window.arguments[0].wrappedJSObject;
  const $ = id => document.getElementById(id);
  const get = () => api.tasks.tasks.find(task => task.id === taskID);
  let signature = '';
  AblesciTaskUI = {
    render() {
      const task = get(); if (!task) return;
      const meta = task.metadata || {};
      $('status').textContent = api.tasks.label(task);
      $('notice').textContent = [task.channelNotice, task.message].filter(Boolean).join('\n');
      $('paper-title').textContent = meta.title || task.title;
      $('paper-doi').textContent = task.doi;
      for (const [id, key] of [['paper-journal','journal'],['paper-authors','authors'],['paper-date','publish_at'],['paper-url','url']]) $(id).textContent = meta[key] || '—';
      const review = ['review', 'review-warning'].includes(task.phase);
      $('publish-options').hidden = !review;
      const nextSignature = JSON.stringify([meta, task.minPoint, task.phase === 'review-warning']);
      if (nextSignature !== signature) { signature = nextSignature; $('reward').value = task.point || task.minPoint || 10; }
      $('reward').min = task.minPoint || 10;
      $('reward-info').textContent = '最低悬赏 ' + (task.minPoint || 10) + ' 积分' + (Number.isFinite(task.points) ? ' · 当前余额 ' + task.points + ' 积分' : '');
      $('warning').textContent = task.warning || '';
      $('publish').hidden = !review;
      $('publish').textContent = task.phase === 'review-warning' ? '确认以上提示并发布' : '信息正确，确认发布';
      $('channel-options').hidden = task.phase !== 'choose-channel';
      $('points-info').textContent = Number.isFinite(task.points) ? '当前余额 ' + task.points + ' 积分；请选择普通或高速通道。' : '暂未能读取积分余额，请选择通道；高速下载可能扣 2 积分。';
      $('highspeed').disabled = Number.isFinite(task.points) && task.points < 2;
      $('progress').hidden = !['downloading', 'importing', 'imported'].includes(task.phase);
      if (task.phase === 'imported') $('progress').value = 100;
      else if (task.totalBytes > 0) $('progress').value = Math.min(100, task.bytesDownloaded / task.totalBytes * 100);
      else $('progress').removeAttribute('value');
      $('progress-text').textContent = task.bytesDownloaded ? (task.totalBytes > 0 ? Math.min(100, task.bytesDownloaded / task.totalBytes * 100).toFixed(0) + '% · ' : '') + (task.bytesDownloaded / 1048576).toFixed(2) + ' / ' + (task.totalBytes / 1048576).toFixed(2) + ' MB' : '';
      $('last-check').textContent = ['waiting-upload','publication-uncertain'].includes(task.phase) ? '每 10 秒检查一次' + (task.lastCheckedAt ? ' · 最近检查 ' + new Date(task.lastCheckedAt).toLocaleTimeString() : '') : '';
      $('retry').hidden = !['lookup-error','error','needs-login','publication-uncertain'].includes(task.phase);
      $('login').hidden = task.phase !== 'needs-login';
      $('open-pdf').hidden = task.phase !== 'imported';
      $('stop').hidden = !['waiting-upload','awaiting-publication','publication-uncertain','choose-channel','error','needs-login'].includes(task.phase);
    }
  };
  const action = handler => async () => {
    try { await handler(); } catch (_) { /* Task methods put errors in this window. */ }
    AblesciTaskUI.render();
  };
  $('publish').addEventListener('click', action(() => api.tasks.submit(get(), Number($('reward').value), get().warningKey)));
  $('normal').addEventListener('click', action(() => api.tasks.chooseChannel(get(), 'normal')));
  $('highspeed').addEventListener('click', action(() => api.tasks.chooseChannel(get(), 'highspeed')));
  $('retry').addEventListener('click', action(() => api.tasks.retry(get())));
  $('login').addEventListener('click', () => api.openLogin());
  $('stop').addEventListener('click', action(() => api.tasks.cancel(get())));
  $('open-pdf').addEventListener('click', action(async () => {
    const task = get(); const item = await api.tasks.parent(task);
    const attachment = await api.tasks.attachment(task);
    if (attachment) api.tasks.openPDF(attachment.id);
  }));
  $('close').addEventListener('click', () => window.close());
  AblesciTaskUI.render();
});
