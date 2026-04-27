'use strict';

const common = require('../common');

if (common.isWindows) {
  common.skip('Win32 does not support the POSIX signal semantics required by this test');
}

const { isMainThread } = require('worker_threads');

if (!isMainThread) {
  common.skip('Signal handling in Workers is not supported');
}

const assert = require('assert');
const { spawn } = require('child_process');
const fixtures = require('../common/fixtures');

const fixture = fixtures.path('process', 'observe-signal.js');

{
  const seen = [];

  const passiveOne = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR2');
    seen.push('passiveOne');
  });
  const passiveTwo = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR2');
    seen.push('passiveTwo');
  });

  process.observeSignal('SIGUSR2', passiveOne);
  process.observeSignal('SIGUSR2', passiveTwo);

  assert.strictEqual(process.listenerCount('SIGUSR2'), 0);
  assert.deepStrictEqual(process.listeners('SIGUSR2'), []);
  assert.deepStrictEqual(process.rawListeners('SIGUSR2'), []);
  assert.strictEqual(process.emit('SIGUSR2', 'SIGUSR2'), false);
  assert.deepStrictEqual(seen, []);

  process.once('SIGUSR2', common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR2');
    seen.push('active');
  }));

  process.kill(process.pid, 'SIGUSR2');

  setImmediate(common.mustCall(() => {
    assert.deepStrictEqual(seen, ['passiveOne', 'passiveTwo', 'active']);
    process.unobserveSignal('SIGUSR2', passiveOne);
    process.unobserveSignal('SIGUSR2', passiveTwo);
  }));
}

{
  const seen = [];

  const activeOriginal = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR1');
    seen.push('activeOriginal');
  });
  const activeAdded = common.mustNotCall();

  const passive = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR1');
    seen.push('passive');
    process.removeListener('SIGUSR1', activeOriginal);
    process.on('SIGUSR1', activeAdded);
  });

  process.observeSignal('SIGUSR1', passive);
  process.on('SIGUSR1', activeOriginal);

  process.kill(process.pid, 'SIGUSR1');

  setImmediate(common.mustCall(() => {
    assert.deepStrictEqual(seen, ['passive', 'activeOriginal']);
    process.unobserveSignal('SIGUSR1', passive);
    process.removeListener('SIGUSR1', activeAdded);
  }));
}

{
  const child = spawn(process.execPath, [fixture, 'default-exit']);
  let stdout = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });

  child.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, null);
    assert.strictEqual(signal, 'SIGINT');
    assert.strictEqual(stdout, 'passive:SIGINT\n');
  }));
}

{
  const child = spawn(process.execPath, [fixture, 'remove-all-listeners']);
  let stdout = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });

  child.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, null);
    assert.strictEqual(signal, 'SIGINT');
    assert.strictEqual(stdout, 'passive:1\nactive\npassive:2\n');
  }));
}

{
  const child = spawn(process.execPath, [fixture, 'passive-throws']);
  let stdout = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });

  child.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, 0);
    assert.strictEqual(signal, null);
    assert.strictEqual(stdout, 'passive\nactive\npassive boom\n');
  }));
}
