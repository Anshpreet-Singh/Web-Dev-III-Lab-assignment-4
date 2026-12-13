const path = require('node:path');
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret === 'GENERATE_WITH_NPM_RUN_SETUP' || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET is missing/weak. First run: npm run setup');
}
module.exports = {
  port: Number(process.env.PORT) || 5000,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  databaseMode: (process.env.DATABASE_MODE || 'file').toLowerCase(),
  dataFile: path.resolve(path.join(__dirname, '..'), process.env.DATA_FILE || './data/database.json'),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
  mongoDb: process.env.MONGODB_DB || 'secure_connect_lab4'
};
