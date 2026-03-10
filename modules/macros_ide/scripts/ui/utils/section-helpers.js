(function(){
  function addBadge(element) {
    if (!element) return;
    element.classList.add('section-badge');
  }

  function buildActions(buttons = []) {
    if (!Array.isArray(buttons) || buttons.length === 0) return null;
    const container = document.createElement('div');
    container.className = 'section-actions';
    buttons.forEach((btn) => {
      if (!btn || typeof btn !== 'object') return;
      const button = document.createElement('button');
      button.className = ['btn-section', btn.className].filter(Boolean).join(' ');
      if (btn.title) button.title = btn.title;
      if (btn.ariaLabel) button.setAttribute('aria-label', btn.ariaLabel);
      if (btn.onClick) button.setAttribute('onclick', btn.onClick);
      if (btn.text !== undefined) {
        button.innerHTML = btn.text;
      }
      container.appendChild(button);
    });
    return container;
  }

  try {
    window.SectionHelpers = { addBadge, buildActions };
  } catch (_) {}
})();
