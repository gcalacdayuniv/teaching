import { CONFIG, State } from './globals.js';
import { AuthManager } from './auth.js';
import { copyDbConnectPrompt } from './db-connect-prompt.js';

// Draws a picture no bigger than `max` px on its longest side as a JPEG data URL
const scaleJpeg = (img, max, q) => {
    let w = img.width, h = img.height;
    const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', q);
};

export const ProfileManager = {
    pendingAvatar: "",
    pendingAvatarFull: "",
    // Open the photo large: the small copy shows at once, the sharp copy replaces it when it arrives
    async viewAvatar() {
        const src = document.getElementById('menuAvatar')?.src;
        if (src) window.FinanceManager?.viewImage?.(src);
        try {
            const r = await (await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify({ action: 'get_avatar_full', userId: State.currentUser.id }) })).json();
            const v = document.getElementById('viewerImage');
            if (r.avatar && v && !document.getElementById('imageViewerModal').classList.contains('hidden')) v.src = r.avatar;
        } catch { /* the small copy stays */ }
    },

    init: () => {
        window.ProfileManager = ProfileManager;
        window.openUpdateDetailsModal = ProfileManager.openDetailsModal;
        window.openProfilePicModal = ProfileManager.openAvatarModal;
        window.openChangePasswordModal = ProfileManager.openPasswordModal;
        
        // ADDED: Global bindings for Import DB
        window.openImportDbModal = ProfileManager.openImportDbModal;
        window.deleteImportedDb = ProfileManager.deleteImportedDb;
        window.editImportedDbDefaults = ProfileManager.editImportedDbDefaults;
        window.saveImportedDbDefaults = ProfileManager.saveImportedDbDefaults;
        window.closeProfileModals = ProfileManager.closeAllModals;
        window.copyDbConnectPrompt = copyDbConnectPrompt;

        document.getElementById('detailsForm')?.addEventListener('submit', ProfileManager.saveDetails);
        document.getElementById('passwordForm')?.addEventListener('submit', ProfileManager.savePassword);
        document.getElementById('avatarForm')?.addEventListener('submit', ProfileManager.saveAvatar);
        
        // ADDED: Listener for the Import DB Form
        document.getElementById('addImportDbForm')?.addEventListener('submit', ProfileManager.addImportedDb);
        
        document.getElementById('modalAvatarInput')?.addEventListener('change', ProfileManager.handleImageSelection);

        document.getElementById('profileInlineForm')?.addEventListener('submit', ProfileManager.saveInlineDetails);
        document.getElementById('profileEditBtn')?.addEventListener('click', () => ProfileManager.setInlineEditing(true));
        document.getElementById('profileCancelBtn')?.addEventListener('click', () => ProfileManager.setInlineEditing(false));
        // Tapping the photo shows it full screen; only the camera badge changes it
        document.getElementById('profAvatarView')?.addEventListener('click', () => ProfileManager.viewAvatar());
        document.getElementById('profAvatarBtn')?.addEventListener('click', () => {
            ProfileManager.setInlineEditing(true, false);
            document.getElementById('profAvatarInput')?.click();
        });
        document.getElementById('profAvatarInput')?.addEventListener('change', ProfileManager.inlineAvatarSelected);
        document.querySelectorAll('#accountMenu [data-logout]').forEach(b => b.addEventListener('click', AuthManager.logout));

        ProfileManager.syncUI();
    },

    syncUI: () => {
        const u = State.currentUser;
        if (!u) return;
        const $ = (id) => document.getElementById(id);

        if ($('menuAvatar')) $('menuAvatar').src = u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name || 'U')}&background=1e3a8a&color=fff`;
        if ($('menuName')) $('menuName').innerText = u.name || u.username || 'User';
        if ($('menuUsername')) $('menuUsername').innerText = u.username ? `@${u.username}` : '';

        // Quick counts from what is already loaded (shown as "-" until the data exists)
        const fm = window.FinanceManager?.rawData;
        if ($('menuStatTx')) $('menuStatTx').innerText = fm?.transactions ? fm.transactions.length : '-';
        if ($('menuStatProj')) $('menuStatProj').innerText = fm?.projects ? fm.projects.length : '-';
        if ($('menuStatDb')) $('menuStatDb').innerText = window.FinanceManager?.externalDbCount ?? '-';

        ProfileManager.fillInlineFields();
    },

    fillInlineFields: () => {
        if (document.getElementById('profName')?.disabled === false) return; // don't overwrite an edit in progress
        const u = State.currentUser || {};
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        set('profName', u.name); set('profUser', u.username); set('profEmail', u.email); set('profContact', u.contact);
    },

    // Inline editing in the profile overlay: Edit unlocks the fields, Save posts them, Cancel restores
    inlineAvatarSelected: (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                ProfileManager.pendingAvatar = scaleJpeg(img, 200, 0.7);
                ProfileManager.pendingAvatarFull = scaleJpeg(img, 1280, 0.85);
                document.getElementById('menuAvatar').src = ProfileManager.pendingAvatar;
                document.getElementById('profPassRow')?.classList.remove('hidden');
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    },

    setInlineEditing: (on, focus = true) => {
        if (on) { const c = document.getElementById('profAccountCard'); if (c) c.open = true; }
        ['profName', 'profUser', 'profEmail', 'profContact'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = !on; });
        document.getElementById('profileEditBtn')?.classList.toggle('hidden', on);
        document.getElementById('profileSaveBtn')?.classList.toggle('hidden', !on);
        document.getElementById('profileCancelBtn')?.classList.toggle('hidden', !on);
        if (on) { if (focus) document.getElementById('profName')?.focus(); }
        else {
            ProfileManager.pendingAvatar = ''; ProfileManager.pendingAvatarFull = '';
            const pr = document.getElementById('profPassRow'); pr?.classList.add('hidden');
            const pw = document.getElementById('profAvatarPass'); if (pw) pw.value = '';
            ProfileManager.fillInlineFields();
            const u = State.currentUser;
            if (u && document.getElementById('menuAvatar')) document.getElementById('menuAvatar').src = u.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(u.name || 'U')}&background=1e3a8a&color=fff`;
        }
    },

    saveInlineDetails: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('profileSaveBtn');
        const original = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        btn.disabled = true;

        const payload = {
            action: 'update_details',
            id: State.currentUser.id,
            name: document.getElementById('profName').value.trim(),
            username: document.getElementById('profUser').value.trim(),
            email: document.getElementById('profEmail').value.trim(),
            contact: document.getElementById('profContact').value.trim()
        };

        try {
            // A new photo needs the password (same rule as before); do it first so a wrong password changes nothing
            if (ProfileManager.pendingAvatar) {
                const pass = document.getElementById('profAvatarPass').value;
                if (!pass) { window.FormKit.setError(document.getElementById('profAvatarPass'), 'Enter your password to save the new photo.'); return; }
                const ar = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify({ action: 'update_avatar', id: State.currentUser.id, avatar: ProfileManager.pendingAvatar, avatarFull: ProfileManager.pendingAvatarFull, password: pass }) });
                const ad = await ar.json();
                if (ad.status !== 'success') { window.FormKit.setError(document.getElementById('profAvatarPass'), 'Photo not saved: ' + (ad.message || 'Incorrect password')); return; }
                State.currentUser.avatar = ad.newAvatar || ProfileManager.pendingAvatar;
                ProfileManager.pendingAvatar = ''; ProfileManager.pendingAvatarFull = '';
            }
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify(payload) });
            const data = await res.json();
            if (data.status === 'success') {
                Object.assign(State.currentUser, { name: payload.name, username: payload.username, email: payload.email, contact: payload.contact });
                localStorage.setItem('teachingPortalUser', JSON.stringify(State.currentUser));
                if (AuthManager.updateUI) AuthManager.updateUI();
                ProfileManager.setInlineEditing(false);
                ProfileManager.syncUI();
            } else {
                window.FormKit.setError(document.getElementById(/user/i.test(data.message || '') ? 'profUser' : 'profName'), data.message || 'Could not save your details.');
            }
        } catch (err) {
            window.Toast.show('Connection error while updating details.', { kind: 'error' });
        } finally {
            btn.innerHTML = original;
            btn.disabled = false;
        }
    },

    openDetailsModal: () => {
        document.getElementById('detailsName').value = State.currentUser?.name || '';
        document.getElementById('detailsUser').value = State.currentUser?.username || '';
        document.getElementById('detailsEmail').value = State.currentUser?.email || '';
        document.getElementById('detailsContact').value = State.currentUser?.contact || '';
        
        const modal = document.getElementById('detailsModal');
        if(modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    },

    openAvatarModal: () => {
        document.getElementById('modalAvatarPreview').src = State.currentUser?.avatar || '';
        document.getElementById('modalAvatarInput').value = '';
        document.getElementById('avatarPass').value = '';
        ProfileManager.pendingAvatar = ''; ProfileManager.pendingAvatarFull = '';
        
        const modal = document.getElementById('avatarModal');
        if(modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    },

    openPasswordModal: () => {
        document.getElementById('passwordForm')?.reset();
        
        const modal = document.getElementById('passwordModal');
        if(modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    },

    // ADDED: Function to open DB Modal and load the list
    openImportDbModal: () => {
        ProfileManager.loadImportedDbs();
        const modal = document.getElementById('importDbModal');
        if(modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    },

    closeAllModals: () => {
        // ADDED: 'importDbModal' to the array of modals to close
        ['detailsModal', 'avatarModal', 'passwordModal', 'importDbModal'].forEach(id => {
            const el = document.getElementById(id);
            if(el) {
                el.classList.add('hidden');
                el.classList.remove('flex');
            }
        });
    },

    handleImageSelection: (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = function(event) {
            const img = new Image();
            img.onload = function() {
                ProfileManager.pendingAvatar = scaleJpeg(img, 200, 0.7);
                ProfileManager.pendingAvatarFull = scaleJpeg(img, 1280, 0.85);
                document.getElementById('modalAvatarPreview').src = ProfileManager.pendingAvatar;
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    },

    saveDetails: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('detailsBtn');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
        btn.disabled = true;

        const payload = {
            action: 'update_details',
            id: State.currentUser.id,
            name: document.getElementById('detailsName').value,
            username: document.getElementById('detailsUser').value,
            email: document.getElementById('detailsEmail').value,
            contact: document.getElementById('detailsContact').value
        };

        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify(payload) });
            const data = await res.json();
            
            if (data.status === 'success') {
                State.currentUser.name = payload.name;
                State.currentUser.username = payload.username;
                State.currentUser.email = payload.email;
                State.currentUser.contact = payload.contact;
                
                localStorage.setItem('teachingPortalUser', JSON.stringify(State.currentUser));
                if (AuthManager.updateUI) AuthManager.updateUI();
                ProfileManager.syncUI();
                
                ProfileManager.closeAllModals();
                window.Toast.show("Profile details updated successfully!", { kind: 'success' });
            } else { 
                window.FormKit.setError(document.getElementById(/user/i.test(data.message || '') ? 'detailsUser' : 'detailsName'), data.message || 'Could not save your details.'); 
            }
        } catch (error) { 
            window.Toast.show("Connection error while updating details.", { kind: 'error' });
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    },

    savePassword: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('passwordBtn');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
        btn.disabled = true;

        const payload = {
            action: 'update_password',
            id: State.currentUser.id,
            currentPassword: document.getElementById('passCurrent').value,
            newPassword: document.getElementById('passNew').value
        };

        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify(payload) });
            const data = await res.json();
            
            if (data.status === 'success') {
                ProfileManager.closeAllModals();
                window.Toast.show("Password changed successfully!", { kind: 'success' });
            } else { 
                window.FormKit.setError(document.getElementById('passCurrent'), data.message || 'Incorrect current password'); 
            }
        } catch (error) { 
            window.Toast.show("Connection error while updating password.", { kind: 'error' });
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    },

    saveAvatar: async (e) => {
        e.preventDefault();
        if (!ProfileManager.pendingAvatar) {
            return window.Toast.show("Please choose a photo to upload.");
        }

        const pass = document.getElementById('avatarPass').value;
        const btn = document.getElementById('avatarBtn');
        const originalText = btn.innerHTML;
        
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading...';
        btn.disabled = true;

        const payload = {
            action: 'update_avatar',
            id: State.currentUser.id,
            avatar: ProfileManager.pendingAvatar,
            avatarFull: ProfileManager.pendingAvatarFull,
            password: pass
        };

        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify(payload) });
            const data = await res.json();
            
            if (data.status === 'success') {
                State.currentUser.avatar = data.newAvatar || ProfileManager.pendingAvatar;
                
                localStorage.setItem('teachingPortalUser', JSON.stringify(State.currentUser));
                
                if (AuthManager.updateUI) AuthManager.updateUI();
                ProfileManager.syncUI();
                
                ProfileManager.closeAllModals();
                window.Toast.show("Profile picture uploaded successfully!", { kind: 'success' });
            } else { 
                window.Toast.show("Error: " + (data.message || 'Incorrect password'), { kind: 'error' }); 
            }
        } catch (error) { 
            window.Toast.show("Connection error while uploading avatar.", { kind: 'error' });
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    },

    // ADDED: Function to fetch existing DBs from worker
    loadImportedDbs: async () => {
        const listContainer = document.getElementById('importedDbList');
        if (!listContainer) return;
        
        listContainer.innerHTML = '<div class="text-center text-sm text-gray-500 py-4"><i class="fas fa-spinner fa-spin"></i> Loading databases...</div>';
        
        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { 
                method: 'POST', 
                body: JSON.stringify({ action: 'get_imported_dbs', userId: State.currentUser.id }) 
            });
            const data = await res.json();
            
            if (data.status === 'success') {
                if (data.databases.length === 0) {
                    listContainer.innerHTML = '<div class="text-center text-xs text-gray-400 py-3">No imported databases yet.</div>';
                    return;
                }
                
                listContainer.innerHTML = data.databases.map(db => `
                    <div class="flex justify-between items-center p-3 border border-gray-100 rounded-lg bg-gray-50">
                        <div class="flex-1 min-w-0 pr-3">
                            <p class="text-sm font-bold text-gray-800 truncate">${db.Project_Name || 'Ordinary income & expenses'}</p>
                            <p class="text-xs text-gray-500 truncate">${db.API_URL}</p>
                            ${(db.Default_Main_Group || db.Default_Sub_Group || db.Default_Regularity || db.Default_Necessity || Number(db.Default_Exclude) === 1) ? `<p class="text-[10px] text-violet-600 mt-0.5">Defaults: ${[db.Default_Main_Group, db.Default_Sub_Group, db.Default_Regularity, db.Default_Necessity, Number(db.Default_Exclude) === 1 ? 'Not counted' : ''].filter(Boolean).join(' · ')}</p>` : ''}
                        </div>
                        <button onclick="window.editImportedDbDefaults('${db.ID}')" class="text-slate-400 hover:bg-slate-100 rounded p-2 shrink-0 transition" title="Project name and default tags" aria-label="Project name and default tags"><i class="fas fa-tags"></i></button>
                        <button onclick="window.deleteImportedDb('${db.ID}')" class="text-red-500 hover:bg-red-50 rounded p-2 shrink-0 transition">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </div>
                    <div id="dbDef-${db.ID}" style="display:none" class="-mt-1 mb-1 p-2.5 rounded-lg border border-violet-100 bg-violet-50/50 space-y-2">
                        <input type="text" id="dbDefProj-${db.ID}" maxlength="80" value="${String(db.Project_Name || '').replace(/"/g, '&quot;')}" aria-label="Project name" placeholder="Project name (optional, empty = ordinary income &amp; expenses)" class="w-full px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                        <div class="grid grid-cols-2 gap-2">
                            <input type="text" id="dbDefMain-${db.ID}" maxlength="80" value="${String(db.Default_Main_Group || '').replace(/"/g, '&quot;')}" aria-label="Default main group" placeholder="Main group (default)" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                            <input type="text" id="dbDefSub-${db.ID}" maxlength="80" value="${String(db.Default_Sub_Group || '').replace(/"/g, '&quot;')}" aria-label="Default sub-group" placeholder="Sub-group (default)" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                        </div>
                        <div class="grid grid-cols-2 gap-2">
                            <select id="dbDefReg-${db.ID}" aria-label="Default regularity" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">${['', 'Fixed', 'Regular', 'Occasional', 'One-time'].map(o => `<option value="${o}"${o === (db.Default_Regularity || '') ? ' selected' : ''}>${o || 'Regularity: none'}</option>`).join('')}</select>
                            <select id="dbDefNec-${db.ID}" aria-label="Default need or want" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">${['', 'Need', 'Want', 'Savings'].map(o => `<option value="${o}"${o === (db.Default_Necessity || '') ? ' selected' : ''}>${o || 'Need/Want: none'}</option>`).join('')}</select>
                        </div>
                        <label class="flex items-center gap-2 text-xs font-semibold text-gray-600"><input type="checkbox" id="dbDefExcl-${db.ID}" class="w-4 h-4"${Number(db.Default_Exclude) === 1 ? ' checked' : ''}> Don't count in net balance</label>
                        <button type="button" onclick="window.saveImportedDbDefaults('${db.ID}')" class="w-full py-1.5 rounded-lg bg-violet-600 text-white text-xs font-bold">Save</button>
                    </div>
                `).join('');
            } else {
                listContainer.innerHTML = '<div class="text-center text-xs text-red-400 py-3">Failed to load databases.</div>';
            }
        } catch (error) {
            listContainer.innerHTML = '<div class="text-center text-xs text-red-400 py-3">Connection error.</div>';
        }
    },

    // ADDED: Function to submit the new DB
    addImportedDb: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('addImportDbBtn');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Importing...';
        btn.disabled = true;

        const payload = {
            action: 'add_imported_db',
            userId: State.currentUser.id, // Fixed parameter name
            projectName: (document.getElementById('importDbName').value || '').trim(),
            apiUrl: document.getElementById('importDbUrl').value,
            defaultRegularity: document.getElementById('importDbReg')?.value || null,
            defaultNecessity: document.getElementById('importDbNec')?.value || null,
            defaultExclude: !!document.getElementById('importDbExcl')?.checked,
            defaultMainGroup: (document.getElementById('importDbMain')?.value || '').trim(),
            defaultSubGroup: (document.getElementById('importDbSub')?.value || '').trim()
        };

        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { 
                method: 'POST', 
                body: JSON.stringify(payload) 
            });
            const data = await res.json();
            
            if (data.status === 'success') {
                document.getElementById('addImportDbForm').reset();
                ProfileManager.loadImportedDbs();
            } else { 
                window.Toast.show("Error adding database: " + (data.message || 'Unknown error'), { kind: 'error' }); 
            }
        } catch (error) { 
            window.Toast.show("Connection error while adding database.", { kind: 'error' });
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    },

    // Open / close the inline default-tags editor of a connected database
    editImportedDbDefaults: (dbId) => {
        const box = document.getElementById(`dbDef-${dbId}`);
        if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
    },

    saveImportedDbDefaults: async (dbId) => {
        const v = (k) => document.getElementById(`dbDef${k}-${dbId}`);
        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify({ action: 'update_imported_db_defaults', userId: State.currentUser.id, dbId, defaultRegularity: v('Reg').value, defaultNecessity: v('Nec').value, defaultExclude: v('Excl').checked, defaultMainGroup: v('Main').value.trim(), defaultSubGroup: v('Sub').value.trim(), projectName: v('Proj').value.trim() }) });
            const data = await res.json();
            if (data.status !== 'success') throw new Error(data.message);
            ProfileManager.loadImportedDbs();
            window.FinanceManager?.refreshLedger?.();
        } catch (e) { window.Toast.show('Could not save the defaults.', { kind: 'error' }); }
    },

    // ADDED: Function to delete a database
    deleteImportedDb: async (dbId) => {
        if (!confirm("Are you sure you want to remove this imported database?")) return;
        
        try {
            const res = await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { 
                method: 'POST', 
                body: JSON.stringify({ action: 'remove_imported_db', userId: State.currentUser.id, dbId: dbId }) 
            });
            const data = await res.json();
            
            if (data.status === 'success') {
                ProfileManager.loadImportedDbs();
            } else { 
                window.Toast.show("Error removing database: " + (data.message || 'Unknown error'), { kind: 'error' }); 
            }
        } catch (error) { 
            window.Toast.show("Connection error while removing database.", { kind: 'error' });
        }
    }
};
