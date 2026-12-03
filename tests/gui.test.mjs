import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGuiServer } from '../core/install/gui/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withServer(run) {
  const server = await startGuiServer({ sourceRoot: ROOT, port: 0, open: false, idleMs: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const url = (route) => `${base}${route}${route.includes('?') ? '&' : '?'}token=${server.token}`;
  try {
    await run({ server, base, url });
  } finally {
    await server.close();
  }
}

async function post(url, body, token) {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-aiw-token': token } : {})
    },
    body: JSON.stringify(body)
  });
}

async function waitForResult(url, timeoutMs = 60000) {
  const started = Date.now();
  for (;;) {
    const payload = await fetch(url('/api/result')).then((response) => response.json());
    if (payload.status !== 'running') return payload;
    if (Date.now() - started > timeoutMs) throw new Error('Install did not finish in time');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

test('GUI requires the session token and serves only its own files', async () => {
  await withServer(async ({ server, url }) => {
    const anonymous = await fetch(`http://127.0.0.1:${server.port}/api/state`);
    assert.equal(anonymous.status, 401);

    const state = await fetch(url('/api/state')).then((response) => response.json());
    assert.equal(state.node.ok, true);
    assert.ok(Array.isArray(state.harnesses));
    assert.equal(state.harnesses.length, 6);
    assert.ok(state.payloadTotal > 0);
    assert.ok(state.defaultDestination.length > 0);

    const denied = await fetch(url('/package.json'));
    assert.equal(denied.status, 404);

    const traversal = await fetch(url('/%2e%2e%2fpackage.json'));
    assert.equal(traversal.status, 404);
  });
});

test('GUI validates a plan and rejects the template folder as destination', async () => {
  await withServer(async ({ server, url }) => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-gui-plan-'));
    try {
      const dest = path.join(temp, 'workbench');
      const valid = await post(url('/api/validate'), {
        dest,
        harnesses: ['codex'],
        verify: 'none',
        linkCli: false
      }, server.token).then((response) => response.json());
      assert.equal(valid.ok, true);
      assert.equal(valid.plan.harnesses.includes('codex'), true);
      assert.equal(valid.plan.harnesses.length, 1);
      assert.ok(valid.commands.length >= 2);
      assert.equal(valid.plan.dest, path.resolve(dest));

      const invalid = await post(url('/api/validate'), { dest: ROOT, harnesses: [], verify: 'none' }, server.token);
      assert.equal(invalid.status, 400);
      const body = await invalid.json();
      assert.equal(body.ok, false);
      assert.match(body.message, /source folder/i);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  });
});

test('GUI installs a workspace and reports progress events', async () => {
  await withServer(async ({ server, url }) => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-gui-install-'));
    try {
      const dest = path.join(temp, 'workbench');
      const started = await post(url('/api/install'), {
        dest,
        harnesses: ['codex'],
        verify: 'none',
        linkCli: false
      }, server.token);
      assert.equal(started.status, 202);
      const { jobId } = await started.json();
      assert.ok(jobId);

      const payload = await waitForResult(url);
      assert.equal(payload.status, 'done', payload.error ?? '');
      assert.equal(payload.result.ok, true);
      assert.equal(payload.result.dest, path.resolve(dest));

      assert.equal(await fs.stat(path.join(dest, 'install.mjs')).then(() => true), true);
      assert.equal(await fs.stat(path.join(dest, 'projects', '_template', 'AGENTS.md')).then(() => true), true);

      const events = server.getJob()?.events ?? [];
      assert.equal(events.some((event) => event.type === 'phase' && event.id === 'copy'), true);
      assert.equal(events.some((event) => event.type === 'done'), true);

      const replay = await fetch(url('/api/result')).then((response) => response.json());
      assert.equal(replay.status, 'done');
      assert.ok(replay.events.length > 0);
      assert.equal(replay.events.some((event) => event.type === 'phase'), true);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  });
});

test('GUI refuses to install Git when Git is already present', async (t) => {
  await withServer(async ({ server, url }) => {
    const state = await fetch(url('/api/state')).then((response) => response.json());
    if (!state.git.installed) {
      t.skip('Git is not installed on this machine');
      return;
    }
    const response = await post(url('/api/install-git'), {}, server.token);
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, 'GIT_PRESENT');
  });
});

test('GUI refuses cancel without a job and closes on shutdown', async () => {
  await withServer(async ({ server, url }) => {
    const cancel = await post(url('/api/cancel'), {}, server.token);
    assert.equal(cancel.status, 409);

    const shutdown = await post(url('/api/shutdown'), {}, server.token);
    assert.equal(shutdown.status, 200);
    await server.waitUntilClosed();
    await assert.rejects(() => fetch(url('/api/state')));
  });
});
