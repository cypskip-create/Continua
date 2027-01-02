import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useAuth } from "./useAuth";

const state = new Map<string, unknown>();
/** In-memory, account-scoped tab/filter state. Does not persist drafts or secrets. */
export function usePageState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const { user } = useAuth();
  const key = `${user?.id ?? 'anonymous'}:${name}`;
  const initialRef = useRef(initial);
  initialRef.current = initial;

  const [entry, setEntry] = useState<{ key: string; value: T }>(() => ({
    key,
    value: state.has(key) ? (state.get(key) as T) : initial,
  }));

  const currentValue = entry.key === key ? entry.value : (state.has(key) ? (state.get(key) as T) : initial);
  if (entry.key !== key) {
    setEntry({ key, value: currentValue });
  }

  const update: Dispatch<SetStateAction<T>> = useCallback((next) => {
    setEntry((previous) => {
      const base = previous.key === key
        ? previous.value
        : (state.has(key) ? (state.get(key) as T) : initialRef.current);
      const resolved = typeof next === 'function' ? (next as (value: T) => T)(base) : next;
      state.set(key, resolved);
      if (previous.key === key && Object.is(previous.value, resolved)) {
        return previous;
      }
      return { key, value: resolved };
    });
  }, [key]);

  return [currentValue, update];
}
