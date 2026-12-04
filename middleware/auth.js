const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function auth(req, res, next) {
  const authorization = req.headers.authorization;

  if (!authorization || !authorization.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authorization.slice(7);
  let verifiedToken;

  try {
    verifiedToken = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  if (!verifiedToken.id || !verifiedToken.role) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const user = await User.findById(verifiedToken.id);

    if (!user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (user.isBlocked) {
      return res.status(403).json({ error: 'Account is blocked' });
    }

    if (user.role !== verifiedToken.role) {
      return res.status(401).json({ error: 'Please log in again' });
    }

    req.userId = verifiedToken.id;
    req.userRole = verifiedToken.role;

    return next();
  } catch (error) {
    return res.status(500).json({ error: 'Authentication check failed' });
  }
};