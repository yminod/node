'use strict';

const fs = require('fs');

const scenario = process.argv[2];

if (scenario === 'default-exit') {
  process.observeSignal('SIGINT', (signal) => {
    fs.writeSync(1, `passive:${signal}\n`);
  });

  process.on('exit', () => {
    fs.writeSync(1, 'exit\n');
  });

  process.kill(process.pid, 'SIGINT');
  return;
}

if (scenario === 'remove-all-listeners') {
  let passiveCount = 0;
  process.observeSignal('SIGINT', () => {
    fs.writeSync(1, `passive:${++passiveCount}\n`);
  });

  process.once('SIGINT', () => {
    fs.writeSync(1, 'active\n');
    process.removeAllListeners('SIGINT');
    process.kill(process.pid, 'SIGINT');
  });

  process.kill(process.pid, 'SIGINT');
}

if (scenario === 'passive-throws') {
  process.observeSignal('SIGUSR1', () => {
    fs.writeSync(1, 'passive\n');
    throw new Error('passive boom');
  });

  process.on('SIGUSR1', () => {
    fs.writeSync(1, 'active\n');
  });

  process.on('warning', (warning) => {
    fs.writeSync(1, `${warning.name}\n`);
    fs.writeSync(1, `${warning.message}\n`);
    fs.writeSync(1, `${warning.errors[0].message}\n`);
    process.exit(0);
  });

  process.kill(process.pid, 'SIGUSR1');
}

if (scenario === 'passive-throws-default-exit') {
  process.observeSignal('SIGINT', () => {
    fs.writeSync(1, 'passive\n');
    throw new Error('passive boom');
  });

  process.on('warning', (warning) => {
    fs.writeSync(1, `${warning.name}\n`);
    fs.writeSync(1, `${warning.message}\n`);
    fs.writeSync(1, `${warning.errors[0].message}\n`);
  });

  process.kill(process.pid, 'SIGINT');
}
