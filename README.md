# Web-Dev-III-Lab-assignment-4
# SecureConnect — Web Development III · Lab 4

A complete **Secure Connect and Communication Platform** matching the supplied lab assignment. Includes a modern responsive browser interface, secure server and data persistence. No React, authentication starter kit or UI component framework is used.

## Assignment checklist

- ✅ Sign up and log in with `bcrypt` password hashing
- ✅ JWT bearer tokens, authentication middleware and protected API routes
- ✅ Role-based access control (ordinary user / admin)
- ✅ Secure personal Notes API: create, list, read, update, delete
- ✅ Real-time multi-room chat through authenticated Socket.IO
- ✅ Node.js `EventEmitter` event handlers for signup, login, notes and chat
- ✅ Environment variables managed via `dotenv`
- ✅ Data persistence: file-backed JSON **or** optional MongoDB database
- ✅ Browser dashboard with notes, chat and admin overview
- ✅ Automated integration tests covering authorization, CRUD and Socket.IO

The PDF assignment allows **“MongoDB / any preferred database”**. The default file-backed store persists your data across restarts without installing MongoDB. To use MongoDB instead, follow the section below. The official MongoDB Node.js driver (`mongodb`) is used only for that database integration.

## 1. Requirements

- **Node.js 20 or later**, ideally Node.js 22 LTS; verify with `node -v`
- **VS Code**
- A browser such as Chrome or Edge
- No separate database server needed for the default setup

## 2. Run it in VS Code (Windows PowerShell or CMD)

**Step A:** Extract the ZIP and open the `Lab4_Secure_Connect_Project` folder in VS Code (**File > Open Folder**).

**Step B:** Open **Terminal > New Terminal**. Run these commands *inside the folder that contains `package.json`*:

```powershell
npm install
npm run setup
npm start
```

You should see:

```text
Secure Connect listening on http://localhost:5000
Database mode: file
Press Ctrl+C to stop.
```

**Step C:** Open **http://localhost:5000** in your browser. Choose **Create account**, register, and test notes + chat.

To stop: **Ctrl + C** in the terminal. To restart: `npm start`.

On Windows, you can also **double-click `START_WINDOWS.bat`** to install dependencies if needed, generate settings, and start the server.

Optional development mode (automatically restarts when server files change):

```powershell
npm run dev
```

> Do **not** open `public/index.html` using Live Server or `file://`. The frontend must be served by Express at **http://localhost:5000** so API calls and Socket.IO work.

## 3. Demonstrate real-time chat

1. Open http://localhost:5000 in one browser.
2. Create an account and open **Live chat**.
3. Open a different browser or an Incognito window. Create a second account.
4. In both sessions select **#general**, then send messages. Both clients receive messages instantly.
5. Restart the server to demonstrate chat history is persisted.

Rooms: **general**, **development**, and **random**. The Socket.IO endpoint authenticates the JWT: anonymous users cannot join.

## 4. Demonstrate admin access / RBAC

Users who sign up are always regular `user` accounts, even if they submit `role: admin`.

1. Register a user from the web interface using an email you control.
2. **Stop the server with Ctrl+C first** (required for the default file-backed store), then in the VS Code terminal run:

```powershell
npm run promote -- student@example.com
```

3. Restart the server with `npm start`, then reload the browser (or sign out and sign in). An **Admin panel** menu entry appears.
4. Regular users get a **403 Forbidden** response when requesting admin API endpoints.

Admin promotion is intentionally restricted to a **local CLI command**, not a public API route.

## 5. Optional: switch to MongoDB

If you want to demonstrate MongoDB/Compass specifically, have a MongoDB server (local Community Server or MongoDB Atlas) ready.

1. Run `npm run setup` if you haven't done so.
2. Edit `.env` and update:

```dotenv
DATABASE_MODE=mongodb
MONGODB_URI=mongodb://127.0.0.1:27017
MONGODB_DB=secure_connect_lab4
```

3. Start the MongoDB server, then run `npm start`.
4. Open **MongoDB Compass** and connect to `mongodb://127.0.0.1:27017`. Check `secure_connect_lab4` → `users`, `notes`, `messages`.

**Important:** MongoDB Compass is only a management client; it does not start the database server. You must have MongoDB Community Server (or Atlas) available. Data from the file-based store is **not automatically migrated** when changing `DATABASE_MODE`.

## 6. Run the automated tests

```powershell
npm test
```

Covers signup validation, duplicate accounts, bcrypt + JWT login, protected routes, per-user note ownership, full CRUD, RBAC, Socket.IO token authentication, room messaging and chat persistence.

## 7. API reference (Postman)

An import-ready collection is included at `postman/SecureConnect_Lab4.postman_collection.json`. Import this file into Postman and run **Signup**, then **Login**. The login request automatically saves `{{token}}` for subsequent requests. A demo email can be reused after registering; signup returns 409 on duplicates.

Base address: `http://localhost:5000`

