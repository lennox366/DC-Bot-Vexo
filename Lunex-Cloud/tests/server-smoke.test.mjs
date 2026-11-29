import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

let child;
let base;

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DISCORD_CLIENT_ID: 'put-your-discord-application-id-here', DISCORD_CLIENT_SECRET: 'put-your-discord-application-secret-here', DISCORD_REDIRECT_URI: 'http://127.0.0.1:3210/auth/callback' },
    stdio: 'ignore'
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/api/session`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, 'Server did not start');
});

after(() => {
  if (child && child.exitCode === null) child.kill('SIGTERM');
});

test('serves the dashboard with security headers', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const icons = await fetch(`${base}/icons.js`);
  assert.equal(icons.status, 200);
  assert.match(icons.headers.get('content-type') || '', /javascript/);
});

test('does not expose environment, server source or data files', async () => {
  for (const route of ['/.env', '/server.mjs', '/data/123.json']) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 404, route);
  }
});

test('requires a session to read guilds and rejects logout without same-origin Origin', async () => {
  const guilds = await fetch(`${base}/api/guilds`);
  assert.equal(guilds.status, 401);
  const logout = await fetch(`${base}/auth/logout`, { method: 'POST' });
  assert.equal(logout.status, 403);
  const forged = await fetch(`${base}/auth/logout`, { method: 'POST', headers: { Origin: 'https://attacker.invalid' } });
  assert.equal(forged.status, 403);
});

test('rejects placeholder OAuth configuration', async () => {
  const response = await fetch(`${base}/api/session`);
  const body = await response.json();
  assert.equal(body.oauthConfigured, false);
  const login = await fetch(`${base}/auth/discord`, { redirect: 'manual' });
  assert.equal(login.status, 503);
});
