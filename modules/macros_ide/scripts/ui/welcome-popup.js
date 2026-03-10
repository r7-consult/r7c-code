(function () {
  async function ensurePopup() {
    if (document.getElementById('welcome-popup-overlay')) return;
    try {
      const res = await fetch('modules/macros_ide/resources/html/welcome-popup.html', { cache: 'no-cache' });
      const html = await res.text();
      const tmp = document.createElement('div');
      tmp.innerHTML = html.trim();
      const overlay = tmp.firstElementChild;
      if (!overlay) return;
      document.body.appendChild(overlay);
      try {
        window.TestId?.setTestId?.(overlay, 'welcome-popup-overlay');
        overlay.setAttribute('data-testid-state', 'closed');
        window.TestId?.setTestId?.(overlay.querySelector('.settings-modal'), 'welcome-popup-modal');
      } catch (_) {}

      // Render unlimited access info
      try {
        const daysNode = overlay.querySelector('#trial-days');
        const deadlineNode = overlay.querySelector('#trial-deadline');
        if (deadlineNode) deadlineNode.textContent = 'без ограничений';
        if (daysNode) daysNode.textContent = 'Полный функционал доступен';
        // Expose a flag in case other modules want to react to expiry
        try { window.__trialExpired = false; } catch(_) {}
      } catch(_) {}

      // Wire close actions
      const closeBtn = overlay.querySelector('.settings-modal-close');
      const okBtn = overlay.querySelector('#welcome-ok') || overlay.querySelector('.settings-btn.settings-btn-primary');
      try {
        window.TestId?.setTestId?.(closeBtn, 'welcome-popup-close-btn');
        window.TestId?.setTestId?.(okBtn, 'welcome-popup-ok-btn');
      } catch (_) {}
      const pressedHandler = (btn) => {
        if (!btn) return;
        const remove = () => btn.classList.remove('pressed');
        btn.addEventListener('click', () => {
          btn.classList.add('pressed');
          setTimeout(remove, 180);
        });
        btn.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            btn.classList.add('pressed');
          }
        });
        btn.addEventListener('keyup', remove);
        btn.addEventListener('blur', remove);
      };

      if (closeBtn) {
        pressedHandler(closeBtn);
        closeBtn.addEventListener('click', hideWelcomePopup);
      }
      if (okBtn) {
        pressedHandler(okBtn);
        okBtn.addEventListener('click', hideWelcomePopup);
      }
      overlay.addEventListener('click', (e) => { if (e.target === overlay) hideWelcomePopup(); });
    } catch (e) {
      console.error('[WelcomePopup] Failed to load welcome-popup.html:', e);
    }
  }

  async function showWelcomePopup() {
    await ensurePopup();
    const el = document.getElementById('welcome-popup-overlay');
    if (el) {
      el.style.display = 'flex';
      try { el.setAttribute('data-testid-state', 'open'); } catch (_) {}
    }
  }

  function hideWelcomePopup() {
    const el = document.getElementById('welcome-popup-overlay');
    if (el) {
      el.style.display = 'none';
      try { el.setAttribute('data-testid-state', 'closed'); } catch (_) {}
    }
  }

  // Export
  window.showWelcomePopup = showWelcomePopup;
  window.hideWelcomePopup = hideWelcomePopup;
})();
