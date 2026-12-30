// js/app.js
import { injectComponents } from './components.js';
import { AppRouter } from './router.js';
import { AuthManager } from './auth.js';
import { LoggerManager } from './hours-logger.js';
import { RecordsManager } from './records-viewer.js';
import { ProfileManager } from './profile.js';
import { BackupManager } from './backup.js';
import { AppLock } from './applock.js';
import { FinanceManager } from './finance.js';
import { LottoManager } from './lotto.js';
import { CircleManager } from './circle.js';
import { GroupManager } from './groups.js';
import { PWA } from './pwa.js';
import { Updater } from './updater.js';
import { PushManagerUI } from './push.js';
import './toast.js';
import './form-kit.js';
import './photo-pick.js';
import { initKeyboard } from './keyboard.js';
import { OfflineSync } from './offline.js';
import { APP_VERSION } from './version.js';

initApp();

function initApp() {
    try {
        injectComponents();
        FinanceManager.injectComponent();
        LottoManager.injectComponent();
        CircleManager.injectComponent();
        GroupManager.inject();
        
        setupUI();

        PWA.init();
        Updater.init();
        const verText = document.getElementById('appVersionText'), verBtn = document.getElementById('appVersionBtn');
        if (verText) verText.textContent = APP_VERSION;
        // Tapping the version looks for an update (and installs it)
        verBtn?.addEventListener('click', async () => {
            const label = (t) => { verBtn.innerHTML = t; };
            label('Checking…');
            const r = await Updater.manualCheck();
            label({ latest: "You're up to date", updating: 'Updating…', offline: 'You are offline', error: 'Could not check' }[r.state] || 'Checking…');
            setTimeout(() => { verBtn.innerHTML = `Version <span id="appVersionText" class="font-semibold text-slate-500">${APP_VERSION}</span>`; }, 3000);
        });
        AuthManager.init();
        AppRouter.init();
        LoggerManager.init();
        RecordsManager.init();
        ProfileManager.init();
        BackupManager.init();
        AppLock.init();
        PushManagerUI.init();
        OfflineSync.init();
        initKeyboard();
        FinanceManager.init();
        FinanceManager.openReportFromUrl();
        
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

    // Header title follows the page. Profile is a normal page (#/profile) inside the main view, like Records, Finances and Resources.
    const TITLES = { '#/records': 'My Records', '#/log': 'My Records', '#/finance': 'My Finances', '#/resources': 'My Resources', '#/lotto': 'My Lotto', '#/split': 'Split', '#/more': 'More', '#/profile': 'My Profile' };
    window.syncHeader = function() {
        const t = document.getElementById('appTitle');
        const onProfile = window.location.hash === '#/profile';
        document.body.classList.toggle('profile-open', onProfile);
        if (t) t.textContent = TITLES[window.location.hash] || 'My Finances';
        window.FinanceManager?.syncIncludeNcUi?.();
    };

    window.openProfile = function() {
        if (window.location.hash === '#/profile') { document.getElementById('main-view')?.scrollTo?.(0, 0); return; }
        window.location.hash = '#/profile';
    };
    window.toggleAccountMenu = window.openProfile;

    window.closeAllMenus = function() {
        const fabMenu = document.getElementById('fabMenu');
        const fabIcon = document.getElementById('fabIcon');
        window.ProfileManager?.setInlineEditing?.(false);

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
            if (link.getAttribute('href') === currentHash || (link.dataset.also || '').split(' ').includes(currentHash)) {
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
