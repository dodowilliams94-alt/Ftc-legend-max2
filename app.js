// ===================== FTC LEGEND - CLIENT (Video + Voice + localStorage) =====================

let socket = null;
let currentUser = null;
let currentChatUser = null;
let allUsers = [];
let videoUnlocked = localStorage.getItem('ftc_video_unlocked') === 'true';

// WebRTC
let localStream = null;
let peerConnection = null;
let currentCallUserId = null;
let pendingOffer = null;

const rtcConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// Voice recording
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

const NOTE_SUBJECTS = [
  { title: "English", teacher: "Mrs. Ayotola", icon: "fa-book" },
  { title: "Maths", teacher: "Mr. Kayali", icon: "fa-calculator" },
  { title: "Music", teacher: "Who cares ☹️", icon: "fa-music" },
  { title: "ICT", teacher: "I don't know", icon: "fa-laptop-code" },
  { title: "Basic Science", teacher: "Mr. Samu Alajo", icon: "fa-flask" },
  { title: "Civic", teacher: "Mrs. Mature", icon: "fa-landmark" },
  { title: "Miscellaneous", teacher: "Add your own", icon: "fa-plus" }
];

const AI_NAMES = {
  "covenant": "Dada",
  "joel": "the haircut does not fit you",
  "lilian": "Were girl",
  "divine joy": "Mrs. Streamlined",
  "emmanuel": "Gay Overlord"
};

// ===================== LOCAL STORAGE =====================
function saveLocalAccount(user) {
  localStorage.setItem('ftc_current_user', JSON.stringify(user));
}
function loadLocalAccount() {
  try {
    return JSON.parse(localStorage.getItem('ftc_current_user'));
  } catch { return null; }
}
function clearLocalAccount() {
  localStorage.removeItem('ftc_current_user');
}

// ===================== AUTH =====================
function showSignup() {
  document.getElementById('login-form').classList.add('hidden');
  document.getElementById('signup-form').classList.remove('hidden');
  document.getElementById('auth-error').textContent = '';
}
function showLogin() {
  document.getElementById('signup-form').classList.add('hidden');
  document.getElementById('login-form').classList.remove('hidden');
  document.getElementById('auth-error').textContent = '';
}

async function handleSignup() {
  const username = document.getElementById('signup-username').value.trim();
  const password = document.getElementById('signup-password').value;
  if (!username || !password) return showAuthError('Fill all fields');

  try {
    const res = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok) return showAuthError(data.error || 'Signup failed');
    currentUser = data.user;
    saveLocalAccount(currentUser);
    startLoading();
  } catch (e) {
    showAuthError('Server not reachable');
  }
}

async function handleLogin() {
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  if (!username || !password) return showAuthError('Fill all fields');

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (data.removed) return showRemovedModal(username);
    if (!res.ok) return showAuthError(data.error || 'Login failed');
    currentUser = data.user;
    saveLocalAccount(currentUser);
    startLoading();
  } catch (e) {
    const local = loadLocalAccount();
    if (local && local.username.toLowerCase() === username.toLowerCase()) {
      currentUser = local;
      startLoading();
      showToast('Loaded saved account from this browser');
    } else {
      showAuthError('Server not reachable');
    }
  }
}

function showAuthError(msg) {
  document.getElementById('auth-error').textContent = msg;
}

// ===================== LOADING =====================
function startLoading() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('loading-screen').classList.remove('hidden');
  document.getElementById('load-name').textContent = currentUser.username;

  const bar = document.getElementById('progress-bar');
  const text = document.getElementById('progress-text');
  let p = 1;
  const timer = setInterval(() => {
    p++;
    bar.style.width = p + '%';
    text.textContent = p + '%';
    if (p >= 100) {
      clearInterval(timer);
      setTimeout(() => {
        document.getElementById('loading-screen').classList.add('hidden');
        initApp();
      }, 300);
    }
  }, 280);
}

// ===================== INIT =====================
function initApp() {
  document.getElementById('app').classList.remove('hidden');
  updateProfile();
  renderNotes();
  if (videoUnlocked) {
    document.getElementById('video-gate').classList.add('hidden');
    document.getElementById('video-content').classList.remove('hidden');
  }
  connectSocket();
}

