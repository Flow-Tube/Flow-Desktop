import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const remembered = new Map<string, unknown>();

/**
 * `useState` whose value outlives the page for as long as the app runs, so coming back to the
 * page, by Back or from the side rail, finds it as it was left (#912). Kept in memory only.
 */
export function useRememberedState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (remembered.has(key) ? (remembered.get(key) as T) : initial));
  useEffect(() => {
    remembered.set(key, value);
  }, [key, value]);
  return [value, setValue];
}
