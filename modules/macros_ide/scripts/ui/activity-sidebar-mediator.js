(function(){
  const EVENT_VIEW_TOGGLE = 'activity-sidebar:view-toggle';
  const EVENT_REQUEST_VIEW = 'activity-sidebar:request-view';

  const mediator = {
    emitToggle(detail = {}) {
      try {
        window.dispatchEvent(new CustomEvent(EVENT_VIEW_TOGGLE, { detail }));
      } catch (error) {
        console.warn('[ActivitySidebarMediator] emitToggle failed', error?.message || error);
      }
    },
    emitRequest(detail = {}) {
      try {
        window.dispatchEvent(new CustomEvent(EVENT_REQUEST_VIEW, { detail }));
      } catch (error) {
        console.warn('[ActivitySidebarMediator] emitRequest failed', error?.message || error);
      }
    }
  };

  try { window.ActivitySidebarMediator = mediator; } catch (_) {}
})();
