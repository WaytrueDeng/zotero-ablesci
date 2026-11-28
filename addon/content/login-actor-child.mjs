// Runs only in AbleSci's login page. The site's own JavaScript owns the QR token,
// status polling, redirects, and authentication cookies.
export class AblesciLoginChild extends JSWindowActorChild {
  async receiveMessage(message) {
    if (message.name === 'showQR') {
      const button = this.document.querySelector('.wx-scan-login-btn');
      if (!button) throw new Error('QR_BUTTON_MISSING');
      button.click();
      for (let i = 0; i < 150; i++) {
        const url = this.document.querySelector('.able-login-wx-qr img')?.getAttribute('src');
        if (url) return { url };
        await new Promise(resolve => this.contentWindow.setTimeout(resolve, 200));
      }
      throw new Error('QR_TIMEOUT');
    }
    if (message.name === 'status') {
      const tip = (this.document.querySelector('.able-login-wx-tips')?.textContent || '').trim();
      if (/失效|过期|失败/.test(tip)) return 'expired';
      if (tip && tip !== '打开微信扫描二维码') return 'confirmed';
      return 'waiting';
    }
    throw new Error('UNKNOWN_LOGIN_MESSAGE');
  }
}
