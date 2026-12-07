/* =====================================================================
   KOTOGRAM — клиентская логика (ключ auth_token)
   ===================================================================== */

// ---------- Авторизация ----------
const token = localStorage.getItem('auth_token');
if (!token) {
    window.location.href = 'login.html';
}

const username = localStorage.getItem('username') || 'user';
let displayName = localStorage.getItem('display_name') || username;

// ---------- Socket.IO ----------
const socket = io({ auth: { token } });

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);

const chatListEl   = $('chat-list');
const chatEmptyEl  = $('chat-empty');
const placeholder  = $('chat-placeholder');
const chatActive   = $('chat-active');
const messagesEl   = $('chat-messages');
const form         = $('message-form');
const input        = $('message-input');
const chatTitleEl  = $('chat-title');
const chatSubEl    = $('chat-subtitle');
const chatAvatarEl = $('chat-avatar');

// ---------- Состояние ----------
let chats = [];
let currentChatId = null;
const onlineUsers = new Set();

// ---------- Аватарки ----------
function initialsFrom(name) {
    if (!name) return '?';
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0][0].toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function colorFrom(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return `hsl(${h}, 65%, 45%)`;
}
function applyAvatar(el, name) {
    el.textContent = initialsFrom(name);
    el.style.setProperty('--avatar-color', colorFrom(name || '?'));
}

// ---------- Рендер списка чатов ----------
function renderChats(filter = '') {
    chatListEl.innerHTML = '';
    const f = filter.trim().toLowerCase();
    const visible = chats.filter(c =>
        !f ||
        (c.title || '').toLowerCase().includes(f) ||
        (c.subtitle || '').toLowerCase().includes(f)
    );

    if (chats.length === 0) {
        chatEmptyEl.hidden = false;
        return;
    }
    chatEmptyEl.hidden = true;

    if (visible.length === 0) {
        const d = document.createElement('div');
        d.className = 'empty-state small';
        d.textContent = 'Ничего не найдено';
        chatListEl.appendChild(d);
        return;
    }

    for (const chat of visible) {
        const item = document.createElement('button');
        item.className = 'chat-item';
        if (chat.id === currentChatId) item.classList.add('active');

        const av = document.createElement('span');
        av.className = 'avatar';
        applyAvatar(av, chat.title);

        const meta = document.createElement('div');
        meta.className = 'chat-item-meta';

        const title = document.createElement('div');
        title.className = 'chat-item-title';
        title.textContent = chat.title || 'Чат';

        const sub = document.createElement('div');
        sub.className = 'chat-item-sub';
        sub.textContent = chat.subtitle || '';

        meta.appendChild(title);
        meta.appendChild(sub);
        item.appendChild(av);
        item.appendChild(meta);

        if (onlineUsers.has(chat.peer)) {
            const dot = document.createElement('span');
            dot.className = 'online-dot';
            item.appendChild(dot);
        }

        item.addEventListener('click', () => openChat(chat));
        chatListEl.appendChild(item);
    }
}

// ---------- Открытие чата ----------
function openChat(chat) {
    currentChatId = chat.id;

    placeholder.hidden = true;
    chatActive.hidden = false;

    chatTitleEl.textContent = chat.title || 'Чат';
    chatSubEl.textContent = chat.subtitle || '';
    applyAvatar(chatAvatarEl, chat.title);

    messagesEl.innerHTML = '';
    input.value = '';
    input.focus();

    document.body.classList.add('chat-open');

    socket.emit('join chat', chat.id);
    renderChats($('chat-search').value);
}

$('back-btn').addEventListener('click', () => {
    document.body.classList.remove('chat-open');
});

// ---------- Рендер сообщений ----------
function renderMessage(msg, { history = false } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'message-item';
    if (msg.user === username) wrap.classList.add('own');
    if (msg.user === 'system') wrap.classList.add('system');

    if (msg.user !== 'system') {
        const av = document.createElement('span');
        av.className = 'avatar avatar-sm';
        applyAvatar(av, msg.user);
        wrap.appendChild(av);
    }

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    if (msg.user !== 'system') {
        const author = document.createElement('div');
        author.className = 'message-author';
        author.textContent = msg.user;
        bubble.appendChild(author);
    }

    const text = document.createElement('div');
    text.className = 'message-text';
    text.textContent = msg.text;
    bubble.appendChild(text);

    wrap.appendChild(bubble);
    messagesEl.appendChild(wrap);

    if (!history) messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------- Отправка ----------
form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !currentChatId) return;

    socket.emit('chat message', {
        user: username,
        text,
        chatId: currentChatId
    });

    input.value = '';
    input.focus();
});