function connectSocket() {
  socket = io();

  socket.on('connect', () => {
    socket.emit('authenticate', currentUser.id);
    socket.emit('get-users');
  });

  socket.on('users-list', (list) => {
    allUsers = list;
    renderChatList();
    renderVideoFriends();
    updateOnlineCount();
  });

  socket.on('new-message', ({ message, fromUser }) => {
    if (currentChatUser && (message.from === currentChatUser.id || message.from === currentUser.id)) {
      appendMessage(message, message.from === currentUser.id);
    } else {
      showToast('New message from ' + fromUser.username);
    }
  });

  socket.on('friend-request-received', ({ from }) => showToast(from.username + ' sent you a friend request'));
  socket.on('friend-accepted', () => { showToast('Friend request accepted!'); socket.emit('get-users'); });
  socket.on('you-were-removed', ({ message }) => { alert(message); logout(); });
  socket.on('system-notification', (msg) => showToast(msg));
  socket.on('user-online', () => socket.emit('get-users'));
  socket.on('user-offline', () => socket.emit('get-users'));

  // Video signaling
  socket.on('video-offer', ({ from, offer }) => {
    currentCallUserId = from;
    pendingOffer = offer;
    const name = (allUsers.find(u => u.id === from) || {}).username || 'Someone';
    document.getElementById('caller-name').textContent = name;
    document.getElementById('incoming-call').classList.remove('hidden');
  });

  socket.on('video-answer', async ({ answer }) => {
    if (peerConnection) {
      await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
    }
  });

  socket.on('ice-candidate', async ({ candidate }) => {
    if (peerConnection && candidate) {
      try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); } catch(e){}
    }
  });

  socket.on('end-call', () => {
    cleanupCall();
    showToast('Call ended');
  });
}

// ===================== UI =====================
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + tab).classList.add('active');
  document.querySelector('[data-tab="' + tab + '"]').classList.add('active');
}

function updateProfile() {
  document.getElementById('my-username').textContent = currentUser.username;
  const rankEl = document.getElementById('my-rank');
  rankEl.textContent = currentUser.rank;
  rankEl.className = 'rank-badge ' + currentUser.rank;
  if (currentUser.rank === 'developer' || currentUser.rank === 'creator') {
    document.getElementById('dev-settings').classList.remove('hidden');
  }
  if (currentUser.rank === 'creator') {
    document.getElementById('creator-settings').classList.remove('hidden');
  }
}

function updateOnlineCount() {
  const online = allUsers.filter(u => u.online).length;
  document.getElementById('online-count').textContent = online + ' online';
}

// ===================== CHATS =====================
function renderChatList() {
  const list = document.getElementById('chat-list');
  list.innerHTML = '';

  const aiItem = document.createElement('div');
  aiItem.className = 'list-item';
  aiItem.innerHTML = '<div class="profile-pic-small"><i class="fas fa-robot"></i></div><div class="list-item-info"><h4>Carrot AI</h4><p>Always here for you</p></div><span class="rank-badge developer">AI</span>';
  aiItem.onclick = openAIChat;
  list.appendChild(aiItem);

  allUsers.filter(u => u.id !== currentUser.id).forEach(user => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = '<div class="profile-pic-small">' + (user.profilePic ? '<img src="'+user.profilePic+'">' : '<i class="fas fa-user"></i>') + '</div><div class="list-item-info"><h4>' + user.username + (user.online ? ' 🟢' : '') + '</h4><p>' + user.rank + '</p></div><span class="rank-badge ' + user.rank + '">' + user.rank + '</span>';
    item.onclick = () => openChat(user);
    list.appendChild(item);
  });
}

function openChat(user) {
  currentChatUser = user;
  document.getElementById('chat-window').classList.remove('hidden');
  document.getElementById('chat-user-name').textContent = user.username;
  document.getElementById('chat-user-status').textContent = user.online ? 'online' : 'offline';
  document.getElementById('messages').innerHTML = '';
  socket.emit('get-messages', { withUserId: user.id });
  socket.once('chat-history', ({ messages }) => {
    messages.forEach(m => appendMessage(m, m.from === currentUser.id));
  });
}

function openAIChat() {
  currentChatUser = { id: 'ai', username: 'Carrot AI' };
  document.getElementById('chat-window').classList.remove('hidden');
  document.getElementById('chat-user-name').textContent = 'Carrot AI';
  document.getElementById('chat-user-status').textContent = 'always online';
  document.getElementById('messages').innerHTML = '';
  const special = AI_NAMES[currentUser.username.toLowerCase()] || currentUser.username;
  appendMessage({ text: 'Hello ' + special + '! I am Carrot AI.', time: 'now' }, false);
}

function closeChat() {
  document.getElementById('chat-window').classList.add('hidden');
  currentChatUser = null;
}

function appendMessage(msg, sent) {
  const div = document.createElement('div');
  div.className = 'message ' + (sent ? 'sent' : 'received');
  if (msg.type === 'voice' && msg.audio) {
    div.innerHTML = '🎤 Voice message<br><audio controls src="' + msg.audio + '"></audio><div class="time">' + (msg.time||'') + '</div>';
  } else {
    div.innerHTML = (msg.text || '') + '<div class="time">' + (msg.time||'') + '</div>';
  }
  document.getElementById('messages').appendChild(div);
  document.getElementById('messages').scrollTop = 99999;
}

