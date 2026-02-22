import React, {
  createContext,
  useContext,
  useMemo,
  useCallback,
  useState,
} from "react";

const LoadingCtx = createContext({
  visible: false,
  count: 0,
  increment: () => {},
  decrement: () => {},
  trackPromise: async (p) => p,
});

export function LoadingProvider({ children }) {
  const [count, setCount] = useState(0);

  const increment = useCallback(() => setCount((c) => c + 1), []);
  const decrement = useCallback(() => setCount((c) => (c > 0 ? c - 1 : 0)), []);

  const trackPromise = useCallback(
    async (p) => {
      increment();
      try {
        return await p;
      } finally {
        decrement();
      }
    },
    [increment, decrement]
  );

  const value = useMemo(
    () => ({ visible: count > 0, count, increment, decrement, trackPromise }),
    [count, increment, decrement, trackPromise]
  );

  return <LoadingCtx.Provider value={value}>{children}</LoadingCtx.Provider>;
}

export function useLoading() {
  return useContext(LoadingCtx);
}
