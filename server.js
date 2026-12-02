const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

// ===================== DATA =====================
let db = {
  users: {},          // id -> user object
  messages: {},       // chatId -> [messages]
  friendRequests: []  // {from, to, status}
};

// Load existing data
if (fs.existsSync(DATA_FILE)) {
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    console.log('Could not load data.json, starting fresh');
  }
}

function saveDB() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

// Special passwords from the plan
const SPECIAL = {
  entry: 'Drill',
  developer: 'Hole',
  creator: 'Doom',
  video: ['Bluey', 'Pottah']
};

// ===================== HELPERS =====================
function createUser(username, password, rank = 'common') {
  const id = uuidv4();
  const user = {
    id,
    username,
    password,
    rank,
    profilePic: null,
    friends: [],
    online: false,
    createdAt: Date.now(),
    locked: false,
    removed: false
  };
  db.users[id] = user;
  saveDB();
  return user;
}

function findUserByUsername(username) {
  return Object.values(db.users).find(u => 
    u.username.toLowerCase() === username.toLowerCase()
  );
}

function getChatId(user1, user2) {
  return [user1, user2].sort().join('_');
}

// ===================== STATIC FILES =====================
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// ===================== API =====================

// Signup
app.post('/api/signup', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
  if (findUserByUsername(username)) return res.status(400).json({ error: 'Username taken' });

  const user = createUser(username, password, 'common');
  res.json({ success: true, user: sanitize(user) });
});

// Login
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;

  // Special Creator login
  if (password === SPECIAL.creator) {
    let user = findUserByUsername(username) || createUser(username || 'Creator', password, 'creator');
    user.rank = 'creator';
    saveDB();
    return res.json({ success: true, user: sanitize(user) });
  }

  // Special Developer login
  if (password === SPECIAL.developer) {
    let user = findUserByUsername(username) || createUser(username || 'Developer', password, 'developer');
    user.rank = 'developer';
    saveDB();
    return res.json({ success: true, user: sanitize(user) });
  }

  const user = findUserByUsername(username);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  if (user.locked) return res.status(403).json({ error: 'Account locked after 3 wrong attempts' });
  if (user.removed) return res.status(403).json({ error: 'Account removed', removed: true });

  if (user.password !== password && password !== SPECIAL.entry) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  res.json({ success: true, user: sanitize(user) });
});

// Download .sav file
app.get('/api/sav/:userId', (req, res) => {
  const user = db.users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'User not found' });

  const savData = {
    user: sanitize(user),
    friends: user.friends,
    messages: {}
  };

  // Collect all chats this user is part of
  Object.keys(db.messages).forEach(chatId => {
    if (chatId.includes(user.id)) {
      savData.messages[chatId] = db.messages[chatId];
    }
  });

  res.setHeader('Content-Disposition', `attachment; filename="${user.username}.sav"`);
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(savData, null, 2));
});

function sanitize(user) {
  const { password, ...safe } = user;
  return safe;
}

