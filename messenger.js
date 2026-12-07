// ============================================================
// messenger.js — Socket.IO клиент и лента сообщений
// Подключается в index.html после /socket.io/socket.io.js
// Требует элементы: #chat-messages, #message-form, #message-input
// ============================================================
(function () {
    'use strict';

    const AUTH_TOKEN_KEY = 'auth_token';

    function getToken() {
        try {
            return localStorage.getItem(AUTH_TOKEN_KEY)
                || sessionStorage.getItem(AUTH_TOKEN_KEY);
        } catch (e) {
            return null;
        }
    }

    function getUsername() {
        try {
            return localStorage.getItem('username')
                || sessionStorage.getItem('username')
                || 'Гость';
        } catch (e) {
            return 'Гость';
        }
    }

    const token = getToken();
    if (!token) {
        window.location.replace('login.html');
        return;
    }

    const username = getUsername();

    // ---------- Элементы ----------
    const form = document.getElementById('message-form');
    const input = document.getElementById('message-input');
    const messagesContainer = document.getElementById('chat-messages');

    if (!form || !input || !messagesContainer) {
        console.warn('[KOTOGRAM] messenger.js: нет нужных элементов — пропускаем');
        return;
    }

    // ---------- Socket.IO ----------
    // Токен передаём в handshake — сервер должен его проверить
    const socket = io({
        auth: { token },
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000
    });

    let currentChatId = null;

    socket.on('connect', () => {
        console.log('[KOTOGRAM] WebSocket подключён, id =', socket.id);
        if (currentChatId) {
            socket.emit('join chat', currentChatId);
        }
    });

    socket.on('connect_error', (err) => {
        console.error('[KOTOGRAM] Ошибка подключения WebSocket:', err.message);
        if (err.message === 'unauthorized') {
            // Токен не принят сервером — на логин
            try {
                localStorage.removeItem(AUTH_TOKEN_KEY);
                sessionStorage.removeItem(AUTH_TOKEN_KEY);
            } catch (_) {}
            window.location.replace('login.html');
        }
    });

    socket.on('disconnect', (reason) => {
        console.warn('[KOTOGRAM] WebSocket отключён:', reason);
    });

    // ---------- Смена активного чата ----------
    window.addEventListener('kotogram:chat-open', (e) => {
        const chatId = e.detail && e.detail.chatId;
        if (!chatId) return;
        currentChatId = chatId;

        // Очищаем ленту при переключении
        messagesContainer.innerHTML = '';

        // Просим сервер присоединить к комнате и прислать историю
        socket.emit('join chat', chatId);
    });

    // ---------- Отправка ----------
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;

        socket.emit('chat message', {
            user: username,
            text: text,
            chatId: currentChatId
        });

        input.value = '';
        input.focus();
    });

    // ---------- Приём ----------
    function renderMessage(data) {
        if (!data) return;
        // Фильтруем по текущему чату, если сервер присылает chatId
        if (currentChatId && data.chatId && String(data.chatId) !== String(currentChatId)) {
            return;
        }

        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message-item');

        // Свои сообщения выравниваем вправо
        if (data.user === username) {
            messageDiv.style.alignSelf = 'flex-end';
            messageDiv.style.background = 'var(--bg-active)';
        }

        const userSpan = document.createElement('span');
        userSpan.classList.add('message-user');
        userSpan.textContent = (data.user || 'unknown') + ': ';

        const textSpan = document.createElement('span');
        textSpan.classList.add('message-text');
        // textContent, а не innerHTML — защита от XSS
        textSpan.textContent = data.text || '';

        messageDiv.appendChild(userSpan);
        messageDiv.appendChild(textSpan);
        messagesContainer.appendChild(messageDiv);

        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    socket.on('chat message', renderMessage);

    // ---------- История ----------
    socket.on('chat history', (messages) => {
        if (!Array.isArray(messages)) return;
        messagesContainer.innerHTML = '';
        messages.forEach(renderMessage);
    });
})();
