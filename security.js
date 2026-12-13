const jwt = require('jsonwebtoken');
const config = require('./config');

const tokenOptions = { issuer: 'secure-connect-lab4', audience: 'secure-connect-web' };
const publicUser = (user) => ({ id: user.id, username: user.username, email: user.email, role: user.role, createdAt: user.createdAt });
function signToken(user) { return jwt.sign({ sub: user.id }, config.jwtSecret, { ...tokenOptions, expiresIn: config.jwtExpiresIn }); }
async function verifyToken(token, store) {
  if (typeof token !== 'string' || !token) throw new Error('Token missing');
  const decoded = jwt.verify(token, config.jwtSecret, tokenOptions);
  const user = await store.findUserById(decoded.sub);
  if (!user) throw new Error('User not found');
  return user;
}
function auth(store) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) return res.status(401).json({ message: 'No token provided. Please log in.' });
    try { req.user = await verifyToken(match[1], store); next(); }
    catch { res.status(401).json({ message: 'Invalid or expired token. Please log in again.' }); }
  };
}
function requireRole(role) {
  return (req, res, next) => req.user.role === role ? next() : res.status(403).json({ message: 'Access denied: admin role required.' });
}
const isValidEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const rooms = Object.freeze(['general', 'development', 'random']);
module.exports = { publicUser, signToken, verifyToken, auth, requireRole, isValidEmail, rooms };
