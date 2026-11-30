const jwt = require('jsonwebtoken');
const User = require('../models/User');

// ─── Verify JWT ───────────────────────────────────────────────────────────────
//
// The shop has one account and everyone who signs in has the same access, so
// there is nothing to authorise beyond "is this a real, enabled session".
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Loaded fresh on every request, so disabling the account takes effect at
    // once rather than whenever the token happens to expire.
    const user = await User.findById(decoded.userId).select('-password -loginAttempts -lockUntil');
    if (!user) return res.status(401).json({ error: 'User not found' });
    if (!user.isActive) return res.status(403).json({ error: 'This account has been disabled.' });

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Session expired. Please login again.', code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ error: 'Invalid token' });
  }
};

module.exports = { authenticate };
