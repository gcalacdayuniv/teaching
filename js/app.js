// js/app.js
import { injectComponents } from './components.js';
import { AppRouter } from './router.js';
import { AuthManager } from './auth.js';
import { LoggerManager } from './hours-logger.js';
import { RecordsManager } from './records-viewer.js';
import { ProfileManager } from './profile.js';
import { FinanceManager } from './finance.js';
import { PWA } from './pwa.js';
import { Updater } from './updater.js';
import { PushManagerUI } from './push.js';
import { APP_VERSION } from './version.js';

initApp();

function initApp() {
    try {
        injectComponents();
        FinanceManager.injectComponent();
        
        setupUI();

        PWA.init();
        Updater.init();
        const verText = document.getElementById('appVersionText'), verBtn = document.getElementById('appCheckUpdateBtn');
        if (verText) verText.textContent = APP_VERSION;
        verBtn?.addEventListener('click', async () => {
            verBtn.textContent = 'Checking…';
            const r = await Updater.manualCheck();
            verBtn.textContent = { latest: "You're up to date", updating: 'Updating…', offline: 'You are offline', error: 'Could not check' }[r.state] || 'Check for updates';
            setTimeout(() => { verBtn.textContent = 'Check for updates'; }, 4000);
        });
        AuthManager.init();
        AppRouter.init();
        LoggerManager.init();
        RecordsManager.init();
        ProfileManager.init();
        PushManagerUI.init();
        FinanceManager.init();
        
        console.log("Teaching Portal Modular Architecture Loaded Successfully");
    } catch (error) {
        console.error("Critical Failure during App Initialization:", error);
    }
}

function setupUI() {
    window.toggleFAB = function() {
        const fabMenu = document.getElementById('fabMenu');
        const fabIcon = document.getElementById('fabIcon');
        const fabBtn = document.getElementById('fabBtn');
        const open = fabMenu.classList.contains('hidden');

        fabMenu.classList.toggle('hidden', !open);
        fabIcon.style.transform = open ? 'rotate(135deg)' : 'rotate(0deg)';
        fabBtn?.setAttribute('aria-expanded', String(open));
    };

    // Header title follows the page; Profile overrides it while open. The not-counted switch lives beside the bell on Finances only.
    const TITLES = { '#/records': 'My Records', '#/log': 'My Records', '#/finance': 'My Finances', '#/resources': 'My Resources' };
    window.syncHeader = function() {
        const t = document.getElementById('appTitle');
        if (t) t.textContent = document.body.classList.contains('profile-open') ? 'My Profile' : (TITLES[window.location.hash] || 'My Finances');
        window.FinanceManager?.syncIncludeNcUi?.();
    };

    window.toggleAccountMenu = function() {
        const menu = document.getElementById('accountMenu');
        const backdrop = document.getElementById('menuBackdrop');
        
        if (menu.classList.contains('translate-x-full')) {
            menu.classList.remove('translate-x-full');
            backdrop.classList.remove('hidden');
            document.body.classList.add('profile-open');
            document.getElementById('fabMenu')?.classList.add('hidden');
            if(window.ProfileManager && window.ProfileManager.syncUI) {
                window.ProfileManager.syncUI();
            }
        } else {
            menu.classList.add('translate-x-full');
            backdrop.classList.add('hidden');
            document.body.classList.remove('profile-open');
            window.ProfileManager?.setInlineEditing?.(false);
        }
        window.syncHeader();
    };

    window.closeAllMenus = function() {
        const accountMenu = document.getElementById('accountMenu');
        const backdrop = document.getElementById('menuBackdrop');
        const fabMenu = document.getElementById('fabMenu');
        const fabIcon = document.getElementById('fabIcon');
        
        if (accountMenu && !accountMenu.classList.contains('translate-x-full')) {
            accountMenu.classList.add('translate-x-full');
        }
        if (backdrop) backdrop.classList.add('hidden');
        document.body.classList.remove('profile-open');
        window.ProfileManager?.setInlineEditing?.(false);
        
        window.syncHeader();
        if (fabMenu && !fabMenu.classList.contains('hidden')) {
            fabMenu.classList.add('hidden');
            if (fabIcon) fabIcon.style.transform = 'rotate(0deg)';
            document.getElementById('fabBtn')?.setAttribute('aria-expanded', 'false');
        }
    };

    window.openResourceModal = function() {
        const modal = document.getElementById('resourceModal');
        if (modal) {
            document.getElementById('resourceForm').reset();
            document.getElementById('resourceId').value = '';
            document.getElementById('resourceModalTitle').textContent = 'Add Link';
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    };

    const syncActiveNav = () => {
        const currentHash = window.location.hash;
        document.querySelectorAll('.menu-link').forEach(link => {
            if (link.getAttribute('href') === currentHash) {
                link.classList.add('bg-blue-100', 'text-blue-700');
                link.classList.remove('text-gray-500');
            } else {
                link.classList.remove('bg-blue-100', 'text-blue-700');
                link.classList.add('text-gray-500');
            }
        });
    };

    // Highlight the correct tab on first load / page refresh, not only after a hash change
    syncActiveNav();
    window.syncHeader();

    // Subtle haptic tick on tab bar taps (where supported)
    document.getElementById('bottomNavContainer')?.addEventListener('click', (e) => {
        if (e.target.closest('.tab-item, .tab-fab') && navigator.vibrate) navigator.vibrate(8);
        // Tapping a page tab while Profile is open returns to that page (even if it is the current one)
        if (e.target.closest('.menu-link')) window.closeAllMenus();
    });

    window.addEventListener('hashchange', () => {
        syncActiveNav();

        window.closeAllMenus();
        window.syncHeader();
        
        if (window.closeProfileModals) {
            window.closeProfileModals();
        }
    });
}
