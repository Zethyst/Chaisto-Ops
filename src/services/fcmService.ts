import { PermissionsAndroid, Platform } from 'react-native';
import { notificationService } from './notificationService';

/**
 * The channel the manifest points Firebase at.
 *
 * `default_notification_channel_id` names `chaisto-ops-default`, and nothing
 * ever created it — so Android quietly posted into a channel of its own
 * called `fcm_fallback_notification_channel`, labelled "Miscellaneous". The
 * shopkeeper could not find the app's notifications in settings to turn the
 * sound up, because the channel they were looking for did not exist.
 */
const CHANNEL_ID = 'chaisto-ops-default';

// Lazy-load to avoid crashes when Firebase isn't fully configured
let messagingModule: any = null;
const getMessaging = () => {
  if (!messagingModule) {
    try {
      messagingModule = require('@react-native-firebase/messaging').default;
    } catch {
      return null;
    }
  }
  return messagingModule;
};

export const fcmService = {
  /**
   * Asks for permission to show notifications.
   *
   * Android needed this and did not do it. From Android 13 a notification is
   * dropped by the system unless POST_NOTIFICATIONS has been granted at
   * runtime, and this returned `true` without asking — so every push arrived
   * at the phone, was handed to the app by Firebase, and was then thrown away
   * before anyone saw it. Nothing in the logs said so on either side: the
   * server reported a successful send and the device reported a received
   * message. Verified on an emulator, where granting the permission by hand
   * made the same alert appear immediately.
   */
  async requestPermission(): Promise<boolean> {
    const messaging = getMessaging();
    if (!messaging) return false;
    try {
      if (Platform.OS === 'ios') {
        const status = await messaging().requestPermission();
        return (
          status === messaging.AuthorizationStatus.AUTHORIZED ||
          status === messaging.AuthorizationStatus.PROVISIONAL
        );
      }

      // Below 33 the permission is granted at install time and the constant
      // does not exist, so asking would throw.
      // Platform.Version is typed as string|number because iOS reports a
      // string; on Android it is always the API level as a number.
      if (Number(Platform.Version) >= 33) {
        const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
        if (await PermissionsAndroid.check(permission)) return true;
        const result = await PermissionsAndroid.request(permission);
        return result === PermissionsAndroid.RESULTS.GRANTED;
      }
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Creates the channel the manifest names, so alerts land somewhere the
   * shopkeeper can actually find and configure. Safe to call repeatedly —
   * Android ignores a channel that already exists.
   */
  ensureChannel(): void {
    if (Platform.OS !== 'android') return;
    try {
      // The library is CommonJS — `module.exports = Notifications` — so there
      // is no `.default`. Reading one gave undefined, the call threw, and the
      // catch below swallowed it: the channel was never created and nothing
      // anywhere said so.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require('react-native-push-notification');
      const PushNotification = mod.default ?? mod;
      PushNotification.createChannel(
        {
          channelId: CHANNEL_ID,
          channelName: 'Shop alerts',
          channelDescription: 'Low stock, bills and staff reminders',
          importance: 4,       // heads-up: a counter needs to see these
          vibrate: true,
        },
        () => {},
      );
    } catch {
      // The library is not linked in this build; the fallback channel stands
    }
  },

  async getToken(): Promise<string | null> {
    const messaging = getMessaging();
    if (!messaging) return null;
    try {
      return await messaging().getToken();
    } catch {
      return null;
    }
  },

  async registerToken(): Promise<void> {
    // The channel first: a notification arriving before it exists would land
    // in Android's fallback one and stay there.
    fcmService.ensureChannel();
    const granted = await fcmService.requestPermission();
    if (!granted) return;
    const token = await fcmService.getToken();
    if (token) {
      try {
        await notificationService.updateFCMToken(token);
      } catch {
        // Fails silently — token will be registered next launch
      }
    }
  },

  onMessage(handler: (notification: { title?: string; body?: string; data?: any }) => void) {
    const messaging = getMessaging();
    if (!messaging) return () => {};
    return messaging().onMessage(async (msg: any) => {
      handler({
        title: msg.notification?.title,
        body: msg.notification?.body,
        data: msg.data,
      });
    });
  },

  setupBackgroundHandler() {
    const messaging = getMessaging();
    if (!messaging) return;
    try {
      messaging().setBackgroundMessageHandler(async () => {});
    } catch {}
  },
};