// ===================== SOCKET.IO =====================
const onlineUsers = new Map(); // socketId -> userId

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // User authenticates after login
  socket.on('authenticate', (userId) => {
    const user = db.users[userId];
    if (!user) return;

    onlineUsers.set(socket.id, userId);
    user.online = true;
    socket.userId = userId;
    socket.join(userId); // personal room

    // Join all friend chat rooms
    user.friends.forEach(friendId => {
      const chatId = getChatId(userId, friendId);
      socket.join(chatId);
    });

    // Notify others
    io.emit('user-online', { userId, username: user.username });
    broadcastUserList();
  });

  // Get all users (for chat list)
  socket.on('get-users', () => {
    const list = Object.values(db.users)
      .filter(u => !u.removed)
      .map(u => ({
        id: u.id,
        username: u.username,
        rank: u.rank,
        profilePic: u.profilePic,
        online: u.online || false
      }));
    socket.emit('users-list', list);
  });

  // Send friend request
  socket.on('friend-request', ({ toUserId }) => {
    const fromId = socket.userId;
    if (!fromId || fromId === toUserId) return;

    const exists = db.friendRequests.find(r => 
      r.from === fromId && r.to === toUserId && r.status === 'pending'
    );
    if (exists) return;

    db.friendRequests.push({
      id: uuidv4(),
      from: fromId,
      to: toUserId,
      status: 'pending',
      createdAt: Date.now()
    });
    saveDB();

    // Notify target
    io.to(toUserId).emit('friend-request-received', {
      from: sanitize(db.users[fromId])
    });
  });

  // Accept friend request
  socket.on('accept-friend', ({ fromUserId }) => {
    const toId = socket.userId;
    const req = db.friendRequests.find(r => 
      r.from === fromUserId && r.to === toId && r.status === 'pending'
    );
    if (!req) return;

    req.status = 'accepted';

    // Add to friends lists
    db.users[fromUserId].friends.push(toId);
    db.users[toId].friends.push(fromUserId);

    const chatId = getChatId(fromUserId, toId);
    if (!db.messages[chatId]) db.messages[chatId] = [];

    saveDB();

    // Both join the chat room
    socket.join(chatId);
    io.to(fromUserId).emit('friend-accepted', { userId: toId });
    io.to(toId).emit('friend-accepted', { userId: fromUserId });

    broadcastUserList();
  });

  // Send message
  socket.on('send-message', ({ toUserId, text, type = 'text' }) => {
    const fromId = socket.userId;
    if (!fromId) return;

    const chatId = getChatId(fromId, toUserId);
    if (!db.messages[chatId]) db.messages[chatId] = [];

    const message = {
      id: uuidv4(),
      from: fromId,
      text,
      type,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };

    db.messages[chatId].push(message);
    saveDB();

    // Send to both users in the chat
    io.to(chatId).emit('new-message', {
      chatId,
      message,
      fromUser: sanitize(db.users[fromId])
    });
  });

  // Get chat history
  socket.on('get-messages', ({ withUserId }) => {
    const chatId = getChatId(socket.userId, withUserId);
    socket.emit('chat-history', {
      chatId,
      messages: db.messages[chatId] || []
    });
  });

  // Admin: remove user
  socket.on('admin-remove-user', ({ targetId }) => {
    const admin = db.users[socket.userId];
    if (!admin || (admin.rank !== 'developer' && admin.rank !== 'creator')) return;

    if (db.users[targetId]) {
      db.users[targetId].removed = true;
      saveDB();
      io.to(targetId).emit('you-were-removed', { message: 'Fuck you!' });
      broadcastUserList();
    }
  });

  // Admin: change passwords (Creator only for some)
  socket.on('admin-change-password', ({ type, newPass }) => {
    const admin = db.users[socket.userId];
    if (!admin) return;

    if (type === 'entry' && (admin.rank === 'developer' || admin.rank === 'creator')) {
      SPECIAL.entry = newPass;
      io.emit('system-notification', 'Developer has changed settings...');
    }
    if (type === 'developer' && admin.rank === 'creator') {
      SPECIAL.developer = newPass;
      io.emit('system-notification', 'Creator has changed developer password');
    }
  });

  // Disconnect

  // ========== VIDEO CALL SIGNALING ==========
  socket.on("video-offer", ({ to, offer }) => {
    io.to(to).emit("video-offer", { from: socket.userId, offer });
  });

  socket.on("video-answer", ({ to, answer }) => {
    io.to(to).emit("video-answer", { answer });
  });

  socket.on("ice-candidate", ({ to, candidate }) => {
    io.to(to).emit("ice-candidate", { candidate });
  });

  socket.on("end-call", ({ to }) => {
    io.to(to).emit("end-call");
  });

  socket.on('disconnect', () => {
    const userId = onlineUsers.get(socket.id);
    if (userId && db.users[userId]) {
      db.users[userId].online = false;
      onlineUsers.delete(socket.id);
      io.emit('user-offline', { userId });
      broadcastUserList();
    }
    console.log('User disconnected:', socket.id);
  });

  function broadcastUserList() {
    const list = Object.values(db.users)
      .filter(u => !u.removed)
      .map(u => ({
        id: u.id,
        username: u.username,
        rank: u.rank,
        profilePic: u.profilePic,
        online: u.online || false
      }));
    io.emit('users-list', list);
  }
});

// ===================== START =====================
server.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  FTC legend is running!`);
  console.log(`  Open: http://localhost:${PORT}`);
  console.log(`========================================\n`);
});
