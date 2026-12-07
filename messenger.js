/* =====================================================================
   KOTOGRAM — клиентская логика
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
const chatPanel    = $('chat-panel');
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

        if (onlineUsers.has(
