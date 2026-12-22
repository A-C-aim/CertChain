const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// End-to-end test: start a temporary registry, then exercise the public and issuer APIs.
test(
  'issue, verify, detect alteration, reject duplicates, revoke, persist',
  { timeout: 120000 },
  async () => {
    const data = await mkdtemp(path.join(os.tmpdir(), 'certichain-test-'));
    const port = Number(process.env.TEST_PORT || 3317),
      base = 'http://127.0.0.1:' + port;
    const pin = 'test-only-pin',
      headers = { 'x-issuer-pin': pin, 'content-type': 'application/json' };
    let child,
      log = '';
    const start = async () => {
      child = spawn(process.execPath, ['server.js'], {
        cwd: path.resolve(__dirname, '..'),
        env: { ...process.env, PORT: String(port), DATA_DIR: data, ISSUER_PIN: pin },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.on('data', (c) => (log += c));
      child.stderr.on('data', (c) => (log += c));
      for (let i = 0; i < 150; i++) {
        try {
          const r = await fetch(base + '/api/network');
          if (r.ok) return await r.json();
        } catch {}
        if (child.exitCode !== null) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error('Server unavailable: ' + log);
    };
    const stop = async () => {
      if (child && child.exitCode === null) {
        const exit = new Promise((r) => child.once('exit', r));
        child.kill();
        await exit;
      }
    };
    try {
      // Check access control and issue a fictional certificate.
      const first = await start();
      const details = {
        name: 'Aarav Sharma',
        studentId: 'CSE-001',
        institution: 'Demo Institute',
        category: 'Workshop',
        title: 'Blockchain Basics',
        date: '2026-12-01',
      };
      const post = () =>
        fetch(base + '/api/issuer/issue', {
          method: 'POST',
          headers,
          body: JSON.stringify(details),
        });
      assert.equal((await fetch(base + '/api/issuer/records')).status, 401);
      const issuance = await post();
      assert.equal(issuance.status, 201, await issuance.clone().text());
      const cert = await issuance.json();
      assert.ok(cert.tx.startsWith('0x'));
      const response = await fetch(base + '/api/issuer/pdf/' + cert.id, { headers });
      assert.equal(response.status, 200);
      const pdf = Buffer.from(await response.arrayBuffer());
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.equal(cert.hash, '0x' + crypto.createHash('sha256').update(pdf).digest('hex'));
      async function verify(bytes) {
        const form = new FormData();
        form.append('id', cert.id);
        form.append(
          'pdf',
          new Blob([bytes], { type: 'application/pdf' }),
          'certificate.pdf',
        );
        const r = await fetch(base + '/api/verify', { method: 'POST', body: form });
        assert.equal(r.status, 200, await r.clone().text());
        return r.json();
      }
      // Verify the original bytes, detect changed bytes, and check duplicate prevention.
      assert.equal((await verify(pdf)).status, 'authentic');
      assert.equal(
        (await verify(Buffer.concat([pdf, Buffer.from('altered')]))).status,
        'mismatch',
      );
      assert.equal((await post()).status, 409);
      assert.equal(
        (await fetch(base + '/api/certificate/' + crypto.randomUUID())).status,
        404,
      );
      assert.equal(
        (await fetch(base + '/api/issuer/revoke/' + cert.id, { method: 'POST', headers }))
          .status,
        200,
      );
      assert.equal((await verify(pdf)).status, 'revoked');
      const replacement = await post();
      assert.equal(replacement.status, 201);
      // Restart against the same local database to check persistence.
      await stop();
      const restarted = await start();
      assert.equal(first.contract, restarted.contract);
      assert.equal((await verify(pdf)).status, 'revoked');
    } finally {
      await stop();
      await rm(data, { recursive: true, force: true });
    }
  },
);
