// Run with: node --test tests/startup.mjs
// Runs the shipped boot script against a small in-memory browser: no server, no mailbox.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const bootSource = readFileSync(
  new URL('../app/snappymail/v/2.38.2/static/js/boot.js', import.meta.url),
  'utf8'
);
const hash = 'a'.repeat(40);
const cacheKey = Buffer.alloc(32, 7).toString('base64');
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
/** Encryption takes as long as it takes */
const stored = async (database, count) => {
  for (let i = 0; i < 400 && database.rows.size < count; i++) await tick(5);
  assert.equal(database.rows.size, count);
};

// Only what the snapshots use: get, put, clear and a cursor
class Database {
  rows = new Map();
  open() {
    const rows = this.rows, request = {};
    const done = (value, transaction) => {
      const operation = { result: value };
      queueMicrotask(() => { operation.onsuccess?.({ target: operation }); transaction.oncomplete?.(); });
      return operation;
    };
    request.result = {
      createObjectStore() {},
      close() {},
      transaction: () => {
        const transaction = {
          objectStore: () => ({
            get: key => done(rows.get(key), transaction),
            put: (value, key) => done(rows.set(key, value), transaction),
            clear: () => done(rows.clear(), transaction),
            openCursor: () => done(null, transaction)
          })
        };
        return transaction;
      }
    };
    queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess(); });
    return request;
  }
}

function boot({ page, storage = new Map, database = new Database, answer, location = '', assets = {}, hidden = false, clock = performance, idle = fn => fn() }) {
  const calls = [], scripts = [], started = [], errors = [], listeners = {}, written = [], frames = [];
  const element = data => ({ dataset: data, hidden: false, append: value => errors.push(String(value)) });
  const elements = {
    'rl-app': element({ admin: '0' }),
    'rl-loading': element({}),
    'rl-loading-error': element({}),
    ...(page ? { 'rl-startup-data': { textContent: JSON.stringify(page) } } : {}),
    ...(assets.theme ? { 'app-theme-style': {
      dataset: { name: 'Fixture', href: assets.theme },
      before: link => { scripts.push(link.href); queueMicrotask(() => assets.themeFails ? link.onerror() : link.onload()); }
    } } : {})
  };
  const localStorage = new Proxy({
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, String(value)),
    removeItem: name => storage.delete(name)
  }, { ownKeys: () => [...storage.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
  const context = vm.createContext({
    URLSearchParams, TextEncoder, TextDecoder, Uint8Array, atob, btoa, crypto, queueMicrotask, console,
    FormData: class {}, File: class {},
    setTimeout: (fn, delay) => setTimeout(fn, Math.min(delay, 5)).unref(),
    performance: clock, requestAnimationFrame: fn => frames.push(fn),
    MessageChannel: class { port1 = {}; port2 = { postMessage: () => this.port1.onmessage() }; },
    requestIdleCallback: idle,
    indexedDB: database,
    localStorage,
    navigator: { cookieEnabled: true },
    fetch: async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, body });
      const data = answer?.(url, body);
      if (!data) throw new Error('offline');
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => structuredClone(data) };
    },
    document: {
      cookie: '',
      visibilityState: hidden ? 'hidden' : 'visible',
      currentScript: { nonce: 'fixture' },
      write: html => written.push(html),
      location: { pathname: '/apps/nextsnapmail/', search: '', hash: location },
      getElementById: id => elements[id] || null,
      createElement: () => ({ remove() {} }),
      addEventListener: (type, fn) => { listeners[type] = fn; },
      head: { append: script => {
        scripts.push(script.src);
        queueMicrotask(() => {
          if (script.src.includes('/app.')) context.rl.app = { bootstart: () => started.push(context.rl) };
          script.onload();
        });
      } }
    }
  });
  context.window = context;
  vm.runInContext(bootSource, context);
  const app = () => { context.rl.app = { bootstart: () => started.push(context.rl) }; };
  return { rl: context.rl, calls, scripts, started, errors, storage, database, elements, listeners, app, written, frames };
}

const appData = {
  Auth: true, accountHash: hash, StaticLibsJs: '/js/min/libs.min.js?v=1',
  PluginsLink: 'Plugins/0/User/abc/', System: { assetVersion: '1', token: 'token' }
};
const page = { appData, accounts: { Accounts: [], Identities: [] }, cacheKey };
const folders = { Action: 'Folders', Result: { '@Collection': [{ fullName: 'INBOX' }] } };
const list = { Action: 'MessageList', Result: { '@Collection': [{ uid: 1, subject: 'Secret subject' }] } };
const listParams = { folder: 'INBOX', offset: 0, limit: 20, uidNext: 9, hash: 'x', sort: '', search: '' };
const answer = (url, body) => 'Batch' === body?.Action ? { Result: [folders, list] } : null;

