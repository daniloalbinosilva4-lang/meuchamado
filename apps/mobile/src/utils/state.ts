import React from 'react';

function hasReactDispatcher(): boolean {
  try {
    const r = React as any;
    // React 19+ Hook dispatcher
    if (r.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE?.H) {
      return true;
    }
    // React 18 Hook dispatcher
    if (r.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED?.ReactCurrentDispatcher?.current) {
      return true;
    }
    // Shared internals fallback if present
    if (r._ReactSharedInternals?.H) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function safeUseState<T>(initialValue: T | (() => T)): [T, (val: React.SetStateAction<T>) => void] {
  if (hasReactDispatcher()) {
    return React.useState<T>(initialValue);
  }

  let current = typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue;
  const setter = (update: React.SetStateAction<T>) => {
    current = typeof update === 'function' ? (update as (prev: T) => T)(current) : update;
  };
  return [current, setter];
}

export function safeUseEffect(effect: React.EffectCallback, deps?: React.DependencyList): void {
  if (hasReactDispatcher()) {
    React.useEffect(effect, deps);
  }
}

export function safeUseMemo<T>(factory: () => T, deps?: React.DependencyList): T {
  if (hasReactDispatcher()) {
    return React.useMemo<T>(factory, deps || []);
  }
  return factory();
}
