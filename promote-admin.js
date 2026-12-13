const { createStore } = require('../src/store');
const email = process.argv[2]?.trim().toLowerCase();
console.log('Important: if DATABASE_MODE=file, stop the server before promoting a user, then restart it.');
if (!email || !email.includes('@')) {
  console.error('Usage: npm run promote -- student@example.com');
  process.exit(1);
}
(async () => {
  const store = createStore();
  try {
    await store.init();
    const user = await store.promoteUser(email);
    if (!user) { console.error('User not found. Sign up in the website first.'); process.exitCode = 1; }
    else console.log(`${user.email} is now an admin. Refresh the app or log back in.`);
  } finally { await store.close(); }
})().catch(err => { console.error(err.message); process.exitCode = 1; });