/** A first visit: the application asks for its folders and list, then keeps the answers */
async function firstVisit(shared) {
  const visit = boot({ page, ...shared });
  await tick(20);
  visit.rl.startup.expect('MessageList', listParams, '');
  visit.rl.startup.store('Folders', {}, '', folders);
  visit.rl.startup.store('MessageList', listParams, '', list);
  await stored(shared.database, 2);
  return visit;
}

test('A page with its own AppData opens as soon as its scripts have run', () => {
  const { rl, calls, scripts, started, app } = boot({ page });
  app();
  rl.open();
  // Synchronous: no timer or load event lets the scripts of Nextcloud run first
  assert.equal(started.length, 1);
  assert.equal(started[0].settings.get('accountHash'), hash);
  assert.equal(calls.length, 0);
  assert.deepEqual(scripts, [], 'the page contains the scripts itself');
});

test('A script of the page that fails is reported', () => {
  const { rl, started, errors, listeners, app } = boot({ page });
  app();
  listeners.error({ target: { id: '', dataset: { rlStartup: '1' }, src: '/plugins.js' } });
  listeners.error({ target: { id: '', dataset: {}, src: '/unrelated.png' } });
  rl.open();
  assert.equal(started.length, 0);
  assert.deepEqual(errors, ['Failed loading /plugins.js']);
});

test('A page without AppData requests it, then loads its scripts in parallel', async () => {
  const { calls, started, scripts, rl } = boot({
    assets: { theme: '/theme.css' }, answer: url => url.includes('AppData/main/') ? { ...appData, Auth: false } : null
  });
  await tick(20);
  assert.equal(calls.length, 1);
  assert.equal(started.length, 1);
  assert.deepEqual(scripts, ['/js/min/libs.min.js?v=1&v=1', '/js/min/app.min.js?v=1&v=1',
    '/apps/nextsnapmail/?/Plugins/0/User/abc/', '/theme.css']);
  // Nothing is kept for a visitor who is not logged in
  assert.equal(rl.startup.take('Folders', {}, ''), undefined);
});

test('A theme that cannot load does not prevent opening mail', async () => {
  const login = boot({ assets: { theme: '/theme.css', themeFails: true }, answer: () => ({ ...appData, Auth: false }) });
  await tick(20);
  assert.equal(login.started.length, 1);
  assert.equal(login.elements['app-theme-style'].dataset.name, undefined);
  let removed = false;
  const mailbox = boot({ page, assets: { theme: '/theme.css' } });
  mailbox.app();
  mailbox.listeners.error({ target: { id: 'app-theme-link', dataset: {}, remove: () => { removed = true; } } });
  mailbox.rl.open();
  assert.equal(mailbox.started.length, 1);
  assert.ok(removed && undefined === mailbox.elements['app-theme-style'].dataset.name);
});

test('The next visit sends one batch at once and offers the previous answer', async () => {
  const shared = { storage: new Map, database: new Database };
  const first = await firstVisit(shared);
  assert.equal(first.calls.length, 0, 'nothing is sent before a plan exists');

  const next = boot({ page, answer, ...shared });
  assert.equal(next.calls.length, 1, 'sent before the scripts have loaded');
  assert.deepEqual(next.calls[0].body.Requests.map(request => request.Action), ['Folders', 'MessageList']);
  const request = next.calls[0].body.Requests[1];
  assert.equal(request.folder, 'INBOX');
  assert.ok(!('uidNext' in request) && !('hash' in request));
  assert.match(next.calls[0].url, new RegExp(`/Json/&q\\[\\]=/${hash}/$`));

  // Another uidNext still describes the same list
  const early = next.rl.startup.take('MessageList', { ...listParams, uidNext: 12 }, '');
  assert.deepEqual(JSON.parse(JSON.stringify(await early.cached)), list);
  assert.deepEqual(JSON.parse(JSON.stringify(await early.fresh)), list);
  assert.equal(next.rl.startup.take('MessageList', listParams, ''), undefined, 'an answer serves once');
});

test('The parser waits until the previous visit is painted', async () => {
  const shared = { storage: new Map, database: new Database };
  const first = await firstVisit(shared);
  first.app();
  first.rl.open();
  assert.deepEqual(first.written, [], 'a first visit has nothing to paint early');

  const open = options => {
    const visit = boot({ page, answer, ...shared, ...options });
    visit.app();
    visit.rl.open();
    return visit;
  };
  const visit = open({});
  assert.equal(visit.written.length, 1);
  assert.match(visit.written[0], /^<script nonce="fixture" src="\/js\/hold\.js\?[\d.]+"><\/script>$/);
  visit.rl.hold();
  assert.equal(visit.written.length, 2, 'nothing is painted yet');
  for (let i = 0; i < 200 && !visit.frames.length; i++) await tick(5);
  visit.rl.hold();
  assert.equal(visit.written.length, 3, 'the frame has not run');
  visit.frames.shift()();
  await tick(5);
  visit.rl.hold();
  assert.equal(visit.written.length, 3, 'painted');
  assert.equal(visit.rl.hold, undefined);

  const unreadable = open({ page: { ...page, cacheKey: Buffer.alloc(32, 8).toString('base64') } });
  await tick(50);
  unreadable.rl.hold();
  assert.equal(unreadable.written.length, 1, 'nothing to show, nothing to wait for');
  const slow = open({ clock: { now: () => slowTime } });
  slowTime = 601;
  slow.rl.hold();
  assert.equal(slow.written.length, 1, 'never longer than 600 ms');
  assert.deepEqual(open({ location: '#/settings/general' }).written, [], 'other addresses do not wait');
  assert.deepEqual(open({ hidden: true }).written, [], 'a background tab paints nothing');
});
let slowTime = 0;

