const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// Rate limiting: 10 attempts per 15 min per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
  standardHeaders: true,
});

// The session does not expire. The shop runs on patchy signal and has no
// reason to type a password twice a day, and an 8-hour token meant being
// signed out mid-shift.
//
// Access is still revocable at any moment, and immediately: every request
// loads the account afresh and refuses a disabled one (see
// middleware/auth.js). The token identifies the account; it does not, on its
// own, keep it alive. `JWT_EXPIRES_IN` is deliberately not read here — a stale
// value in the deploy environment would quietly reintroduce the logouts this
// removes.
const signToken = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET);

// ─── POST /auth/login ─────────────────────────────────────────────────────────
router.post('/login', loginLimiter, [
  body('phone').matches(/^\d{10}$/).withMessage('Invalid phone number'),
  body('password').isLength({ min: 6 }).withMessage('Password too short'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const { phone, password } = req.body;

  try {
    const user = await User.findOne({ phone }).select('+password +loginAttempts +lockUntil');
    if (!user) return res.status(401).json({ error: 'Invalid phone number or password' });

    if (user.isLocked) {
      const minutes = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(423).json({ error: `Account locked. Try again in ${minutes} minute(s).` });
    }

    if (!user.isActive) return res.status(403).json({ error: 'This account has been disabled.' });

    const passwordMatch = await user.comparePassword(password);
    if (!passwordMatch) {
      await user.incLoginAttempts();
      return res.status(401).json({ error: 'Invalid phone number or password' });
    }

    // Reset login attempts on success
    await User.findByIdAndUpdate(user._id, {
      $set: { loginAttempts: 0, lastLogin: new Date(), lastLoginIp: req.ip },
      $unset: { lockUntil: 1 },
    });

    const token = signToken(user._id);

    // Update FCM token if provided
    if (req.body.fcmToken) {
      await User.findByIdAndUpdate(user._id, { fcmToken: req.body.fcmToken });
    }

    res.json({ token, user: user.toSafeObject() });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ─── GET /auth/me ─────────────────────────────────────────────────────────────
router.get('/me', authenticate, async (req, res) => {
  res.json(req.user.toSafeObject ? req.user.toSafeObject() : req.user);
});

// ─── POST /auth/logout ────────────────────────────────────────────────────────
router.post('/logout', authenticate, async (req, res) => {
  // Clear FCM token on logout so no more push notifications
  await User.findByIdAndUpdate(req.user._id, { $unset: { fcmToken: 1 } });
  res.json({ message: 'Logged out successfully' });
});

// ─── POST /auth/change-password ───────────────────────────────────────────────
router.post('/change-password', authenticate, [
  body('oldPassword').notEmpty(),
  body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
], async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  try {
    const user = await User.findById(req.user._id).select('+password');
    const match = await user.comparePassword(oldPassword);
    if (!match) return res.status(400).json({ error: 'Old password incorrect' });

    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    console.error('[auth] POST /change-password failed', err.message);
    res.status(500).json({ error: 'Could not change password' });
  }
});

// ─── PATCH /auth/profile ──────────────────────────────────────────────────────
// The shop's own name and picture, shown in Settings.
router.patch('/profile', authenticate, [
  body('name').optional().trim().isLength({ min: 1, max: 80 }),
  body('profilePhoto').optional().isString(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  const updates = {};
  if (req.body.name?.trim()) updates.name = req.body.name.trim();
  if (typeof req.body.profilePhoto === 'string') updates.profilePhoto = req.body.profilePhoto;

  try {
    const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true });
    res.json(user.toSafeObject());
  } catch (err) {
    console.error('[auth] PATCH /profile failed', err.message);
    res.status(500).json({ error: 'Could not update the profile' });
  }
});

// ─── PATCH /auth/fcm-token ────────────────────────────────────────────────────
router.patch('/fcm-token', authenticate, [
  body('fcmToken').notEmpty().withMessage('FCM token required'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  try {
    await User.findByIdAndUpdate(req.user._id, { fcmToken: req.body.fcmToken });
    res.json({ success: true });
  } catch (err) {
    console.error('[auth] PATCH /fcm-token failed', err.message);
    res.status(500).json({ error: 'Could not update FCM token' });
  }
});

module.exports = router;
