import { db, auth } from './app.js';
import { ref, push, set, onValue, onChildAdded, query, orderByChild, serverTimestamp, update, limitToLast } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";
import * as UI from './ui.js';

export let currentChatId = null;
export let currentChatUser = null;

// Unsubscribers
let chatsUnsub = null;
let contactsUnsub = null;
let msgsUnsub = null;
let typingUnsub = null;
let statusUnsub = null;

export function init() {
    // Send Message
    document.getElementById('btn-send').addEventListener('click', sendMessage);
    document.getElementById('msg-input').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage();
    });

    // Typing Inteval
    const msgInput = document.getElementById('msg-input');
    let typingTimeout = null;
    msgInput.addEventListener('input', () => {
        if (currentChatId) {
            const typingRef = ref(db, `typing/${currentChatId}/${auth.currentUser.uid}`);
            set(typingRef, true);

            if (typingTimeout) clearTimeout(typingTimeout);
            typingTimeout = setTimeout(() => {
                set(typingRef, null);
            }, 3000);
        }
    });

    // Add Friend
    document.getElementById('btn-search-friend').addEventListener('click', searchFriend);
}

// --- Chats List (Main Tab) ---
export function loadChats() {
    const user = auth.currentUser;
    if (!user) return;

    // Listen to userChats/{uid}
    if (chatsUnsub) chatsUnsub();
    const chatsRef = query(ref(db, `userChats/${user.uid}`), orderByChild('timestamp'));
    chatsUnsub = onValue(chatsRef, (snapshot) => {
        const chats = [];
        snapshot.forEach(child => {
            chats.push({ chatId: child.key, ...child.val() });
        });
        // Reverse to show newest first (since Firebase orders ascending)
        UI.renderChatList(chats.reverse());
    });
}

// --- Contacts List ---
export function loadContacts() {
    const user = auth.currentUser;
    if (!user) return;

    if (contactsUnsub) contactsUnsub();
    const contactsRef = ref(db, `contacts/${user.uid}`);
    contactsUnsub = onValue(contactsRef, (snapshot) => {
        const contacts = [];
        snapshot.forEach(child => {
            contacts.push({ uid: child.key, ...child.val() });
        });
        UI.renderContacts(contacts);
    });
}

export function openChat(contact) {
    currentChatUser = contact;
    const uid1 = auth.currentUser.uid;
    const uid2 = contact.uid;
    currentChatId = uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`; // Deterministic Chat ID

    console.log("Opening chat:", currentChatId); // Debug
    UI.openChatWindow(contact);
    listenToMessages(currentChatId);
    listenToTyping(currentChatId, contact.uid);
    listenToStatus(contact.uid);

    // Reset unread
    set(ref(db, `unreadCounts/${uid1}/${currentChatId}`), 0);
}

let msgListenerOff = null; // Deprecated, using msgsUnsub
function listenToMessages(chatId) {
    if (msgsUnsub) msgsUnsub();

    UI.clearMessages(); // Clear existing UI before listening to new chat

    // Increase limit to 100 or remove for now to ensure all are seen
    const msgsRef = query(ref(db, `messages/${chatId}`), limitToLast(100));

    // onChildAdded fires for existing children matching the query, then new ones
    msgsUnsub = onChildAdded(msgsRef, (snapshot) => {
        const msg = snapshot.val();
        UI.appendMessage(msg);
    });
}

function listenToTyping(chatId, otherUid) {
    if (typingUnsub) typingUnsub();
    const typingRef = ref(db, `typing/${chatId}/${otherUid}`);
    typingUnsub = onValue(typingRef, (snap) => {
        UI.toggleTyping(snap.val());
    });
}

function listenToStatus(uid) {
    if (statusUnsub) statusUnsub();
    const statusRef = ref(db, `status/${uid}`);
    statusUnsub = onValue(statusRef, (snap) => {
        const val = snap.val();
        UI.updateChatStatus(val);
    });
}

async function sendMessage() {
    const input = document.getElementById('msg-input');
    const text = input.value.trim();
    if (!text || !currentChatId) return;

    input.value = '';

    const timestamp = serverTimestamp();
    const msgData = {
        sender: auth.currentUser.uid,
        text: text,
        timestamp: timestamp
    };

    // 1. Push Message
    await push(ref(db, `messages/${currentChatId}`), msgData);

    // 2. Update userChats for ME
    const myChatRef = ref(db, `userChats/${auth.currentUser.uid}/${currentChatId}`);
    update(myChatRef, {
        lastMessage: "You: " + text,
        timestamp: timestamp,
        otherUid: currentChatUser.uid,
        otherName: currentChatUser.name, // Snapshot name for speed
        otherDP: currentChatUser.dpUrl
    });

    // 3. Update userChats for THE OTHER USER
    const otherChatRef = ref(db, `userChats/${currentChatUser.uid}/${currentChatId}`);
    update(otherChatRef, {
        lastMessage: text,
        timestamp: timestamp,
        otherUid: auth.currentUser.uid,
        otherName: auth.currentUser.displayName || "Friend", // Ideally fetch profile, but for now fallback
        otherDP: document.getElementById('my-avatar').src // Hacky but works for client-side
    });
}

async function searchFriend() {
    const idInput = document.getElementById('friend-search-input').value.trim();
    if (!idInput) return;

    // Find uid from userId
    const mappingRef = ref(db, `userIds/${idInput}`);
    import("https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js").then(async ({ get }) => {
        const snap = await get(mappingRef);
        if (snap.exists()) {
            const friendUid = snap.val();
            // Get friend profile
            const friendProfileRef = ref(db, `users/${friendUid}`);
            const profileSnap = await get(friendProfileRef);

            if (profileSnap.exists()) {
                // Add to my contacts
                const myContactsRef = ref(db, `contacts/${auth.currentUser.uid}/${friendUid}`);
                await set(myContactsRef, profileSnap.val());

                alert("Friend added!");
                document.getElementById('friend-search-input').value = '';
            }
        } else {
            alert("User not found");
        }
    });
}
