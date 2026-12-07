// Проверка авторизации
const token = localStorage.getItem('token');
if (!token) {
    window.location.href = 'login.html';
} else {
    const username = localStorage.getItem('username');

    // Подключение к WebSocket-серверу
    const socket = io();

    const form = document.getElementById('message-form');
    const input = document.getElementById('message-input');
    const messagesContainer = document.getElementById('chat-messages');

    // Обработка отправки сообщения
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (text) {
            socket.emit('chat message', { user: username, text: text });
            input.value = '';
        }
    });

    // Получение сообщения
    socket.on('chat message', (data) => {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message-item');

        const userSpan = document.createElement('span');
        userSpan.classList.add('message-user');
        userSpan.textContent = data.user + ': ';

        const textSpan = document.createElement('span');
        textSpan.classList.add('message-text');
        textSpan.textContent = data.text;

        messageDiv.appendChild(userSpan);
        messageDiv.appendChild(textSpan);
        messagesContainer.appendChild(messageDiv);

        // Автоскролл вниз
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    });
}