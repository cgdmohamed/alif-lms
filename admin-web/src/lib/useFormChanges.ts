import { useState } from 'react';

/** Snapshot an editing session; only explicit saves advance its baseline. */
export function useFormChanges<T>(value: T, session: string | null) {
  const encoded = JSON.stringify(value);
  const [baseline, setBaseline] = useState({ session, encoded });
  // A new dialog/entity is a new editing session, not an edit to the old one.
  // React supports this guarded update of the rendering component's own state.
  if (baseline.session !== session) setBaseline({ session, encoded });
  return {
    dirty: session !== null && baseline.session === session && baseline.encoded !== encoded,
    markSaved: (savedValue: T = value) => setBaseline({ session, encoded: JSON.stringify(savedValue) }),
  };
}
