window.addEventListener('load', () => {
  const args = window.arguments[0].wrappedJSObject;
  const labels = ['检查 DOI', '登录图书馆', '进入数据库', '定位文章', '打开文章页', '获取 PDF', '添加到 Zotero'];
  const $ = id => document.getElementById(id);
  const rows = labels.map(label => {
    const row = document.createElementNS('http://www.w3.org/1999/xhtml', 'li');
    row.textContent = label;
    $('steps').appendChild(row);
    return row;
  });
  $('title').textContent = args.title;
  window.AblesciLibraryProgress = {
    render() {
      const state = args.state;
      $('status').textContent = state.status;
      $('detail').textContent = state.detail || '';
      $('elapsed').textContent = '已等待 ' + Math.floor((Date.now() - args.startedAt) / 1000) + ' 秒';
      for (const [index, row] of rows.entries()) {
        row.className = state.done && !state.error ? 'done' :
          index < state.step ? 'done' : index === state.step ? 'current' : '';
      }
      $('activity').hidden = !!state.done;
      $('close').textContent = state.done ? '关闭' : '隐藏窗口，后台继续';
    }
  };
  $('close').addEventListener('click', () => window.close());
  const timer = window.setInterval(() => window.AblesciLibraryProgress.render(), 1000);
  window.addEventListener('unload', () => window.clearInterval(timer));
  window.AblesciLibraryProgress.render();
});