test('Leaving right after an answer still keeps it', async () => {
  const database = new Database, { rl } = boot({ page, database, idle: () => {} });
  rl.startup.expect('MessageList', listParams, '');
  rl.startup.store('MessageList', listParams, '', list);
  await stored(database, 1);
});

test('Other lists are never answered by the first one', async () => {
  const shared = { storage: new Map, database: new Database };
  await firstVisit(shared);
  const { rl } = boot({ page, answer, ...shared });
  for (const change of [{ folder: 'Archive' }, { offset: 20 }, { search: 'x' }, { threadUid: 4 }, { limit: 50 }, { sort: 'FROM' }]) {
    assert.equal(rl.startup.take('MessageList', { ...listParams, ...change }, ''), undefined, JSON.stringify(change));
  }
  assert.equal(boot({ page, answer, ...shared, location: '#/mailbox/Archive' }).calls.length, 0,
    'an address that was never opened has no plan');
  assert.equal(boot({ page, answer, ...shared, location: '#/mailbox/INBOX/m12' }).calls.length, 1,
    'a message link opens the same first list');
});

test('Snapshots are unreadable without the key of the page', async () => {
  const shared = { storage: new Map, database: new Database };
  await firstVisit(shared);
  assert.equal(shared.database.rows.size, 2);
  for (const row of shared.database.rows.values()) {
    assert.ok(!Buffer.from(row.data).toString('latin1').includes('Secret'));
  }
  assert.ok(![...shared.storage.values()].join().includes('Secret'));
  const other = { ...page, cacheKey: Buffer.alloc(32, 8).toString('base64') };
  assert.equal(await boot({ page: other, answer, ...shared }).rl.startup.take('MessageList', listParams, '').cached, null);
});

test('An expired snapshot or another release is ignored', async () => {
  const shared = { storage: new Map, database: new Database };
  await firstVisit(shared);
  for (const row of shared.database.rows.values()) row.time -= 8 * 86400000;
  assert.equal(await boot({ page, answer, ...shared }).rl.startup.take('MessageList', listParams, '').cached, null);
  const release = { ...page, appData: { ...appData, System: { ...appData.System, assetVersion: '2' } } };
  assert.equal(boot({ page: release, answer, ...shared }).calls.length, 0);
});

test('A refused early answer is reported, so the application asks again', async () => {
  const shared = { storage: new Map, database: new Database };
  await firstVisit(shared);
  const refused = boot({ page, ...shared, answer: () => ({ Result: [folders, { Result: false, code: 104 }] }) });
  await assert.rejects(refused.rl.startup.take('MessageList', listParams, '').fresh);
  assert.ok(await refused.rl.startup.take('Folders', {}, '').fresh);
  const offline = boot({ page, ...shared });
  const early = offline.rl.startup.take('Folders', {}, '');
  await assert.rejects(early.fresh);
  assert.ok(await early.cached, 'the snapshot stays available');
});

test('A plugin can declare its own Inbox requests', async () => {
  const shared = { storage: new Map, database: new Database };
  const first = await firstVisit(shared);
  const params = { operation: 'global', account: hash }, data = { Result: { items: [1], accounts: [] } };
  first.rl.startup.remember('global', [{ action: 'PluginPiedWebFeed', params }]);
  first.rl.startup.store('PluginPiedWebFeed', params, '', data);
  await stored(shared.database, 3);
  const next = boot({ page, ...shared, answer: (url, body) => 'PluginPiedWebFeed' === body.Action ? data : answer(url, body) });
  assert.deepEqual(next.calls.map(call => call.body.Action), ['Batch', 'PluginPiedWebFeed']);
  assert.deepEqual(JSON.parse(JSON.stringify(await next.rl.startup.take('PluginPiedWebFeed', params, '').cached)), data);
  next.rl.startup.remember('global', []);
  assert.equal(boot({ page, ...shared, answer }).calls.length, 1);
});

test('Logging out removes every plan and snapshot', async () => {
  const shared = { storage: new Map([['nextsnapmail-startup:' + 'b'.repeat(40), '{}'], ['unrelated', '1']]), database: new Database };
  const { rl } = await firstVisit(shared);
  await rl.startup.clear();
  assert.equal(shared.database.rows.size, 0);
  assert.deepEqual([...shared.storage.keys()].filter(name => name !== 'nsmctoken'), ['unrelated']);
});
