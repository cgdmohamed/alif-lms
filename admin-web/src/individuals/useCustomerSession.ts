import { useSyncExternalStore } from 'react';

import { getCustomerSession, subscribeCustomerSession } from './api';

/** Reactive buyer session so the shared header/footer update on login, logout and refresh. */
export function useCustomerSession() {
  return useSyncExternalStore(subscribeCustomerSession, getCustomerSession, () => null);
}
