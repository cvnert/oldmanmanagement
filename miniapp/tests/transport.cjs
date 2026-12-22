const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const compiled = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/lib/api.ts'), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true } },
).outputText;

function client({ cloud = true, native = true, reply } = {}) {
  const storage = new Map();
  const calls = [];
  let initializations = 0;
  const taro = {
    getStorageSync: name => storage.get(name),
    setStorageSync: (name, value) => storage.set(name, value),
    request: async options => {
      calls.push({ kind: 'request', options });
      return reply(options);
    },
    cloud: {
      init: () => { initializations++; },
      callContainer: async options => {
        calls.push({ kind: 'cloud', options });
        return reply(options);
      },
    },
  };
  const exports = {};
  const context = {
    exports,
    process: { env: { TARO_ENV: native ? 'weapp' : 'h5' } },
    API_BASE: native ? 'http://127.0.0.1:3180' : '',
    CLOUD_ENV: cloud ? 'test-env' : '', CLOUD_SERVICE: cloud ? 'anyi-api' : '',
    require: name => {
      if (name === '@tarojs/taro') return taro;
      if (name === './session') return { session: () => ({ site: 7 }), setSession() {}, clearSession() {} };
      if (name === './demo') return { demoRequest() { throw Error('Unexpected demo request'); } };
      throw Error('Unexpected import ' + name);
    },
  };
  vm.runInNewContext(compiled, context);
  return { api: exports.api, calls, storage, initializations: () => initializations };
}

test('cloud transport preserves session cookies, community selection and family isolation', async () => {
  const c = client({ reply: async () => ({ statusCode: 200, data: { ok: true }, cookies: {}, header: { 'SET-COOKIE': ['anyi_session=worker; Path=/api; Secure; HttpOnly', 'anyi_device_9=family; Path=/api/family; Secure; HttpOnly'] } }) });
  await c.api('login', 'POST', { username: 'test', password: 'not-a-real-password' });
  await c.api('data');
  await c.api('family', 'POST', { token: 'test-family-link' });
  assert.equal(c.initializations(), 1);
  assert.equal(c.calls.every(call => call.kind === 'cloud'), true);
  assert.equal(c.calls[0].options.path, '/api/login');
  assert.equal(c.calls[0].options.config.env, 'test-env');
  assert.equal(c.calls[0].options.header['X-WX-SERVICE'], 'anyi-api');
  assert.equal(c.calls[1].options.header.Cookie, 'anyi_session=worker');
  assert.equal(c.calls[2].options.header.Cookie, 'anyi_device_9=family');
  assert.equal(c.calls[1].options.header['X-Community'], '7');
});

test('a failed cloud call never falls back to a local or public HTTP request', async () => {
  const c = client({ reply: async () => { throw Error('cloud unavailable'); } });
  await assert.rejects(c.api('login', 'POST', {}), /暂时无法连接服务/);
  assert.equal(c.calls.length, 1);
  assert.equal(c.calls[0].kind, 'cloud');
});

test('cloud share distinguishes a missing route from a missing resident or a gateway failure', async () => {
  let result = { statusCode: 404, data: '404 page not found\n' };
  const c = client({ reply: async () => result });
  await assert.rejects(c.api('share/9'), { status: 404, routeMissing: true });
  result = { statusCode: 404, data: '{"error":"未找到档案"}' };
  await assert.rejects(c.api('share/9'), { message: '未找到档案', routeMissing: false });
  result = { statusCode: 502, data: '<html>gateway error</html>' };
  await assert.rejects(c.api('share/9'), { status: 502, routeMissing: false });
});

test('logout removes cookies and invalid gateway responses are readable errors', async () => {
  let result = { statusCode: 200, data: { ok: true }, header: { 'Set-Cookie': 'anyi_session=; Max-Age=0; Path=/api' } };
  const c = client({ reply: async () => result });
  c.storage.set('anyi_mini_cookies', { anyi_session: 'worker' });
  await c.api('logout', 'POST', {});
  assert.equal(c.storage.get('anyi_mini_cookies').anyi_session, undefined);
  result = { statusCode: 502, data: '<html>gateway error</html>' };
  await assert.rejects(c.api('me'), /服务暂时不可用/);
});

test('local development and H5 continue to use the ordinary HTTP transport', async () => {
  const local = client({ cloud: false, reply: async () => { throw Error('unreachable'); } });
  await assert.rejects(local.api('login', 'POST', {}), /当前版本尚未接通账号服务/);
  const h5 = client({ native: false, reply: async () => ({ statusCode: 200, data: { ok: true } }) });
  await h5.api('me');
  assert.equal(h5.calls[0].kind, 'request');
  assert.equal(h5.calls[0].options.url, '/api/me');
  assert.equal(h5.calls[0].options.header.Cookie, undefined);
});