| Method | Endpoint | Authentication | Purpose |
|:--|:--|:--|:--|
| GET | `/api/health` | Public | Server status |
| POST | `/api/auth/signup` | Public | Create a user |
| POST | `/api/auth/login` | Public | Receive JWT token |
| GET | `/api/auth/me` | JWT | Current user profile |
| GET | `/api/notes` | JWT | List own notes |
| GET | `/api/notes/:id` | JWT | Read own note |
| POST | `/api/notes` | JWT | Create a note |
| PUT | `/api/notes/:id` | JWT | Update own note |
| DELETE | `/api/notes/:id` | JWT | Delete own note |
| GET | `/api/chat/history?room=general` | JWT | Last 50 messages |
| GET | `/api/admin/stats` | Admin JWT | Total counts |
| GET | `/api/admin/users` | Admin JWT | Safe user directory |

**Sample request — signup:**

```http
POST http://localhost:5000/api/auth/signup
Content-Type: application/json

{
  "username": "Alex",
  "email": "alex@example.com",
  "password": "StrongPass123!"
}
```

**Sample request — login:**

```http
POST http://localhost:5000/api/auth/login
Content-Type: application/json

{
  "email": "alex@example.com",
  "password": "StrongPass123!"
}
```

Copy the `token` from the login response and use it for protected requests:

```http
Authorization: Bearer YOUR_JWT_TOKEN
```

**Sample request — create note:**

```http
POST http://localhost:5000/api/notes
Authorization: Bearer YOUR_JWT_TOKEN
Content-Type: application/json

{
  "title": "My First Note",
  "content": "This is a private note for Web Dev III Lab 4."
}
```

Expected responses: signup `201`, successful note creation `201`, unauthenticated notes request `401`, unauthorized admin route `403`. A user requesting another user's note receives `404` (doesn't reveal note existence).

### Socket.IO events

Client → server:
- `room:join` (room string, acknowledgment callback)
- `chat:send` (`{room, text}`, acknowledgment callback)
- `chat:typing` (room string)

Server → client:
- `chat:new` (saved message)
- `chat:presence` (`{room, count}`)
- `chat:typing` (`{room, username}`)

Connect with `{ auth: { token: 'YOUR_JWT_TOKEN' } }`. Rooms are validated and joining is mandatory before sending messages.

## 8. Folder structure

```text
Lab4_Secure_Connect_Project/
├── server.js                  Main Express API + Socket.IO server
├── src/
│   ├── config.js              dotenv and configuration
│   ├── store.js               file / MongoDB persistence
│   ├── security.js            JWT, auth middleware, RBAC
│   └── events.js              Node EventEmitter listeners
├── public/
│   ├── index.html             Responsive web interface
│   ├── styles.css             UI styling
│   └── app.js                 Frontend API + Socket.IO logic
├── scripts/
│   ├── setup.js               Generate secure .env file
│   └── promote-admin.js       Promote a registered user locally
├── test/
│   └── integration.test.js    Automated backend tests
├── data/                      Private persistent JSON file (on first run)
├── postman/                   Import-ready API test collection
├── START_WINDOWS.bat           One-click Windows first-run helper
├── .env.example               Environment configuration template
├── .gitignore                 Excludes secrets and runtime data
├── package.json
└── README.md
```

## 9. Frequent problems

- **`npm is not recognized`** → Install Node.js 20+ and restart VS Code.
- **`JWT_SECRET is missing/weak`** → Run `npm run setup` from the project root.
- **`Cannot reach the server`** → Run `npm start` and open `http://localhost:5000`.
- **`EADDRINUSE: address already in use 5000`** → Stop any other service on port 5000, or change `PORT=5001` in `.env`, then open `http://localhost:5001`.
- **MongoDB connection timeout** → Start MongoDB Community Server or switch `DATABASE_MODE=file` in `.env`.
- **`401 Invalid or expired token`** → Log out and back in. Tokens expire after 12 hours.
- **Chat not updating** → Open the app through Express (not Live Server), then check that both users joined the same room.
- **Admin panel missing** → Sign up first, stop the server, run `npm run promote -- your@email.com`, start it again, then refresh or log in again.
- **`npm audit` warnings** → Inspect with `npm audit`; avoid `npm audit fix --force` blindly because it can introduce breaking changes.

## Security notes

- Passwords are hashed with bcrypt (12 rounds), not stored as plaintext.
- JWT tokens expire; authentication checks the current user in persistent storage.
- The app uses origin-local requests, basic security headers, input limits, auth rate limiting and server-side note ownership checks.
- Session token is held in browser `sessionStorage`; closing the browser session requires a fresh login.
- Chat messages are **authenticated and stored, but not end-to-end encrypted**. Don't claim otherwise in a demonstration.
- File mode is for **local coursework**, not multi-instance production deployment; use a production-grade database and TLS if hosting publicly.

## Submission / demo guidance

Show the instructor: **(1)** signup + bcrypt, **(2)** JWT returned by login, **(3)** `401` on `/api/notes` without token, **(4)** CRUD notes with authorized token, **(5)** `403` on admin endpoint for regular user, **(6)** messages arriving across two browser sessions, and **(7)** EventEmitter and Socket.IO console logs.
