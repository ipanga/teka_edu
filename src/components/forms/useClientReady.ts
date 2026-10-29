"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False in the server HTML and while React hydrates it; true once this client tree is live,
 * i.e. its event handlers are attached (React re-renders with the client value right after
 * hydration). A component first mounted later on the client is ready at once.
 */
export function useClientReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
