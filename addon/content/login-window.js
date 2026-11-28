window.addEventListener('load', () => {
  const { api } = window.arguments[0].wrappedJSObject;
  let timer, objectURL, generation = 0;
  const status = document.getElementById('status'); const image = document.getElementById('qr');
  async function begin() {
    const current = ++generation; clearTimeout(timer); image.hidden = true;
    status.textContent = '正在生成微信登录二维码…';
    try {
      const result = (await api.loginRequest('/site/wx-login-qrcode')).response;
      if (current !== generation) return;
      if (Number(result?.code) !== 0 || !result?.data?.token || !result?.data?.url) throw new Error('QR_FAILED');
      const token = result.data.token; const url = result.data.url;
      if (objectURL) URL.revokeObjectURL(objectURL);
      if (/^data:image\//i.test(url)) image.src = url;
      else {
        const response = await api.loginRequest(url, 'arraybuffer');
        if (current !== generation) return;
        objectURL = URL.createObjectURL(new Blob([response.response], { type:response.getResponseHeader('Content-Type') || 'image/png' }));
        image.src = objectURL;
      }
      image.hidden = false; status.textContent = '请使用微信扫描二维码';
      const deadline = Date.now() + 600000;
      async function poll() {
        if (current !== generation || window.closed) return;
        if (Date.now() > deadline) { status.textContent = '二维码已过期，请重新获取。'; return; }
        try {
          const state = (await api.loginRequest('/site/wx-login-status?token=' + encodeURIComponent(token) + '&r=' + Date.now())).response;
          if (current !== generation) return;
          if (Number(state?.code) === 0) {
            status.textContent = '扫码已确认，正在完成 AbleSci 登录…';
            await new Promise(resolve => window.setTimeout(resolve, 1500));
            if (current !== generation) return;
            // AbleSci's own QR flow reloads the login page after confirmation;
            // that request completes the session in the same cookie context.
            await api.loginRequest('/site/login', 'document');
            if (current !== generation) return;
            status.textContent = '正在验证 AbleSci 登录状态…';
            const authenticated = await api.checkSession();
            if (authenticated) {
              image.hidden = true; status.textContent = '登录成功，可以开始文献求助。'; return;
            }
            status.textContent = '扫码已确认，但登录状态尚未同步（' + api.state.message + '）。正在重试…';
          }
          else if (Number(state?.code) !== 1) { status.textContent = api.text(state?.msg || '二维码已失效，请重新获取。'); return; }
        } catch (_) {
          if (current === generation) status.textContent = '暂时无法查询扫码状态，正在自动重试…';
        }
        timer = setTimeout(poll, 3000);
      }
      timer = setTimeout(poll, 3000);
    }
    catch (_) { if (current === generation) status.textContent = '二维码获取失败，请稍后重试。'; }
  }
  document.getElementById('refresh').addEventListener('click', begin);
  document.getElementById('close').addEventListener('click', () => window.close());
  window.addEventListener('unload', () => { generation++; clearTimeout(timer); if (objectURL) URL.revokeObjectURL(objectURL); });
  if (api.state.phase === 'authenticated') status.textContent = '当前账号已登录。需要切换账号时，请先在设置中退出登录。';
  else begin();
});
