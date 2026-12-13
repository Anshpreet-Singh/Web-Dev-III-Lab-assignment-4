const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const location = path.join(root, '.env');
if (fs.existsSync(location)) {
  console.log('.env already exists; leaving your settings and secret unchanged.');
} else {
  const template = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(location, template.replace('GENERATE_WITH_NPM_RUN_SETUP', secret), { mode: 0o600, flag: 'wx' });
  console.log('Created .env with a unique random JWT secret.');
}
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
console.log('Ready. Run: npm start');
