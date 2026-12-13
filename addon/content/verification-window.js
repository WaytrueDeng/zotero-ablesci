window.addEventListener('load', () => {
  const { Services } = ChromeUtils.importESModule('resource://gre/modules/Services.sys.mjs');
  const args = window.arguments[0].wrappedJSObject;
  const status = document.getElementById('status');
  const button = document.getElementById('continue');
  let browser = document.getElementById('verification-browser');
  const replacement = document.createXULElement('browser');
  for (const { name, value } of browser.attributes) replacement.setAttribute(name, value);
  replacement.setAttribute('usercontextid', String(args.contextID));
  browser.replaceWith(replacement);
  browser = replacement;
  let completed = false;
  browser.loadURI(Services.io.newURI(args.url), {
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
  });
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '正在检查验证结果…';
    try {
      if (await args.check()) {
        completed = true;
        args.complete();
        window.close();
        return;
      }
      status.textContent = '网站仍要求验证。请完成页面中的操作，再点击继续。';
    }
    catch (error) {
      status.textContent = '暂时无法确认验证结果，请稍后重试。';
    }
    button.disabled = false;
  });
  document.getElementById('cancel').addEventListener('click', () => window.close());
  window.addEventListener('unload', () => { if (!completed) args.cancel(); });
});
