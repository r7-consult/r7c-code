(function(){
  function getInfo() {
    return {
      expired: false,
      daysLeft: null,
      endISO: null
    };
  }

  function isExpired() { return false; }

  function ensureOverlay() {
    let overlay = document.getElementById('trial-expired-overlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'trial-expired-overlay';
    overlay.className = 'settings-modal-overlay';
    overlay.style.display = 'none';
    overlay.style.zIndex = '999999';
    const modal = document.createElement('div');
    modal.className = 'settings-modal';
    modal.style.maxWidth = '520px';
    modal.innerHTML = `
      <div class="settings-modal-header">
        <h3 class="settings-modal-title">{r7c}.code</h3>
      </div>
      <div class="settings-modal-body" style="padding:16px; line-height:1.5; font-size:13px;">
        <p><strong>Бесплатная версия для некоммерческого использования</strong></p>
        <p>Все права принадлежат ООО Датаконс.</p>
        <div style="margin-top:10px; padding:8px 10px; border-radius:6px; background: var(--vscode-input-background, #252526); color: var(--vscode-foreground, #ddd);">
          <div id="trial-expired-days" style="font-weight:600;"></div>
          <div style="opacity:.8;">Ограничения по сроку и функциям сняты</div>
        </div>
        <div style="margin-top:12px;">
          <a href="https://data.slider-ai.ru" target="_blank" rel="noopener noreferrer">data.slider-ai.ru</a> · 
          <a href="tg://@datacons" target="_blank" rel="noopener noreferrer">tg:@datacons</a>
        </div>
      </div>
      <div class="settings-modal-footer" style="justify-content:flex-end;">
        <button id="trial-expired-ok" class="settings-btn settings-btn-primary">ОК</button>
      </div>`;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.style.display = 'none'; });
    const ok = overlay.querySelector('#trial-expired-ok');
    if (ok) ok.addEventListener('click', () => { overlay.style.display = 'none'; });
    return overlay;
  }

  function showExpiredOverlay() {
    const overlay = ensureOverlay();
    try {
      const el = overlay.querySelector('#trial-expired-days');
      if (el) {
        el.textContent = 'Полный функционал доступен';
      }
    } catch(_) {}
    overlay.style.display = 'flex';
  }

  function enforce(actionId) {
    void actionId;
    return true;
  }

  window.Trial = { getInfo, isExpired, enforce, showExpiredOverlay };
})();

