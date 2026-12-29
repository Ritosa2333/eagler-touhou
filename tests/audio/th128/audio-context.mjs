// The real gate owns the queue. Each context operation can be held until the test releases it.
export function audioQueue() {
  const holds = new Map(),
    writes = [],
    closes = [],
    stops = [],
    resumes = [],
    menus = [];
  function hold(label) {
    const entered = Promise.withResolvers(),
      block = Promise.withResolvers();
    holds.set(label, {entered, block});
    return {entered: entered.promise, release: block.resolve, fail: block.reject};
  }
  async function wait(label) {
    const entry = holds.get(label);
    if (entry) {
      entry.entered.resolve();
      await entry.block.promise;
    }
  }
  function context(name) {
    return {
      name,
      state: 'running',
      createGain() {
        return {context: this, gain: {value: 0.5}, connect() {}, disconnect() {}};
      },
      async resume() {
        resumes.push(name);
        if (this.state === 'closed') throw new DOMException('Already closed', 'InvalidStateError');
        this.state = 'running';
        await wait(name + '.resume');
      },
      async suspend() {
        if (this.state === 'closed') throw new DOMException('Already closed', 'InvalidStateError');
        this.state = 'suspended';
        await wait(name + '.suspend');
      },
      async close() {
        closes.push(name);
        this.state = 'closed';
        await wait(name + '.close');
      },
    };
  }
  const game = context('game1');
  let current = game;
  const queue = {
    get context() {
      return current;
    },
    set context(value) {
      writes.push(value.name);
      current = value;
    },
    gain: game.createGain(),
    channels: new Map(),
    retiredChannels: new Set(),
    stopChannel(channel) {
      stops.push(channel.id);
    },
  };
  function createContext() {
    const menu = context('menu' + (menus.length + 1));
    menus.push(menu);
    return menu;
  }
  return {game, queue, createContext, hold, writes, closes, stops, resumes, menus};
}
