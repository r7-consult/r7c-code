const EventBusModule = require('./event-bus.js');
const EventBus = EventBusModule.EventBus || EventBusModule;
const sharedEventBus = EventBusModule.eventBus;

describe('EventBus', () => {
  test('publish delivers events to subscribers in priority order', () => {
    const bus = new EventBus();
    const calls = [];

    bus.subscribe('macro:selected', (payload) => calls.push(['low', payload]), { priority: 0 });
    bus.subscribe('macro:selected', (payload) => calls.push(['high', payload]), { priority: 10 });

    bus.publish('macro:selected', { id: 1 });
    bus.flush('macro:selected');

    expect(calls).toEqual([
      ['high', { id: 1 }],
      ['low', { id: 1 }]
    ]);
  });

  test('debounce batches events before dispatch', () => {
    jest.useFakeTimers(); // available when tests executed via Jest
    const bus = new EventBus();
    const payloads = [];

    bus.subscribe('ui:update', (payload) => payloads.push(payload));

    bus.publish('ui:update', 1, { debounceMs: 50 });
    bus.publish('ui:update', 2, { debounceMs: 50 });

    // nothing dispatched yet
    expect(payloads).toEqual([]);

    jest.advanceTimersByTime(51);
    bus.flush('ui:update');

    expect(payloads).toEqual([1, 2]);
    jest.useRealTimers();
  });

  test('unsubscribe removes handler', () => {
    const bus = new EventBus();
    const calls = [];
    const subscription = bus.subscribe('test', (payload) => calls.push(payload));

    bus.publish('test', 'first');
    bus.flush('test');
    expect(calls).toEqual(['first']);

    subscription.unsubscribe();
    bus.publish('test', 'second');
    bus.flush('test');
    expect(calls).toEqual(['first']); // no second call
  });
});

describe('shared eventBus instance', () => {
  afterEach(() => {
    sharedEventBus.flush();
  });

  test('shared bus supports tracing toggle', () => {
    expect(() => sharedEventBus.enableTracing(true)).not.toThrow();
    expect(() => sharedEventBus.enableTracing(false)).not.toThrow();
  });
});
