// ---------- Хранилище в памяти ----------
const users = new Map();          // username -> { username, display_name, password }
const chats = new Map();          // chatId -> { id, title, participants: [username] }
const chatHistories = {};         // chatId -> [ { user, text, ts } ]
const userSockets = new Map();    // username -> Set(socket.id)

function findOrCreateUser(username, display_name) {
    if (!users.has(username)) {
        users.set(username, {
            username,
            display_name: display_name || username,
            password: null
        });
    } else if (display_name) {
        users.get(username).display_name = display_name;
    }
    return users.get(username);
}

function chatIdFor(a, b) {
    // детерминированный id для личного чата
    return 'dm:' + [a, b].sort().join('::');
}

// ---------- API: регистрация / логин (доработаны под users) ----------
app.post('/api/register', (req, res) => {
    const { display_name, username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ success: false, error: 'username and password required' });
    }
    findOrCreateUser(username, display_name);
    users.get(username).password = password;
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

// ---------- Socket.IO ----------
io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next(new Error('unauthorized'));
    socket.data.token = token;
    next();
});

io.on('connection', (socket) => {
    // сервер не знает username из токена (он фейковый), поэтому клиент
    // сообщает его при подключении событиями ниже

    // --- клиент сообщает, кто он ---
    socket.on('user online notify', (username) => {
        if (!username) return;
        socket.data.username = username;
        findOrCreateUser(username);
        if (!userSockets.has(username)) userSockets.set(username, new Set());
        userSockets.get(username).add(socket.id);
        socket.broadcast.emit('user online', username);
    });

    // --- получить список чатов ---
    socket.on('get chats', () => {
        const me = socket.data.username;
        if (!me) return;

        const list = [];
        for (const chat of chats.values()) {
            if (!chat.participants.includes(me)) continue;
            const peerName = chat.participants.find(p => p !== me) || me;
            const peer = users.get(peerName) || { username: peerName, display_name: peerName };

            list.push({
                id: chat.id,
                title: peer.display_name || peer.username,
                subtitle: '',
                peer: peer.username
            });
        }
        socket.emit('chats list', list);
    });

    // --- поиск пользователей ---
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

    // --- создать личный чат ---
    socket.on('create chat', ({ peer }) => {
        const me = socket.data.username;
        if (!me || !peer || peer === me) return;

        findOrCreateUser(peer);
        const id = chatIdFor(me, peer);

        if (!chats.has(id)) {
            const peerUser = users.get(peer);
            const meUser = users.get(me);
            chats.set(id, {
                id,
                title: peerUser.display_name || peer,
                participants: [me, peer]
            });
            chatHistories[id] = [
                { user: 'system', text: 'Чат создан', ts: Date.now() }
            ];
        }

        const chat = chats.get(id);
        const peerName = chat.participants.find(p => p !== me);
        const peerUser = users.get(peerName);

        const payload = {
            id,
            title: peerUser.display_name || peerUser.username,
            subtitle: '',
            peer: peerUser.username
        };

        socket.emit('chat created', payload);
    });

    // --- вход в комнату ---
    socket.on('join chat', (chatId) => {
        if (!chatId) return;
        socket.join(chatId);
        if (!chatHistories[chatId]) chatHistories[chatId] = [];
        socket.emit('chat history', chatHistories[chatId]);
    });

    // --- сообщение ---
    socket.on('chat message', (data) => {
        if (!data || !data.chatId || !data.text) return;
        const msg = {
            user: data.user,
            text: data.text,
            chatId: data.chatId,
            ts: Date.now()
        };
        if (!chatHistories[data.chatId]) chatHistories[data.chatId] = [];
        chatHistories[data.chatId].push(msg);
        io.to(data.chatId).emit('chat message', msg);
    });

    // --- обновление профиля ---
    socket.on('update profile', ({ display_name }) => {
        const me = socket.data.username;
        if (!me || !display_name) return;
        const u = users.get(me);
        if (u) u.display_name = display_name;
    });

    // --- отключение ---
    socket.on('disconnect', () => {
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
