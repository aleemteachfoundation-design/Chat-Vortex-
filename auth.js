import { auth, db } from './app.js';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";
import { ref, set, get, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";
import * as UI from './ui.js';

export function init() {
    // Login
    document.getElementById('btn-login').addEventListener('click', async () => {
        const email = document.getElementById('auth-email').value;
        const pass = document.getElementById('auth-password').value;
        try {
            await signInWithEmailAndPassword(auth, email, pass);
        } catch (e) {
            document.getElementById('auth-error').textContent = e.message;
        }
    });

    // Signup
    document.getElementById('btn-signup').addEventListener('click', async () => {
        const email = document.getElementById('auth-email').value;
        const pass = document.getElementById('auth-password').value;
        try {
            await createUserWithEmailAndPassword(auth, email, pass);
            // Profile setup screen will be shown by onAuthStateChanged -> checkProfile
        } catch (e) {
            document.getElementById('auth-error').textContent = e.message;
        }
    });

    // Logout
    document.getElementById('btn-logout').addEventListener('click', () => {
        signOut(auth);
    });

    // Setup Profile
    document.getElementById('btn-finish-setup').addEventListener('click', saveProfile);

    // Emoji input handler
    document.getElementById('setup-emoji').addEventListener('input', (e) => {
        document.querySelector('#setup-avatar-preview span').textContent = e.target.value || '😎';
    });
}

export async function checkProfileAndRedirect(user) {
    const userRef = ref(db, 'users/' + user.uid);
    const snapshot = await get(userRef);
    if (snapshot.exists()) {
        // User has profile
        setupPresence(user.uid);
        UI.showScreen('main-screen');
        UI.updateUserInfo(snapshot.val());
    } else {
        // Go to setup
        UI.showScreen('setup-screen');
    }
}

async function saveProfile() {
    const user = auth.currentUser;
    if (!user) return;

    const name = document.getElementById('setup-name').value;
    const emoji = document.getElementById('setup-emoji').value || '😎';
    const bio = document.getElementById('setup-bio').value;

    if (!name) {
        alert("Name is required");
        return;
    }

    // Generate ID
    const uniqueId = 'ar-' + Math.floor(1000 + Math.random() * 9000);
    // Generate DP URL (SVG)
    const dpUrl = `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="%232C2C2C"/><text x="50" y="50" font-family="Arial" font-size="50" text-anchor="middle" dy=".3em">${emoji}</text></svg>`;

    const profileData = {
        name,
        bio,
        userId: uniqueId,
        dpUrl,
        emoji,
        email: user.email
    };

    try {
        await set(ref(db, 'users/' + user.uid), profileData);
        // Also map userId to uid for searching
        await set(ref(db, 'userIds/' + uniqueId), user.uid);

        setupPresence(user.uid);
        UI.showScreen('main-screen');
        UI.updateUserInfo(profileData);
    } catch (e) {
        console.error(e);
        alert("Error saving profile");
    }
}

function setupPresence(uid) {
    const connectedRef = ref(db, '.info/connected');
    const statusRef = ref(db, 'status/' + uid);

    // We listen to the connection state
    // Note: requires importing onValue, which we need to add to imports if using modular properly 
    // but for now relying on just setting onDisconnect once.

    // Actually we need `onValue` to listen to .info/connected
    import("https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js").then(({ onValue }) => {
        onValue(connectedRef, (snap) => {
            if (snap.val() === true) {
                onDisconnect(statusRef).set({ state: 'offline', last_changed: serverTimestamp() });
                set(statusRef, { state: 'online', last_changed: serverTimestamp() });
            }
        });
    });
}
