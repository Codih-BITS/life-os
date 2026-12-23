// Reminders on this device, and putting LIFE OS on its home screen.
import { call } from './store.js';

let installer = null; // Chrome's offer to install, kept until someone asks for it
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; });
export const canInstall = () => !!installer;
export async function install() { const offer = installer; installer = null; await offer.prompt(); }

export const canRemind = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function thisDevice() {
  const worker = canRemind && await navigator.serviceWorker.getRegistration();
  return worker ? worker.pushManager.getSubscription() : null;
}

export async function turnOn(key) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for LIFE OS. Allow them in your browser’s site settings, then try again.');
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscribe = () => pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const subscription = await subscribe().catch(async () => {
    await (await pushManager.getSubscription())?.unsubscribe(); // one made with an older key gets in the way
    return subscribe();
  }).catch(() => { throw new Error('This browser could not set up reminders.'); });
  try { await call('POST', 'reminders', { subscription: subscription.toJSON(), first: true }); } catch (e) {
    await subscription.unsubscribe(); // or this page would say reminders are on while none can arrive
    throw e;
  }
}

export async function turnOff() {
  const subscription = await thisDevice();
  if (!subscription) return;
  await call('DELETE', 'reminders', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
