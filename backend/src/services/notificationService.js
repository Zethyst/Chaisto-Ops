const admin = require('firebase-admin');
const User = require('../models/User');
const Notification = require('../models/Notification');

let firebaseReady = false;
try {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    }),
  });
  firebaseReady = true;
} catch (err) {
  if (err.code === 'app/duplicate-app') firebaseReady = true;
  else console.error('Firebase init error:', err.message);
}

// Push is best-effort and resolved per call, never at import time: with no
// Firebase credentials `admin.messaging()` throws, and at module scope that
// took the whole API down at boot. Everything in-app reads the stored
// Notification rows, so those must be written even when no push can be sent.
function messaging() {
  if (!firebaseReady) return null;
  try {
    return admin.messaging();
  } catch (err) {
    console.error('FCM unavailable:', err.message);
    firebaseReady = false;
    return null;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function pushToToken(token, title, body, data = {}) {
  const fcm = messaging();
  if (!token || !fcm) return;
  try {
    await fcm.send({
      token,
      notification: { title, body },
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
      android: { priority: 'high', notification: { sound: 'default', channelId: 'chaisto-ops-default' } },
      apns: { payload: { aps: { sound: 'default', badge: 1 } } },
    });
  } catch (err) {
    if (!err.message?.includes('registration-token-not-registered')) {
      console.error('FCM push error:', err.message);
    }
  }
}

async function saveAndPushToUser(userId, type, title, body, data = {}) {
  try {
    await Notification.create({ userId, type, title, message: body, data, read: false });
    const user = await User.findById(userId).select('fcmToken');
    if (user?.fcmToken) await pushToToken(user.fcmToken, title, body, data);
  } catch (err) {
    console.error('saveAndPushToUser error:', err.message);
  }
}

// Everyone who can sign in shares one account, so "notify the shop" is just
// every enabled account.
async function saveAndPushToShop(type, title, body, data = {}) {
  try {
    const users = await User.find({ isActive: true }).select('_id fcmToken');
    await Promise.all(users.map((u) =>
      Notification.create({ userId: u._id, type, title, message: body, data, read: false })
    ));

    const fcm = messaging();
    const tokens = users.map((u) => u.fcmToken).filter(Boolean);
    if (!fcm || !tokens.length) return;

    const BATCH = 500;
    for (let i = 0; i < tokens.length; i += BATCH) {
      try {
        await fcm.sendEachForMulticast({
          tokens: tokens.slice(i, i + BATCH),
          notification: { title, body },
          data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
          android: { priority: 'high' },
        });
      } catch (err) {
        console.error('FCM multicast error:', err.message);
      }
    }
  } catch (err) {
    console.error('saveAndPushToShop error:', err.message);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

const notificationService = {
  notifyLowStock: async (itemName, currentStock, unit) => {
    await saveAndPushToShop(
      'low_stock',
      '📦 Low Stock Alert',
      `${itemName} is running low — only ${currentStock} ${unit} left on the rack.`,
      { type: 'low_stock' },
    );
  },
};

module.exports = notificationService;
