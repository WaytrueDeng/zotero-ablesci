// Runs only on the 301 library login page. Requests originate from the page's
// browser context so Origin, Referer, and session cookies match normal login.
export class AblesciLibraryLoginChild extends JSWindowActorChild {
  async receiveMessage(message) {
    if (message.name !== 'login') throw new Error('UNKNOWN_LIBRARY_MESSAGE');
    const { username, passwordHash } = message.data || {};
    if (!username || !/^[a-f0-9]{32}$/i.test(passwordHash || '')) throw new Error('INVALID_LOGIN_INPUT');
    const headers = {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    };
    const request = async (path, body) => {
      const options = { credentials: 'same-origin', headers: { ...headers } };
      if (body !== undefined) {
        options.method = 'POST';
        options.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
        options.body = body;
      }
      const response = await this.contentWindow.fetch(path, options);
      const text = await response.text();
      let data = {};
      try { data = JSON.parse(text); } catch (_) { /* Non-JSON response. */ }
      return { status: response.status, data };
    };
    const result = (value, reasonCode = '', reason = '') => ({
      status: value.status,
      forward: value.data?.forward || '',
      reasonCode: reasonCode || value.data?.reason?.code || '',
      reason: reason || value.data?.reason?.defaultMessage || '',
      captcha: !!value.data?.captcha?.required
    });

    // A 200 response with `forward` means this cookie context is already authenticated.
    const probe = await request('/pass/login');
    if (probe.status >= 200 && probe.status < 300 && probe.data?.forward) return result(probe);

    let login = await request('/pass/login',
      new this.contentWindow.URLSearchParams({ username, password: passwordHash, policy: 'md5' }).toString());
    if (login.status === 400 && login.data?.reason?.code === 'session.deny.online') {
      // GET initializes the conflict page; POST is the site's continue-access action.
      const retry = await request('/login/retry?force=true');
      if (retry.status < 200 || retry.status >= 300) return result(retry, 'session.deny.online');
      return result(await request('/login/retry', 'force=true'));
    }
    return result(login);
  }
}
