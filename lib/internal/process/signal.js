'use strict';

const {
  ArrayPrototypePush,
  ArrayPrototypeShift,
  ArrayPrototypeSlice,
  ArrayPrototypeSplice,
  FunctionPrototypeCall,
  FunctionPrototypeBind,
  SafeMap,
} = primordials;

const {
  ErrnoException,
} = require('internal/errors');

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

function emitSignal(type) {
  const passiveSnapshot = signalObservers.get(type);
  const activeSnapshot = process.rawListeners(type);
  const pendingErrors = [];

  if (passiveSnapshot !== undefined) {
    const listeners = ArrayPrototypeSlice(passiveSnapshot);
    for (let i = 0; i < listeners.length; i++) {
      try {
        FunctionPrototypeCall(listeners[i], process, type);
      } catch (err) {
        ArrayPrototypePush(pendingErrors, err);
      }
    }
  }

  if (activeSnapshot.length > 0) {
    for (let i = 0; i < activeSnapshot.length; i++) {
      FunctionPrototypeCall(activeSnapshot[i], process, type);
    }

    while (pendingErrors.length > 0) {
      const err = ArrayPrototypeShift(pendingErrors);
      process.nextTick(() => { throw err; });
    }
    return;
  }

  stopListeningToSignal(type);

  killSelfWithoutAtExit ??=
    internalBinding('process_methods')._killSelfWithoutAtExit;
  const err = killSelfWithoutAtExit(signals[type]);
  if (err) {
    throw new ErrnoException(err, 'uv_kill');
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
  observeSignal,
  startListeningIfSignal,
  stopListeningIfSignal,
  unobserveSignal,
};
