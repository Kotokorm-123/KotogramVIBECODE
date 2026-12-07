const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(__dirname));
app.use(express.json());

// ============================================================
//   Хранилище в памяти
// ============================================================
const users = new Map();          // username -> { username, display_name, password, bio, contacts, links }
const chats = new Map();          // chatId -> { id, participants: [u1,u2], lastMessage }
const chatHistories = {};         // chatId -> [ { user, text, ts } ]
const userSockets = new Map();    // username -> Set(socket.id)
const unread = new Map();         // username -> Map(chatId -> count)

// ---------- Хелперы ----------
function findOrCreateUser(username, display_name) {
    if (!users.has(username)) {
        users.set(username, {
            username,
            display_name: display_name || username,
            password: null,
            bio: '',
            contacts: '',
            links: ''
        });
    } else if (display_name) {
        users.get(username).display_name = display_name;
    }
    return users.get(username);
}

function chatIdFor(a, b) {
    return 'dm:' + [a, b].sort().join('::');
}

function getUnreadMap(username) {
    if (!unread.has(username)) unread.set(username, new Map());
    return unread.get(username);
}

function incUnread(username, chatId) {
    const m = getUnreadMap(username);
    m.set(chatId, (m.get(chatId) || 0) + 1);
}

function clearUnread(username, chatId) {
    const m = getUnreadMap(username);
    m.delete(chatId);
}

function getUnreadCount(username, chatId) {
    const m = getUnreadMap(username);
    return m.get(chatId) || 0;
}

function publicProfile(u) {
    return {
        username: u.username,
        display_name: u.display_name,
        bio: u.bio || '',
        contacts: u.contacts || '',
        links: u.links || ''
    };
}

function broadcastChatsFor(username) {
    const sockets = userSockets.get(username);
    if (!sockets) return;

    const list = [];
    for (const chat of chats.values()) {
        if (!chat.participants.includes(username)) continue;
        const peerName = chat.participants.find(p => p !== username) || username;
        const peer = users.get(peerName) || { username: peerName, display_name: peerName };

        list.push({
            id: chat.id,
            title: peer.display_name || peer.username,
            subtitle: chat.lastMessage || '',
            peer: peer.username,
            unread: getUnreadCount(username, chat.id)
        });
    }
    for (const sid of sockets) {
        io.to(sid).emit('chats list', list);
    }
}

// ============================================================
//   REST API (заглушки под формы)
// ============================================================
app.post('/api/register', (req, res) => {
    const { display_name, username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, error: 'username and password required' });
    }
    const u = findOrCreateUser(username, display_name);
    u.password = password;
    res.json({ success: true, token: 'fake_token_123' });
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, error: 'username and password required' });
    }
    findOrCreateUser(username);
    res.json({ success: true, token: 'fake_token_123' });
});

// ============================================================
//   Socket.IO
// ============================================================
io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next(new Error('unauthorized'));
    socket.data.token = token;
    next();
});

