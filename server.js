const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.static(__dirname));
app.use(express.json());

// -------------------- Заглушки API --------------------

// Регистрация
app.post('/api/register', (req, res) => {
    const { display_name, username, password } = req.body;

    // Простейшая валидация — чтобы клиент получал осмысленный ответ
    if (!username || !password) {
        return res.status(400).json({ success: false, error: 'username and password required' });
    }

    console.log(`[register] display_name=${display_name}, username=${username}`);

    res.json({
        success: true,
        token: 'fake_token_123'
    });
});

// Логин
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ success: false, error: 'username and password required' });
    }

    console.log(`[login] username=${username}`);

    res.json({
        success: true,
        token: 'fake_token_123'
    });
});

// -------------------- Socket.IO --------------------

// Фейковая история сообщений в памяти: { [chatId]: [ { user, text, ts } ] }
const chatHistories = {};

// Middleware авторизации в handshake
io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) {
        return next(new Error('unauthorized'));
    }
    // Здесь можно было бы верифицировать токен, но пока просто проверяем наличие
    socket.data.token = token;
    next();
});

io.on('connection', (socket) => {
    console.log(`[socket] connected: ${socket.id}`);

    // Вход в комнату чата
    socket.on('join chat', (chatId) => {
        if (!chatId) return;

        socket.join(chatId);
        console.log(`[socket] ${socket.id} joined chat "${chatId}"`);

        // Инициализируем историю, если её ещё нет
        if (!chatHistories[chatId]) {
            chatHistories[chatId] = [
                {
                    user: 'system',
                    text: `Добро пожаловать в чат "${chatId}"!`,
                    ts: Date.now()
                }
            ];
        }

        // Отправляем историю только этому сокету
        socket.emit('chat history', chatHistories[chatId]);
    });

    // Приём сообщений
    socket.on('chat message', (data) => {
        if (!data || !data.chatId || !data.text) return;

        const message = {
            user: data.user || 'anonymous',
            text: data.text,
            chatId: data.chatId,
            ts: Date.now()
        };

        // Сохраняем в историю
        if (!chatHistories[data.chatId]) {
            chatHistories[data.chatId] = [];
        }
        chatHistories[data.chatId].push(message);

        // Рассылаем только участникам комнаты
        io.to(data.chatId).emit('chat message', message);
    });

    // Отключение
    socket.on('disconnect', (reason) => {
        console.log(`[socket] disconnected: ${socket.id} (${reason})`);
    });
});

// -------------------- Запуск --------------------

server.listen(PORT, '0.0.0.0', () => {
    console.log(`KOTOGRAM server listening on http://0.0.0.0:${PORT}`);
});