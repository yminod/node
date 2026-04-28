'use strict';

const {
  AggregateError,
  ArrayPrototypePush,
  ArrayPrototypeSlice,
  ArrayPrototypeSplice,
  FunctionPrototypeCall,
  FunctionPrototypeBind,
  SafeMap,
} = primordials;

const {
  ErrnoException,
} = require('internal/errors');
const { inspect } = require('internal/util/inspect');

const { signals } = internalBinding('constants').os;

let Signal;
let killSelfWithoutAtExit;
const signalWraps = new SafeMap();
const signalObservers = new SafeMap();

function isSignal(event) {
  return typeof event === 'string' && signals[event] !== undefined;
}

function startListeningToSignal(type) {
  if (signalWraps.has(type)) {
    return;
  }

  if (Signal === undefined)
    Signal = internalBinding('signal_wrap').Signal;
  const wrap = new Signal();

  wrap.unref();

  wrap.onsignal = FunctionPrototypeBind(emitSignal, process, type);

  const signum = signals[type];
  const err = wrap.start(signum);
  if (err) {
    wrap.close();
    throw new ErrnoException(err, 'uv_signal_start');
  }

  signalWraps.set(type, wrap);
}

function stopListeningToSignal(type) {
  const wrap = signalWraps.get(type);
  if (wrap === undefined) {
    return;
  }

  wrap.close();
  signalWraps.delete(type);
}

function maybeStopListeningToSignal(type) {
  if (process.listenerCount(type) === 0 &&
      signalObservers.get(type) === undefined) {
    stopListeningToSignal(type);
  }
}

function createSignalObserverWarning(type, errors) {
  const plural = errors.length === 1 ? '' : 's';
  const verb = errors.length === 1 ? 'was' : 'were';
  const warning = new AggregateError(
    errors,
    `Exception${plural} thrown by process.observeSignal('${type}') ` +
    `observer${plural} ${verb} suppressed`,
  );
  warning.name = 'SignalObserverWarning';
  warning.signal = type;

  let detail = '';
  for (let i = 0; i < errors.length; i++) {
    const err = errors[i];
    const formatted = err?.stack || inspect(err);
    detail += `[${i + 1}] ${formatted}`;
    if (i + 1 !== errors.length) {
      detail += '\n';
    }
  }
  warning.detail = detail;

  return warning;
}

function emitSignalObserverWarning(type, errors, sync = false) {
  const warning = createSignalObserverWarning(type, errors);

  if (sync) {
    process.emit('warning', warning);
    return;
  }

  process.emitWarning(warning);
}

function dispatchSignalObservers(type) {
  const passiveSnapshot = signalObservers.get(type);
  if (passiveSnapshot === undefined) {
    return undefined;
  }

  const pendingErrors = [];
  const listeners = ArrayPrototypeSlice(passiveSnapshot);
  for (let i = 0; i < listeners.length; i++) {
    try {
      FunctionPrototypeCall(listeners[i], process, type);
    } catch (err) {
      ArrayPrototypePush(pendingErrors, err);
    }
  }

  return pendingErrors;
}

function emitSignalObservers(type) {
  const pendingErrors = dispatchSignalObservers(type);
  if (pendingErrors === undefined) {
    return false;
  }

  if (pendingErrors.length > 0) {
    emitSignalObserverWarning(type, pendingErrors);
  }
  return true;
}

function emitSignal(type) {
  const activeSnapshot = process.rawListeners(type);
  const pendingErrors = dispatchSignalObservers(type) || [];

  if (activeSnapshot.length > 0) {
    for (let i = 0; i < activeSnapshot.length; i++) {
      FunctionPrototypeCall(activeSnapshot[i], process, type);
    }

    if (pendingErrors.length > 0) {
      emitSignalObserverWarning(type, pendingErrors);
    }
    return;
  }

  try {
    if (pendingErrors.length > 0) {
      emitSignalObserverWarning(type, pendingErrors, true);
    }
  } finally {
    stopListeningToSignal(type);

    killSelfWithoutAtExit ??=
      internalBinding('process_methods')._killSelfWithoutAtExit;
    const err = killSelfWithoutAtExit(signals[type]);
    if (err) {
      throw new ErrnoException(err, 'uv_kill');
    }
  }
}

// Detect presence of a listener for the special signal types
function startListeningIfSignal(type) {
  if (isSignal(type)) {
    startListeningToSignal(type);
  }
}

function stopListeningIfSignal(type) {
  if (isSignal(type)) {
    maybeStopListeningToSignal(type);
  }
}

function observeSignal(type, listener) {
  let observers = signalObservers.get(type);
  if (observers === undefined) {
    observers = [listener];
    signalObservers.set(type, observers);
  } else {
    ArrayPrototypePush(observers, listener);
  }

  startListeningToSignal(type);
}

function unobserveSignal(type, listener) {
  const observers = signalObservers.get(type);
  if (observers === undefined) {
    return;
  }

  for (let i = observers.length - 1; i >= 0; i--) {
    if (observers[i] === listener) {
      ArrayPrototypeSplice(observers, i, 1);
      break;
    }
  }

  if (observers.length === 0) {
    signalObservers.delete(type);
  }

  maybeStopListeningToSignal(type);
}

module.exports = {
  emitSignalObservers,
  observeSignal,
  startListeningIfSignal,
  stopListeningIfSignal,
  unobserveSignal,
};