function sendMessage() {
  const input = document.getElementById('message-input');
  const text = input.value.trim();
  if (!text || !currentChatUser) return;

  if (currentChatUser.id === 'ai') {
    appendMessage({ text, time: getTime() }, true);
    input.value = '';
    setTimeout(() => {
      const replies = ['Interesting...', 'I understand.', 'Tell me more.', 'I am listening.'];
      appendMessage({ text: replies[Math.floor(Math.random()*replies.length)], time: getTime() }, false);
    }, 800);
    return;
  }
  socket.emit('send-message', { toUserId: currentChatUser.id, text });
  input.value = '';
}

// ===================== VOICE MESSAGE =====================
async function startVoice() {
  if (isRecording || !currentChatUser) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    audioChunks = [];
    mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
    mediaRecorder.onstop = () => {
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result;
        if (currentChatUser.id === 'ai') {
          appendMessage({ type: 'voice', audio: base64, time: getTime() }, true);
        } else {
          socket.emit('send-message', {
            toUserId: currentChatUser.id,
            text: '🎤 Voice message',
            type: 'voice',
            audio: base64
          });
        }
      };
      reader.readAsDataURL(blob);
      stream.getTracks().forEach(t => t.stop());
    };
    mediaRecorder.start();
    isRecording = true;
    document.getElementById('voice-btn').classList.add('recording');
    showToast('Recording... release to send');
  } catch (e) {
    showToast('Microphone permission denied');
  }
}

function stopVoice() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  isRecording = false;
  document.getElementById('voice-btn').classList.remove('recording');
}

function attachFile() {
  showToast('File upload simulated (up to 2GB)');
}

function getTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ===================== VIDEO CALL =====================
function unlockVideo() {
  const pass = document.getElementById('video-password').value;
  if (['Bluey', 'Pottah'].includes(pass)) {
    videoUnlocked = true;
    localStorage.setItem('ftc_video_unlocked', 'true');
    document.getElementById('video-gate').classList.add('hidden');
    document.getElementById('video-content').classList.remove('hidden');
    showToast('Video unlocked');
    renderVideoFriends();
  } else {
    document.getElementById('video-error').textContent = 'Wrong password';
  }
}

function renderVideoFriends() {
  const list = document.getElementById('video-friends');
  if (!list) return;
  list.innerHTML = '';
  allUsers.filter(u => u.id !== currentUser.id && u.online).forEach(user => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = '<div class="profile-pic-small"><i class="fas fa-user"></i></div><div class="list-item-info"><h4>' + user.username + '</h4><p>Tap to video call</p></div><i class="fas fa-video" style="color:var(--green)"></i>';
    item.onclick = () => startCall(user.id);
    list.appendChild(item);
  });
}

async function startCall(userId) {
  try {
    currentCallUserId = userId;
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    document.getElementById('local-video').srcObject = localStream;

    peerConnection = new RTCPeerConnection(rtcConfig);
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

    peerConnection.ontrack = (e) => {
      document.getElementById('remote-video').srcObject = e.streams[0];
    };
    peerConnection.onicecandidate = (e) => {
      if (e.candidate) socket.emit('ice-candidate', { to: userId, candidate: e.candidate });
    };

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    socket.emit('video-offer', { to: userId, offer });

    document.getElementById('call-list').classList.add('hidden');
    document.getElementById('video-container').classList.remove('hidden');
    showToast('Calling...');
  } catch (e) {
    showToast('Camera/Mic permission needed');
  }
}

