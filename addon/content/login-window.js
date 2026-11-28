window.addEventListener('load', () => {
  const { api } = window.arguments[0].wrappedJSObject;
  const status = document.getElementById('status');
  const image = document.getElementById('qr');
  let timer, objectURL, browser, generation = 0;

  function clearBrowser() {
    if (browser) { browser.destroy(); browser = null; }
  }
  async function begin() {
    const current = ++generation;
    clearTimeout(timer); clearBrowser(); image.hidden = true;
    if (objectURL) { URL.revokeObjectURL(objectURL); objectURL = null; }
    status.textContent = '正在生成微信登录二维码…';
    try {
      const login = await api.startBrowserLogin();
      if (current !== generation) { login.browser.destroy(); return; }
      browser = login.browser;
      const url = login.url;
      if (/^data:image\//i.test(url)) image.src = url;
      else {
        const response = await api.loginRequest(url, 'arraybuffer');
        if (current !== generation) return;
        objectURL = URL.createObjectURL(new Blob([response.response], {
          type: response.getResponseHeader('Content-Type') || 'image/png'
        }));
        image.src = objectURL;
      }
      image.hidden = false;
      status.textContent = '请使用微信扫描二维码';
      const deadline = Date.now() + 600000;
      let confirmedAt = 0, nextVerifyAt = 0;
      async function poll() {
        if (current !== generation || window.closed) return;
        if (Date.now() > deadline) { status.textContent = '二维码已过期，请重新获取。'; clearBrowser(); return; }
        try {
          const websiteState = await api.browserLoginStatus(browser, login.windowID);
          if (current !== generation) return;
          if (websiteState === 'expired') {
            status.textContent = '二维码已失效，请重新获取。'; clearBrowser(); return;
          }
          if (websiteState === 'confirmed' && !confirmedAt) {
            confirmedAt = Date.now();
            nextVerifyAt = confirmedAt + 2200;
            status.textContent = '扫码已确认，正在完成 AbleSci 登录…';
          }
          if (confirmedAt && Date.now() >= nextVerifyAt) {
            nextVerifyAt = Date.now() + 3000;
            const authenticated = await api.checkSession();
            if (current !== generation) return;
            if (authenticated) {
              image.hidden = true;
              status.textContent = '登录成功，可以开始文献求助。';
              clearBrowser();
              return;
            }
            status.textContent = '扫码已确认，网站仍未建立登录会话（' + api.state.message + '）。正在重试…';
          }
        }
        catch (_) {
          if (current === generation) status.textContent = '登录状态检查暂时失败，正在重试…';
        }
        timer = window.setTimeout(poll, confirmedAt ? 1000 : 500);
      }
      timer = window.setTimeout(poll, 500);
    }
    catch (e) {
      if (current === generation) {
        clearBrowser();
        status.textContent = '二维码获取失败，请稍后重试。';
        api.reportLoginError(e);
      }
    }
  }

  document.getElementById('refresh').addEventListener('click', begin);
  document.getElementById('close').addEventListener('click', () => window.close());
  window.addEventListener('unload', () => {
    generation++; clearTimeout(timer); clearBrowser();
    if (objectURL) URL.revokeObjectURL(objectURL);
  });
  if (api.state.phase === 'authenticated') status.textContent = '当前账号已登录。需要切换账号时，请先在设置中退出登录。';
  else begin();
});
