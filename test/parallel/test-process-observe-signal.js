// Flags: --no-warnings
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
  assert.strictEqual(process.emit('SIGUSR2'), true);
  assert.deepStrictEqual(seen, ['passiveOne', 'passiveTwo']);

  process.once('SIGUSR2', common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGUSR2');
    seen.push('active');
  }));

  process.kill(process.pid, 'SIGUSR2');

  setImmediate(common.mustCall(() => {
    assert.deepStrictEqual(seen, ['passiveOne', 'passiveTwo', 'passiveOne', 'passiveTwo', 'active']);
    process.unobserveSignal('SIGUSR2', passiveOne);
    process.unobserveSignal('SIGUSR2', passiveTwo);
  }));
}

{
  let seen = 0;
  const passive = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGPIPE');
    seen++;
  });

  process.observeSignal('SIGPIPE', passive);

  assert.strictEqual(process.emit('SIGPIPE'), true);
  assert.strictEqual(seen, 1);

  process.unobserveSignal('SIGPIPE', passive);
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
  const seen = [];
  const firstError = new Error('passive one boom');
  const secondError = 'passive two boom';
  const onWarning = common.mustCall((warning) => {
    assert.strictEqual(warning.name, 'SignalObserverWarning');
    assert.strictEqual(warning.signal, 'SIGTERM');
    assert.strictEqual(warning.errors.length, 2);
    assert.strictEqual(warning.errors[0], firstError);
    assert.strictEqual(warning.errors[1], secondError);
    assert.match(warning.message, /process\.observeSignal\('SIGTERM'\)/);
    assert.match(warning.detail, /\[1\] Error: passive one boom/);
    assert.match(warning.detail, /\[2\] 'passive two boom'/);
  });

  const passiveOne = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGTERM');
    seen.push('passiveOne');
    throw firstError;
  });
  const passiveTwo = common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGTERM');
    seen.push('passiveTwo');
    throw secondError;
  });

  process.observeSignal('SIGTERM', passiveOne);
  process.observeSignal('SIGTERM', passiveTwo);

  process.once('SIGTERM', common.mustCall((signal) => {
    assert.strictEqual(signal, 'SIGTERM');
    seen.push('active');
  }));

  process.on('warning', onWarning);

  process.kill(process.pid, 'SIGTERM');

  setImmediate(common.mustCall(() => {
    assert.deepStrictEqual(seen, ['passiveOne', 'passiveTwo', 'active']);
    process.unobserveSignal('SIGTERM', passiveOne);
    process.unobserveSignal('SIGTERM', passiveTwo);
    process.removeListener('warning', onWarning);
  }));
}

{
  const passive = common.mustCall(() => {
    throw new Error('passive emit boom');
  });

  process.observeSignal('SIGWINCH', passive);

  const onWarning = common.mustCall((warning) => {
    assert.strictEqual(warning.name, 'SignalObserverWarning');
    assert.strictEqual(warning.signal, 'SIGWINCH');
    assert.strictEqual(warning.errors.length, 1);
    assert.strictEqual(warning.errors[0].message, 'passive emit boom');
  });

  process.on('warning', onWarning);
  assert.strictEqual(process.emit('SIGWINCH'), true);

  setImmediate(common.mustCall(() => {
    process.unobserveSignal('SIGWINCH', passive);
    process.removeListener('warning', onWarning);
  }));
}

{
  const child = spawn(process.execPath, ['--no-warnings', fixture, 'passive-throws']);
  let stdout = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });

  child.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, 0);
    assert.strictEqual(signal, null);
    assert.strictEqual(
      stdout,
      'passive\nactive\n' +
      'SignalObserverWarning\n' +
      'Exception thrown by process.observeSignal(\'SIGUSR1\') observer was suppressed\n' +
      'passive boom\n',
    );
  }));
}

{
  const child = spawn(process.execPath, ['--no-warnings', fixture, 'passive-throws-default-exit']);
  let stdout = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });

  child.on('exit', common.mustCall((code, signal) => {
    assert.strictEqual(code, null);
    assert.strictEqual(signal, 'SIGINT');
    assert.strictEqual(
      stdout,
      'passive\n' +
      'SignalObserverWarning\n' +
      'Exception thrown by process.observeSignal(\'SIGINT\') observer was suppressed\n' +
      'passive boom\n',
    );
  }));
}