io.on('connection', (socket) => {
    console.log(`[socket] connected: ${socket.id}`);

    // ---------- Клиент сообщает, кто он ----------
    socket.on('user online notify', (username) => {
        if (!username) return;
        socket.data.username = username;
        const u = findOrCreateUser(username);

        if (!userSockets.has(username)) userSockets.set(username, new Set());
        userSockets.get(username).add(socket.id);

        socket.broadcast.emit('user online', username);

        // сразу отдаём профиль и список чатов
        socket.emit('profile updated', publicProfile(u));
        broadcastChatsFor(username);
    });

    // ---------- Получить свой профиль ----------
    socket.on('get profile', () => {
        const me = socket.data.username;
        const u = me && users.get(me);
        if (u) socket.emit('profile updated', publicProfile(u));
    });

    // ---------- Обновить профиль ----------
    socket.on('update profile', (data) => {
        const me = socket.data.username;
        if (!me) return;
        const u = users.get(me);
        if (!u) return;

        if (typeof data.display_name === 'string' && data.display_name.trim()) {
            u.display_name = data.display_name.trim();
        }
        if (typeof data.bio === 'string') u.bio = data.bio;
        if (typeof data.contacts === 'string') u.contacts = data.contacts;
        if (typeof data.links === 'string') u.links = data.links;

        socket.emit('profile updated', publicProfile(u));
        // обновим название чата у собеседников
        for (const chat of chats.values()) {
            if (chat.participants.includes(me)) {
                for (const p of chat.participants) broadcastChatsFor(p);
            }
        }
    });

    // ---------- Список чатов ----------
    socket.on('get chats', () => {
        const me = socket.data.username;
        if (!me) return;
        broadcastChatsFor(me);
    });

    // ---------- Поиск пользователей ----------
    socket.on('user search', (query) => {
        const me = socket.data.username;
        const q = String(query || '').trim().toLowerCase().replace(/^@/, '');
        if (!q) return socket.emit('user search results', []);

        const results = [];
        for (const u of users.values()) {
            if (u.username === me) continue;
            const hay = (u.username + ' ' + (u.display_name || '')).toLowerCase();
            if (hay.includes(q)) {
                results.push({
                    username: u.username,
                    display_name: u.display_name || u.username
                });
            }
            if (results.length >= 20) break;
        }
        socket.emit('user search results', results);
    });

    // ---------- Создать личный чат ----------
    socket.on('create chat', ({ peer }) => {
        const me = socket.data.username;
        if (!me || !peer || peer === me) return;

        findOrCreateUser(peer);
        const id = chatIdFor(me, peer);

        if (!chats.has(id)) {
            chats.set(id, {
                id,
                participants: [me, peer],
                lastMessage: ''
            });
            chatHistories[id] = chatHistories[id] || [];
        }

        const peerUser = users.get(peer);
        socket.emit('chat created', {
            id,
            title: peerUser.display_name || peerUser.username,
            subtitle: chats.get(id).lastMessage || '',
            peer: peerUser.username,
            unread: 0
        });

        broadcastChatsFor(me);
        broadcastChatsFor(peer);
    });

    // ---------- Войти в комнату ----------
    socket.on('join chat', (chatId) => {
        if (!chatId) return;
        socket.join(chatId);
        if (!chatHistories[chatId]) chatHistories[chatId] = [];
        socket.emit('chat history', chatHistories[chatId]);
    });

    // ---------- Прочитано ----------
    socket.on('mark read', (chatId) => {
        const me = socket.data.username;
        if (!me || !chatId) return;
        clearUnread(me, chatId);
        broadcastChatsFor(me);
    });

    // ---------- Сообщение ----------
    socket.on('chat message', (data) => {
        if (!data || !data.chatId || !data.text) return;

        const chatId = data.chatId;

        // Автосоздание чата, если ещё нет (написали первым)
        if (!chats.has(chatId)) {
            const parts = chatId.startsWith('dm:') ? chatId.slice(3).split('::') : [];
            if (parts.length === 2) {
                chats.set(chatId, {
                    id: chatId,
                    participants: parts,
                    lastMessage: ''
                });
                chatHistories[chatId] = chatHistories[chatId] || [];
            }
        }

        const chat = chats.get(chatId);
        if (!chat) return;

        const msg = {
            user: data.user,
            text: data.text,
            chatId,
            ts: Date.now()
        };
        if (!chatHistories[chatId]) chatHistories[chatId] = [];
        chatHistories[chatId].push(msg);

        chat.lastMessage = `${data.user}: ${data.text}`;

        io.to(chatId).emit('chat message', msg);

        // Непрочитанные — всем, кроме автора
        for (const participant of chat.participants) {
            if (participant !== data.user) incUnread(participant, chatId);
        }
        for (const participant of chat.participants) {
            broadcastChatsFor(participant);
        }
    });

    // ---------- Отключение ----------
    socket.on('disconnect', (reason) => {
        console.log(`[socket] disconnected: ${socket.id} (${reason})`);
        const me = socket.data.username;
        if (me && userSockets.has(me)) {
            userSockets.get(me).delete(socket.id);
            if (userSockets.get(me).size === 0) {
                userSockets.delete(me);
                io.emit('user offline', me);
            }
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`KOTOGRAM server listening on http://0.0.0.0:${PORT}`);
});