async function acceptCall() {
  document.getElementById('incoming-call').classList.add('hidden');
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    document.getElementById('local-video').srcObject = localStream;

    peerConnection = new RTCPeerConnection(rtcConfig);
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

    peerConnection.ontrack = (e) => {
      document.getElementById('remote-video').srcObject = e.streams[0];
    };
    peerConnection.onicecandidate = (e) => {
      if (e.candidate) socket.emit('ice-candidate', { to: currentCallUserId, candidate: e.candidate });
    };

    await peerConnection.setRemoteDescription(new RTCSessionDescription(pendingOffer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit('video-answer', { to: currentCallUserId, answer });

    document.getElementById('call-list').classList.add('hidden');
    document.getElementById('video-container').classList.remove('hidden');
    switchTab('videocall');
  } catch (e) {
    showToast('Could not access camera');
  }
}

function rejectCall() {
  document.getElementById('incoming-call').classList.add('hidden');
  if (currentCallUserId) socket.emit('end-call', { to: currentCallUserId });
  currentCallUserId = null;
  pendingOffer = null;
}

function endCall() {
  if (currentCallUserId) socket.emit('end-call', { to: currentCallUserId });
  cleanupCall();
}

function cleanupCall() {
  if (localStream) {
    localStream.getTracks().forEach(t => t.stop());
    localStream = null;
  }
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  document.getElementById('local-video').srcObject = null;
  document.getElementById('remote-video').srcObject = null;
  document.getElementById('video-container').classList.add('hidden');
  document.getElementById('call-list').classList.remove('hidden');
  currentCallUserId = null;
  pendingOffer = null;
}

// ===================== NOTES & PROFILE =====================
function renderNotes() {
  const grid = document.getElementById('notes-grid');
  grid.innerHTML = '';
  NOTE_SUBJECTS.forEach(s => {
    const card = document.createElement('div');
    card.className = 'note-card';
    card.innerHTML = '<i class="fas ' + s.icon + '"></i><h4>' + s.title + '</h4><p>' + s.teacher + '</p>';
    card.onclick = () => showToast('Opening ' + s.title + ' notes');
    grid.appendChild(card);
  });
}

function downloadSav() {
  window.open('/api/sav/' + currentUser.id, '_blank');
  showToast('Downloading your .sav file...');
}

function changeProfilePic() {
  if (currentUser.rank === 'common') return showToast('Upgrade to developer first');
  showToast('Profile picture change simulated');
}

function changeEntryPassword() {
  const p = prompt('New entry password:');
  if (p) {
    socket.emit('admin-change-password', { type: 'entry', newPass: p });
    showToast('Entry password changed');
  }
}

function changeDevPassword() {
  const p = prompt('New developer password:');
  if (p) {
    socket.emit('admin-change-password', { type: 'developer', newPass: p });
    showToast('Developer password changed');
  }
}

function showRemoveUsers() {
  let html = '<h3>Remove User</h3>';
  allUsers.filter(u => u.id !== currentUser.id).forEach(u => {
    html += '<button class="btn danger" style="margin:4px 0" onclick="removeUser(\'' + u.id + '\')">' + u.username + '</button>';
  });
  html += '<button class="btn" style="margin-top:12px" onclick="closeModal()">Close</button>';
  showModal(html);
}

function removeUser(id) {
  socket.emit('admin-remove-user', { targetId: id });
  closeModal();
  showToast('User removed');
}

function showUsersModal() {
  let html = '<h3>People on FTC legend</h3><div style="max-height:300px;overflow:auto;text-align:left">';
  allUsers.filter(u => u.id !== currentUser.id).forEach(u => {
    html += '<div style="padding:8px;border-bottom:1px solid #333;display:flex;justify-content:space-between;align-items:center"><span>' + u.username + ' <small>(' + u.rank + ')</small></span><button class="btn" style="width:auto;padding:6px 10px;font-size:12px" onclick="sendFriendRequest(\'' + u.id + '\')">Add</button></div>';
  });
  html += '</div><button class="btn" style="margin-top:12px" onclick="closeModal()">Close</button>';
  showModal(html);
}

function sendFriendRequest(toId) {
  socket.emit('friend-request', { toUserId: toId });
  showToast('Friend request sent');
  closeModal();
}

function showChatOptions() {
  if (!currentChatUser || currentChatUser.id === 'ai') return;
  showModal('<h3>' + currentChatUser.username + '</h3><button class="btn" onclick="sendFriendRequest(\'' + currentChatUser.id + '\');closeModal()">Send Friend Request</button><button class="btn danger" onclick="removeUser(\'' + currentChatUser.id + '\');closeModal()">Remove from Site</button><button class="btn" style="margin-top:10px" onclick="closeModal()">Cancel</button>');
}

function showRemovedModal(username) {
  showModal('<h3>Login Completed</h3><p style="margin:12px 0">Your account was removed. Request to come back?</p><div class="modal-buttons"><button class="btn" onclick="closeModal()">No</button><button class="btn primary" onclick="showToast(\'Request sent\');closeModal()">Yes, Proceed</button></div>');
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2800);
}

function showModal(html) {
  document.getElementById('modal-content').innerHTML = html;
  document.getElementById('modal').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
}

function logout() {
  if (socket) socket.disconnect();
  clearLocalAccount();
  currentUser = null;
  document.getElementById('app').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  showLogin();
}

// Auto fill username if saved
window.addEventListener('DOMContentLoaded', () => {
  const saved = loadLocalAccount();
  if (saved) {
    document.getElementById('login-username').value = saved.username || '';
  }
});
