import { auth, db } from './app.js';
import * as Chat from './chat.js';
import * as Call from './call.js';
import { ref, onValue } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";

export function init() {
    // Navigation Tabs
    const tabs = document.querySelectorAll('.tab-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            // Deactivate all
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));

            // Activate clicked
            tab.classList.add('active');
            document.getElementById(`tab-${tab.dataset.tab}`).classList.remove('hidden');

            if (tab.dataset.tab === 'contacts') {
                Chat.loadContacts();
            } else if (tab.dataset.tab === 'chats') {
                Chat.loadChats();
            } else if (tab.dataset.tab === 'calls') {
                Call.loadCallHistory();
            }
        });
    });

    // Initial Load
    // If we start on chats tab (default), load them
    if (document.querySelector('.tab-btn[data-tab="chats"]').classList.contains('active')) {
        // Wait for auth... logic in app.js handles firing this via a check, but we can also trigger here 
        // if we assume init is called after auth. But app.js calls init immediately.
        // We'll rely on app.js calling Chat.loadChats() or user clicking tab.
        // Better: Listen to auth state in app.js and call loadChats()
    }

    // Add Friend Button
    document.getElementById('btn-add-friend').addEventListener('click', () => {
        // Switch to contacts tab and focus search
        document.querySelector('[data-tab="contacts"]').click();
        document.getElementById('friend-search-input').focus();
    });

    // Back from Chat
    document.getElementById('btn-back-chat').addEventListener('click', () => {
        showScreen('main-screen');
        Chat.loadChats(); // Refresh list to see new last message
    });

    // Toggle Mic/Cam
    document.getElementById('btn-toggle-mic').addEventListener('click', (e) => {
        e.currentTarget.classList.toggle('active');
    });
    document.getElementById('btn-toggle-cam').addEventListener('click', (e) => {
        e.currentTarget.classList.toggle('active');
    });
}

export function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(screenId).classList.add('active');
}

export function updateUserInfo(profile) {
    document.getElementById('my-name').textContent = profile.name;
    document.getElementById('my-id').textContent = 'ID: ' + profile.userId;
    document.getElementById('my-avatar').src = profile.dpUrl;

    // Start listening for incoming calls once we know we are logged in and have profile
    Call.listenForIncomingCalls(auth.currentUser.uid);
    // Also load chats initially
    Chat.loadChats();
}

export function renderContacts(contacts) {
    const list = document.getElementById('contacts-list');
    list.innerHTML = '';

    contacts.forEach(c => {
        const item = document.createElement('div');
        item.className = 'list-item';
        // Check Status ID
        const statusId = `status-${c.uid}`;

        item.innerHTML = `
            <img src="${c.dpUrl}" class="avatar-small">
            <div class="list-info">
                <div class="list-name">${c.name}</div>
                <div class="list-detail" id="${statusId}">Offline</div>
            </div>
        `;

        // Dynamic Status Listener
        const statusRef = ref(db, `status/${c.uid}`);
        onValue(statusRef, (snap) => {
            const val = snap.val();
            const el = document.getElementById(statusId);
            if (el) {
                if (val && val.state === 'online') {
                    el.textContent = 'Online';
                    el.style.color = 'var(--primary-color)';
                } else {
                    el.textContent = 'Offline';
                    el.style.color = 'var(--text-muted)';
                }
            }
        });

        item.addEventListener('click', () => Chat.openChat(c));
        list.appendChild(item);
    });
}

export function renderChatList(chats) {
    const list = document.getElementById('tab-chats');
    list.innerHTML = '';

    if (chats.length === 0) {
        list.innerHTML = '<div class="empty-state" style="padding:20px;text-align:center;color:#666;">No active chats.<br>Go to Contacts to start one!</div>';
        return;
    }

    chats.forEach(c => {
        const item = document.createElement('div');
        item.className = 'list-item';
        item.innerHTML = `
            <img src="${c.otherDP || 'default_avatar.png'}" class="avatar-small">
            <div class="list-info">
                <div class="list-name">${c.otherName || 'User'}</div>
                <div class="list-detail">${c.lastMessage}</div>
            </div>
            <!-- Optional: Add Unread Count Here -->
        `;
        item.addEventListener('click', () => {
            // Mock contact object to open chat
            const contact = {
                uid: c.otherUid,
                name: c.otherName,
                dpUrl: c.otherDP
            };
            Chat.openChat(contact);
        });
        list.appendChild(item);
    });
}

export function renderCallLog(logs) {
    const list = document.getElementById('call-logs-list');
    list.innerHTML = '';

    if (!logs || logs.length === 0) {
        list.innerHTML = '<div class="empty-state" style="padding:20px;text-align:center;color:#666;">No call history.</div>';
        return;
    }

    logs.forEach(log => {
        const item = document.createElement('div');
        item.className = 'list-item';

        const isIncoming = log.type === 'incoming';
        const icon = isIncoming ? 'call_received' : 'call_made';
        const iconColor = isIncoming ? 'var(--primary-color)' : '#999';

        // Format timestamp if available
        let timeStr = '';
        if (log.timestamp) {
            const date = new Date(log.timestamp);
            timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }

        item.innerHTML = `
            <img src="${log.otherDP || 'default_avatar.png'}" class="avatar-small">
            <div class="list-info">
                <div class="list-name" style="color:${log.mode === 'video' ? '#E1BEE7' : 'inherit'}">${log.otherName || 'Unknown'}</div>
                <div class="list-detail" style="display:flex;align-items:center;gap:4px;">
                   <span class="material-icons-round" style="font-size:14px;color:${iconColor}">${icon}</span>
                   <span>${timeStr}</span> 
                   <span style="margin-left:auto;font-size:10px;padding:2px 6px;background:#333;border-radius:4px;">${log.mode.toUpperCase()}</span>
                </div>
            </div>
        `;
        // Make clickable to call back?
        item.addEventListener('click', () => {
            // For now just alert, or start call if we had logic
            // To start call we need full contact object which we might not have fully
            // check if we have enough info
            if (log.otherUid) {
                const contact = { uid: log.otherUid, name: log.otherName, dpUrl: log.otherDP };
                Chat.openChat(contact);
                // Redirects to chat where they can call again
            }
        });
        list.appendChild(item);
    });
}

export function updateChatStatus(status) {
    const el = document.getElementById('chat-status');
    if (status && status.state === 'online') {
        el.textContent = 'Online';
        el.style.color = 'var(--primary-color)';
    } else {
        el.textContent = 'Offline'; // Could add 'Last seen...'
        el.style.color = 'var(--text-muted)';
    }
}

export function openChatWindow(contact) {
    showScreen('chat-screen');
    document.getElementById('chat-name').textContent = contact.name;
    document.getElementById('chat-avatar').src = contact.dpUrl;
    document.getElementById('chat-messages').innerHTML = ''; // Clear old
    document.getElementById('chat-status').textContent = 'Connecting...';
}

export function clearMessages() {
    const container = document.getElementById('chat-messages');
    container.innerHTML = '';
}

export function appendMessage(msg) {
    const container = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `message ${msg.sender === auth.currentUser.uid ? 'msg-me' : 'msg-other'}`;
    div.textContent = msg.text;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

export function renderMessages(messages) {
    // Fallback support if needed, but we typically won't use this with onChildAdded
    clearMessages();
    messages.forEach(appendMessage);
}

export function toggleTyping(isTyping) {
    const el = document.getElementById('typing-indicator');
    if (isTyping) el.classList.remove('hidden');
    else el.classList.add('hidden');
}

export function hideIncomingCallModal() {
    document.getElementById('incoming-call-modal').classList.add('hidden');
}
