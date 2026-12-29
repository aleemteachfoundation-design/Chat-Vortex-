import firebaseConfig from './config.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-database.js";

import * as UI from './ui.js';
import * as Auth from './auth.js';
import * as Chat from './chat.js';
import * as Call from './call.js';

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

// Global State
export let currentUser = null;

document.addEventListener('DOMContentLoaded', () => {
    // Check Auth State
    onAuthStateChanged(auth, (user) => {
        if (user) {
            currentUser = user;
            // Check if profile exists (simple check, strictly we should check DB)
            // For now, assume if logged in, we try to go to main, 
            // but Auth module will handle profile completion check if needed.
            Auth.checkProfileAndRedirect(user);
        } else {
            currentUser = null;
            UI.showScreen('auth-screen');
        }
    });

    // Initialize Modules
    Auth.init();
    Chat.init();
    Call.init();
    UI.init();
});
