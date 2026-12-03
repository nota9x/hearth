import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { execaNode } from 'execa';
import { describe, expect, it, onTestFinished } from 'vitest';

import { portAvailable } from '../../cli/development/ports';

async function launch(scenario: string, mode = 'development') {
  const ports = await Promise.all(
    Array.from({ length: 3 }, async () => {
      const server = createServer();
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const port = (server.address() as { port: number }).port;
      await new Promise<void>((resolve) => server.close(() => resolve()));
      return port;
    }),
  );
  const child = execaNode(
    fileURLToPath(new URL('../../scripts/cli.mjs', import.meta.url)),
    [
      mode === 'preview' ? 'preview' : 'dev',
      '--web-port',
      String(ports[0]),
      '--delivery-port',
      String(ports[1]),
      '--maintenance-port',
      String(ports[2]),
    ],
    {
      ipc: true,
      reject: false,
      killDescendants: true,
      nodeOptions: [
        '--import',
        new URL('../fixtures/development-preload.mjs', import.meta.url).href,
      ],
      env: {
        ...process.env,
        NO_COLOR: '1',
        HEARTH_DEV_TEST_SCENARIO: scenario,
      },
    },
  );
  onTestFinished(async () => {
    child.kill();
    await child;
  });
  let stdout = '';
  let stderr = '';
  let stopped = false;
  child.stdout.on('data', (chunk: Buffer) => {
    stdout += chunk.toString();
    if (!(
      !stopped &&
      ['success', 'early-stop', 'hang'].includes(scenario) &&
      stdout.includes(
        scenario === 'early-stop' ? 'booting web' : 'All services ready',
      )
    )) {
      return;
    }

    stopped = true;
    void child.sendMessage('stop');
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const result = await child;
  return { stdout, stderr, code: result.exitCode };
}

describe('launcher lifecycle', () => {
  it.each(['development', 'preview'])(
    'starts maintenance, web, and delivery in order in %s and drains final stderr on shutdown',
    async (mode) => {
      const { stdout, stderr, code } = await launch('success', mode);
      expect(code, stderr).toBe(0);
      let previousReady = -1;
      for (const component of ['maintenance', 'web', 'delivery']) {
        const boot = stdout.indexOf(`booting ${component}`);
        const ready = stdout.search(
          new RegExp(String.raw`\[${component}\]\s+READY`),
        );
        expect(boot, stdout).toBeGreaterThan(previousReady);
        expect(ready, stdout).toBeGreaterThan(boot);
        expect(stderr).toContain(`final diagnostic ${component}`);
        previousReady = ready;
      }
      expect(stdout).toContain('All services stopped');
      expect(stdout).not.toContain('\u{1B}');
    },
  );

  it('retains startup errors and stops siblings with a failure exit code', async () => {
    const { stdout, stderr, code } = await launch('failure');
    expect(code).toBe(7);
    expect(stderr).toContain('startup failure detail');
    expect(stderr).toContain('delivery exited (7)');
    expect(stderr).toContain('final diagnostic web');
    expect(stderr).toContain('final diagnostic maintenance');
    expect(stdout).not.toContain('All services ready');
  });

  it('reflects unexpected exits after readiness and shuts down the environment', async () => {
    const { stdout, stderr, code } = await launch('late-exit');
    expect(code).toBe(7);
    expect(stdout).toContain('All services ready');
    expect(stderr).toContain('delivery exited (7)');
    expect(stdout).toContain('All services stopped');
  });

  it('fails a startup deadline and ignores readiness during shutdown', async () => {
    const { stdout, stderr, code } = await launch('timeout');
    expect(code).toBe(1);
    expect(stderr).toContain('web did not start within 60 seconds');
    expect(stderr).toContain('final diagnostic web');
    expect(stdout).not.toContain('booting delivery');
    expect(stdout).not.toContain('All services ready');
  });
});

it('cancels startup without waiting for the readiness deadline', async () => {
  const { stdout, stderr, code } = await launch('early-stop');
  expect(code).toBe(0);
  expect(stdout).not.toContain('All services ready');
  expect(stderr).toContain('final diagnostic web');
});
it('terminates a hanging service and its descendants after graceful shutdown expires', async () => {
  const { stdout, stderr, code } = await launch('hang');
  expect(code).toBe(1);
  expect(stderr).toContain('process tree was terminated');
  expect(stderr).toContain('final diagnostic delivery');
  const port = /descendant port (\d+)/.exec(stdout);
  expect(port).not.toBeNull();
  expect(await portAvailable(Number(port![1]))).toBe(true);
});