// ---------- Socket events ----------
socket.on('connect', () => {
    socket.emit('user online notify', username);
    socket.emit('get chats');
});

socket.on('connect_error', (err) => {
    if (err.message === 'unauthorized') {
        localStorage.removeItem('auth_token');
        window.location.href = 'login.html';
    }
});

socket.on('chats list', (list) => {
    chats = Array.isArray(list) ? list : [];
    renderChats($('chat-search').value);
});

socket.on('chat history', (history) => {
    messagesEl.innerHTML = '';
    (history || []).forEach(m => renderMessage(m, { history: true }));
    messagesEl.scrollTop = messagesEl.scrollHeight;
});

socket.on('chat message', (data) => {
    if (data.chatId && data.chatId !== currentChatId) {
        const c = chats.find(x => x.id === data.chatId);
        if (c) {
            c.subtitle = `${data.user}: ${data.text}`;
            renderChats($('chat-search').value);
        }
        return;
    }
    renderMessage(data);
});

socket.on('user search results', (users) => renderUserResults(users));

socket.on('chat created', (chat) => {
    if (!chats.some(c => c.id === chat.id)) chats.push(chat);
    renderChats($('chat-search').value);
    closeModal('new-chat-modal');
    openChat(chat);
});

socket.on('user online', (name) => {
    onlineUsers.add(name);
    renderChats($('chat-search').value);
});
socket.on('user offline', (name) => {
    onlineUsers.delete(name);
    renderChats($('chat-search').value);
});

// ---------- Модалки ----------
function openModal(id)  { document.getElementById(id).hidden = false; }
function closeModal(id) { document.getElementById(id).hidden = true; }

document.querySelectorAll('.modal-close').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
});
document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => { if (e.target === bd) bd.hidden = true; });
});

// ---------- Новый чат ----------
$('new-chat-btn').addEventListener('click', () => {
    $('user-search').value = '';
    $('user-results').innerHTML = '';
    $('user-empty').hidden = true;
    openModal('new-chat-modal');
    setTimeout(() => $('user-search').focus(), 50);
});

let searchDebounce = null;
$('user-search').addEventListener('input', (e) => {
    const q = e.target.value.trim();
    clearTimeout(searchDebounce);
    if (!q) {
        $('user-results').innerHTML = '';
        $('user-empty').hidden = true;
        return;
    }
    searchDebounce = setTimeout(() => socket.emit('user search', q), 250);
});

function renderUserResults(users) {
    const box = $('user-results');
    box.innerHTML = '';
    if (!users || !users.length) {
        $('user-empty').hidden = false;
        return;
    }
    $('user-empty').hidden = true;

    for (const u of users) {
        const btn = document.createElement('button');
        btn.className = 'user-result';

        const av = document.createElement('span');
        av.className = 'avatar avatar-sm';
        applyAvatar(av, u.display_name || u.username);

        const info = document.createElement('div');
        info.className = 'user-result-info';

        const name = document.createElement('div');
        name.className = 'user-result-name';
        name.textContent = u.display_name || u.username;

        const login = document.createElement('div');
        login.className = 'user-result-login';
        login.textContent = '@' + u.username;

        info.appendChild(name);
        info.appendChild(login);
        btn.appendChild(av);
        btn.appendChild(info);

        btn.addEventListener('click', () => {
            socket.emit('create chat', { peer: u.username });
        });
        box.appendChild(btn);
    }
}

// ---------- Профиль ----------
$('profile-btn').addEventListener('click', () => {
    applyAvatar($('my-avatar'), displayName);
    applyAvatar($('profile-avatar'), displayName);
    $('profile-name').value = displayName;
    $('profile-username').value = username;
    openModal('profile-modal');
});

$('profile-save').addEventListener('click', () => {
    const newName = $('profile-name').value.trim() || username;
    displayName = newName;
    localStorage.setItem('display_name', newName);
    applyAvatar($('my-avatar'), displayName);
    applyAvatar($('profile-avatar'), displayName);
    closeModal('profile-modal');
    socket.emit('update profile', { display_name: newName });
});

$('logout-btn').addEventListener('click', () => {
    localStorage.removeItem('auth_token');
    window.location.href = 'login.html';
});

$('chat-search').addEventListener('input', (e) => {
    renderChats(e.target.value);
});

// ---------- Init ----------
applyAvatar($('my-avatar'), displayName);
renderChats();
