import { CONFIG, State, API } from './globals.js';
import { ProfileManager } from './profile.js';

// Per-device data that belongs to the signed-in account (view settings, filters, groupings, push opt-out).
// Wiped whenever the account changes so the next user never sees the previous user's settings.
const KEEP = /^(teachingPortalUser|appDataOwner|appUpdateTry|mf_offline_q_.*|mf_ledger_cache_.*)$/;
const wipeUserData = () => {
    try {
        Object.keys(localStorage).filter(k => !KEEP.test(k)).forEach(k => localStorage.removeItem(k));
        sessionStorage.removeItem('pendingCircle');
    } catch (e) { /* storage unavailable */ }
};

export const AuthManager = {
    wipeUserData,
    init: () => {
        AuthManager.checkSession();
        document.getElementById('loginForm').addEventListener('submit', AuthManager.handleLogin);
        document.getElementById('logout-btn')?.addEventListener('click', AuthManager.logout); // Log Out button lives on the Profile page (data-logout), bound by ProfileManager
    },

    checkSession: () => {
        const storedUser = localStorage.getItem('teachingPortalUser');
        if (storedUser) {
            const parsedUser = JSON.parse(storedUser);
            
            if (!parsedUser.id) {
                console.warn("Invalid session detected. Forcing logout.");
                AuthManager.logout();
                return;
            }

            State.currentUser = parsedUser;
            document.getElementById('loginScreen').classList.add('hidden');
            document.getElementById('app-shell').classList.remove('hidden');
            document.getElementById('app-shell').classList.add('flex');
            AuthManager.updateUI();
        } else {
            document.getElementById('loginScreen').classList.remove('hidden');
            document.getElementById('app-shell').classList.add('hidden');
        }
    },

    updateUI: () => {
        if (!State.currentUser) return;
        const fallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(State.currentUser.name)}&background=1e3a8a&color=fff`;
        const avatarUrl = State.currentUser.avatar || fallback;
        
        document.getElementById('navUserName').innerText = State.currentUser.name;
        document.getElementById('navAvatar').src = avatarUrl;
        
        const welcomeName = document.getElementById('welcomeName');
        const welcomeAvatar = document.getElementById('welcomeAvatar');
        if (welcomeName) welcomeName.innerText = State.currentUser.name;
        if (welcomeAvatar) welcomeAvatar.src = avatarUrl;
        
        const profName = document.getElementById('profName');
        const profPreview = document.getElementById('profAvatarPreview');
        if (profName) profName.value = State.currentUser.name;
        if (profPreview) {
            profPreview.src = avatarUrl;
            profPreview.classList.remove('hidden');
        }

        // Force UI refresh for the account menu and profile modals
        ProfileManager.syncUI();
    },

    handleLogin: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('loginBtn');
        const err = document.getElementById('loginError');
        btn.disabled = true; btn.innerText = "Verifying..."; err.classList.add('hidden');
        
        try {
            const url = `${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`;
            const res = await fetch(url, { 
                method: 'POST', 
                body: JSON.stringify({ 
                    action: 'login', 
                    username: document.getElementById('loginUser').value, 
                    password: document.getElementById('loginPass').value 
                }) 
            });
            const data = await res.json();
            
            if (data.status === 'success') {
                const prev = localStorage.getItem('appDataOwner');
                const changed = prev !== String(data.user.id);
                if (changed) wipeUserData();
                localStorage.setItem('appDataOwner', String(data.user.id));
                localStorage.setItem('teachingPortalUser', JSON.stringify(data.user));
                // A different account: reload so no in-memory state from the previous account survives.
                if (changed) { window.location.hash = '#/welcome'; window.location.reload(); return; }
                AuthManager.checkSession();
            } else {
                err.innerText = "Invalid credentials"; err.classList.remove('hidden');
            }
        } catch (error) {
            err.innerText = "Connection error. Ensure Cloudflare Worker is running."; err.classList.remove('hidden');
        }
        btn.disabled = false; btn.innerText = "Sign In";
    },

    logout: async () => {
        // Unlink this device's push alerts from the account being signed out (best effort).
        try {
            const reg = 'serviceWorker' in navigator && 'PushManager' in window ? await navigator.serviceWorker.ready : null;
            const sub = reg && await reg.pushManager.getSubscription();
            if (sub) {
                await Promise.race([
                    API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'remove_push_subscription', endpoint: sub.endpoint }),
                    new Promise(r => setTimeout(r, 2500))
                ]);
                await sub.unsubscribe();
            }
        } catch (e) { /* ignore */ }
        localStorage.removeItem('teachingPortalUser');
        window.AppLock?.disable();
        wipeUserData();
        State.currentUser = null;
        document.getElementById('loginForm')?.reset();
        window.location.hash = '#/welcome';
        window.location.reload();
    }
};
