/** Reads the browser's current Web Push subscription for `/sw.js`, if any. */
export async function currentWebPushSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Token used by the server to identify the browser registration. */
export async function currentWebPushToken(): Promise<string | null> {
  return (await currentWebPushSubscription())?.endpoint ?? null;
}
