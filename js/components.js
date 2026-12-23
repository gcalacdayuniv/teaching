// js/components.js

export function injectComponents() {
    const mainView = document.getElementById('main-view');
    const overlayContainer = document.getElementById('overlay-container');

    overlayContainer.innerHTML = `
        <div id="loginScreen" class="fixed inset-0 bg-gradient-to-br from-slate-900 via-blue-900 to-blue-700 z-[200] flex flex-col items-center justify-center p-4 hidden">
            <div class="bg-white/95 backdrop-blur p-8 rounded-3xl shadow-2xl w-full max-w-sm">
                <div class="text-center mb-7">
                    <span class="inline-flex w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 text-white items-center justify-center shadow-lg mb-3"><i class="fas fa-wallet text-2xl"></i></span>
                    <h1 class="text-2xl font-bold tracking-tight text-slate-900">My Finances</h1>
                    <p class="text-sm text-slate-500 mt-1">Sign in to your account</p>
                </div>
                <form id="loginForm" class="space-y-4" data-fk>
                    <input type="text" id="loginUser" data-fl="Username" data-msg="Enter your username." required autocomplete="username" autocapitalize="none" class="w-full border border-slate-200 px-3 rounded-xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-blue-500 bg-slate-50 focus:bg-white text-sm">
                    <input type="password" id="loginPass" data-fl="Password" data-msg="Enter your password." required autocomplete="current-password" class="w-full border border-slate-200 px-3 rounded-xl outline-none focus:ring-4 focus:ring-blue-100 focus:border-blue-500 bg-slate-50 focus:bg-white text-sm">
                    <button type="submit" id="loginBtn" class="w-full bg-gradient-to-r from-blue-600 to-blue-700 text-white font-semibold p-3 rounded-xl hover:from-blue-700 hover:to-blue-800 transition shadow-lg shadow-blue-600/25 mt-2">Sign In</button>
                    <p id="loginError" class="text-red-500 text-sm text-center font-semibold hidden"></p>
                </form>
            </div>
        </div>

        <div id="paymentModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-6 w-full max-w-sm shadow-2xl">
                <h2 class="text-lg font-bold mb-4">Confirm Payment</h2>
                <input type="date" id="selectedPaymentDate" class="w-full border p-2.5 rounded-lg mb-4 outline-none text-sm">
                <div class="flex justify-end gap-2"><button id="cancelPaymentBtn" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700">Cancel</button><button id="confirmPaymentBtn" class="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-bold">Mark Paid</button></div>
            </div>
        </div>

        <div id="summaryModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-md shadow-2xl flex flex-col max-h-[80vh]">
                <div class="flex justify-between items-center mb-4 border-b pb-2"><h2 id="summaryModalTitle" class="font-bold text-lg sm:text-xl">Details</h2><button id="closeSummaryBtn" class="text-gray-400 text-xl hover:text-gray-600 transition"><i class="fas fa-times"></i></button></div>
                <div class="overflow-y-auto w-full flex-1"><table class="w-full min-w-full text-xs sm:text-sm border"><thead class="bg-gray-50 sticky top-0"><tr><th id="summaryCol1" class="p-3 text-left">Date</th><th id="summaryCol2" class="p-3 text-right">Value</th></tr></thead><tbody id="summaryTableBody" class="divide-y"></tbody></table></div>
            </div>
        </div>

        <div id="editRecordsModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">
                <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center rounded-t-xl shrink-0">
                    <h2 class="text-slate-800 font-bold text-base sm:text-lg"><i class="fas fa-edit mr-2 text-amber-500"></i>Edit Selected Records</h2>
                    <button type="button" id="closeEditRecordsBtn" class="text-slate-400 hover:text-slate-700 shrink-0"><i class="fas fa-times text-xl"></i></button>
                </div>
                <div class="p-3 sm:p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50 rounded-b-xl">
                    <form id="editRecordsForm" class="space-y-4">
                        <div id="editRecordsContainer" class="space-y-4"></div>
                        <div class="flex justify-end gap-2 mt-4 pt-4 border-t border-gray-200">
                            <button type="button" id="cancelEditRecordsBtn" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition bg-gray-200 rounded-lg">Cancel</button>
                            <button type="submit" id="saveEditRecordsBtn" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold shadow hover:bg-blue-700 transition">Save Changes</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>

        <div id="duplicateRecordsModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">
                <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center rounded-t-xl shrink-0">
                    <h2 class="text-slate-800 font-bold text-base sm:text-lg"><i class="fas fa-copy mr-2 text-green-600"></i>Duplicate Selected Records</h2>
                    <button type="button" id="closeDuplicateRecordsBtn" class="text-slate-400 hover:text-slate-700 shrink-0"><i class="fas fa-times text-xl"></i></button>
                </div>
                <div class="p-3 sm:p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50 rounded-b-xl">
                    <form id="duplicateRecordsForm" class="space-y-4">
                        <div id="duplicateRecordsContainer" class="space-y-4"></div>
                        <div class="flex justify-end gap-2 mt-4 pt-4 border-t border-gray-200">
                            <button type="button" id="cancelDuplicateRecordsBtn" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition bg-gray-200 rounded-lg">Cancel</button>
                            <button type="submit" id="saveDuplicateRecordsBtn" class="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-bold shadow hover:bg-green-700 transition">Save Duplicates</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>

        <div id="resArchiveModal" class="fixed inset-0 z-[300] bg-slate-50 hidden flex-col" role="dialog" aria-modal="true" aria-label="Archived links">
            <div class="shrink-0 bg-white border-b border-slate-100 px-4 pb-3" style="padding-top:max(0.75rem, env(safe-area-inset-top))">
                <div class="flex items-center justify-between">
                    <div><h2 class="font-bold text-slate-800 text-base flex items-center gap-2"><i class="fas fa-box-archive text-slate-400"></i>Archived links</h2><p id="resArchiveTitleCount" class="text-xs text-slate-400 mt-0.5"></p></div>
                    <button type="button" id="resArchiveClose" class="w-9 h-9 text-slate-400 hover:text-slate-700" aria-label="Close archive"><i class="fas fa-times text-lg"></i></button>
                </div>
                <div class="relative mt-3">
                    <i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
                    <input id="resArchiveSearch" type="search" autocomplete="off" placeholder="Search archived links" aria-label="Search archived links" class="w-full h-10 pl-10 pr-3 rounded-xl bg-slate-100 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-blue-100 border border-transparent focus:border-blue-300">
                </div>
            </div>
            <ul id="resArchiveList" class="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white" style="padding-bottom:max(1rem, env(safe-area-inset-bottom))"></ul>
        </div>

        <div id="resourceModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-sm shadow-2xl">
                <h2 id="resourceModalTitle" class="text-lg font-bold mb-4 text-gray-800">Add Link</h2>
                <form id="resourceForm" class="space-y-3">
                    <input type="hidden" id="resourceId">
                    <div>
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1">Category</label>
                        <input type="text" id="resourceCategory" required class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500" list="existingCategories">
                        <datalist id="existingCategories"></datalist>
                    </div>
                    <div>
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1">Action Type</label>
                        <select id="resourceActionType" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                            <option value="link">Just a Link</option>
                            <option value="create_doc">Create New Public Google Doc</option>
                            <option value="create_sheet">Create New Public Google Sheet</option>
                            <option value="create_slide">Create New Public Google Slide</option>
                            <option value="duplicate">Duplicate Existing Google File</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1">Title</label>
                        <input type="text" id="resourceTitle" required class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    </div>
                    <div id="urlContainer">
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1" id="urlLabel">URL Address</label>
                        <input type="url" id="resourceUrl" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    </div>
                    <div class="flex justify-end gap-2 mt-5">
                        <button type="button" onclick="document.getElementById('resourceModal').classList.add('hidden'); document.getElementById('resourceModal').classList.remove('flex');" id="cancelResourceBtn" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition">Cancel</button>
                        <button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold shadow hover:bg-blue-700 transition">Save Link</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="deleteResourceModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-sm shadow-2xl">
                <h2 class="text-lg font-bold mb-4 text-gray-800"><i class="fas fa-exclamation-triangle text-red-600 mr-2"></i>Delete Resource</h2>
                <p class="text-xs text-gray-600 mb-4">Are you sure you want to remove this link? Please confirm with your password.</p>
                <form id="deleteResourceForm" class="space-y-3">
                    <input type="hidden" id="deleteResourceId">
                    <div>
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1">Confirm Password</label>
                        <input type="password" id="deleteResourcePassword" required class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-red-500">
                    </div>
                    <div class="flex justify-end gap-2 mt-5">
                        <button type="button" onclick="document.getElementById('deleteResourceModal').classList.add('hidden'); document.getElementById('deleteResourceModal').classList.remove('flex');" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition">Cancel</button>
                        <button type="submit" id="deleteResourceBtn" class="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-bold shadow hover:bg-red-700 transition">Delete</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="detailsModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-sm shadow-2xl">
                <h2 class="text-lg font-bold mb-4 text-gray-800"><i class="fas fa-id-card text-blue-600 mr-2"></i>Update Details</h2>
                <form id="detailsForm" class="space-y-3" data-fk>
                    <input type="text" id="detailsName" data-fl="Display name" required maxlength="60" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <input type="text" id="detailsUser" data-fl="Username" required minlength="3" maxlength="30" autocapitalize="none" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <input type="email" id="detailsEmail" data-fl="Email address (optional)" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <input type="text" id="detailsContact" data-fl="Contact number (optional)" inputmode="tel" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <div class="flex justify-end gap-2 mt-5">
                        <button type="button" data-fk-skip onclick="window.closeProfileModals()" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition">Cancel</button>
                        <button type="submit" id="detailsBtn" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold shadow hover:bg-blue-700 transition">Save Details</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="avatarModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-sm shadow-2xl flex flex-col items-center">
                <h2 class="text-lg font-bold mb-4 text-gray-800 w-full text-left"><i class="fas fa-camera text-blue-600 mr-2"></i>Profile Picture</h2>
                <form id="avatarForm" class="space-y-4 w-full flex flex-col items-center">
                    <div class="relative w-24 h-24 sm:w-32 sm:h-32 rounded-full border-4 border-gray-100 shadow-md bg-gray-50 overflow-hidden flex items-center justify-center">
                        <img id="modalAvatarPreview" src="" class="w-full h-full object-cover">
                    </div>
                    <div class="w-full">
                        <label class="block text-center cursor-pointer bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2 px-4 rounded-lg text-xs transition">
                            <i class="fas fa-image mr-1"></i> Choose Photo
                            <input type="file" id="modalAvatarInput" accept="image/*" class="hidden">
                        </label>
                    </div>
                    <div class="w-full pt-2">
                        <label class="block text-[10px] font-bold text-gray-600 uppercase mb-1">Confirm Password to Update</label>
                        <input type="password" id="avatarPass" required class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    </div>
                    <div class="flex justify-end w-full gap-2 mt-2">
                        <button type="button" data-fk-skip onclick="window.closeProfileModals()" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition">Cancel</button>
                        <button type="submit" id="avatarBtn" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold shadow hover:bg-blue-700 transition">Update Picture</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="passwordModal" class="fixed inset-0 bg-gray-900 bg-opacity-60 hidden z-[300] items-center justify-center p-4">
            <div class="bg-white rounded-xl p-5 sm:p-6 w-full max-w-sm shadow-2xl">
                <h2 class="text-lg font-bold mb-4 text-gray-800"><i class="fas fa-key text-blue-600 mr-2"></i>Change Password</h2>
                <form id="passwordForm" class="space-y-3" data-fk>
                    <input type="password" id="passCurrent" data-fl="Current password" required autocomplete="current-password" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <input type="password" id="passNew" data-fl="New password" required minlength="6" autocomplete="new-password" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <input type="password" id="passConfirm" data-fl="Confirm new password" required data-match="#passNew" autocomplete="new-password" class="w-full border p-2 rounded-lg outline-none text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500">
                    <div class="flex justify-end gap-2 mt-5">
                        <button type="button" data-fk-skip onclick="window.closeProfileModals()" class="px-4 py-2 text-sm text-gray-500 font-bold hover:text-gray-700 transition">Cancel</button>
                        <button type="submit" id="passwordBtn" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold shadow hover:bg-blue-700 transition">Change Password</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="importDbModal" class="fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[300] hidden justify-center items-center p-4">
            <div class="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
                <div class="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                    <h3 class="font-bold text-gray-800"><i class="fas fa-database text-blue-600 mr-2"></i>Import Databases</h3>
                    <button onclick="window.closeProfileModals()" class="text-gray-400 hover:text-gray-600"><i class="fas fa-times"></i></button>
                </div>
                <div class="p-4 overflow-y-auto">
                    <form id="addImportDbForm" class="flex flex-col gap-3 mb-6">
                        <div>
                            <label class="text-xs font-bold text-gray-500 mb-1 block">Project Name <span class="font-normal text-gray-400">(optional)</span></label>
                            <input type="text" id="importDbName" class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-500" placeholder="Leave empty for ordinary income and expenses">
                        </div>
                        <div>
                            <label class="text-xs font-bold text-gray-500 mb-1 block">API URL</label>
                            <input type="url" id="importDbUrl" required class="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-500" placeholder="https://api.example.com/data">
                        </div>
                        <div class="rounded-lg border border-gray-100 bg-gray-50 p-2.5 space-y-2">
                            <p class="text-[11px] font-bold text-gray-500">Defaults for fields the other database does not send</p>
                            <div class="grid grid-cols-2 gap-2">
                                <input type="text" id="importDbMain" maxlength="80" aria-label="Default main group" placeholder="Main group (default)" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                                <input type="text" id="importDbSub" maxlength="80" aria-label="Default sub-group" placeholder="Sub-group (default)" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                            </div>
                            <div class="grid grid-cols-2 gap-2">
                                <select id="importDbReg" aria-label="Default regularity" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white"><option value="">Regularity: none</option><option>Fixed</option><option>Regular</option><option>Occasional</option><option>One-time</option></select>
                                <select id="importDbNec" aria-label="Default need or want" class="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white"><option value="">Need/Want: none</option><option>Need</option><option>Want</option><option>Savings</option></select>
                            </div>
                            <label class="flex items-center gap-2 text-xs font-semibold text-gray-600"><input type="checkbox" id="importDbExcl" class="w-4 h-4"> Don't count in net balance</label>
                        </div>
                        <button type="submit" id="addImportDbBtn" class="bg-blue-600 text-white font-bold py-2 rounded-lg text-sm hover:bg-blue-700 transition shadow">Import Database</button>
                    </form>
                    <button type="button" id="copyDbPromptBtn" onclick="window.copyDbConnectPrompt(this)" class="w-full -mt-3 mb-5 flex items-center justify-center gap-2 border border-dashed border-blue-300 text-blue-700 bg-blue-50/60 hover:bg-blue-50 font-bold py-2 rounded-lg text-xs transition">
                        <i class="fas fa-wand-magic-sparkles"></i><span>Copy AI prompt to connect my database</span>
                    </button>

                    
                    <h4 class="text-xs font-bold text-gray-500 mb-2 uppercase tracking-wide">Saved Databases</h4>
                    <div id="importedDbList" class="flex flex-col gap-2">
                        </div>
                </div>
            </div>
        </div>
    `;

    mainView.innerHTML = `
    <section id="accountMenu" class="app-view hidden w-full max-w-md mx-auto px-1 pt-2 pb-6" aria-label="Profile">
        <div class="flex items-center gap-3 pb-3 border-b border-slate-200">
            <div class="relative shrink-0">
                <button type="button" id="profAvatarView" class="block rounded-full" aria-label="View profile picture"><img id="menuAvatar" src="" class="w-16 h-16 rounded-full ring-2 ring-white shadow object-cover bg-slate-100"></button>
                <button type="button" id="profAvatarBtn" style="width:22px;height:22px" class="tap-s absolute -bottom-0.5 -right-0.5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow ring-2 ring-white" aria-label="Change profile picture"><i class="fas fa-camera text-[9px]"></i></button>
            </div>
            <div class="min-w-0 flex-1">
                <h2 id="menuName" class="text-lg font-bold text-slate-900 truncate"></h2>
                <p id="menuUsername" class="text-sm text-slate-500 font-medium truncate"></p>
            </div>
        </div>

        <div class="grid grid-cols-3 text-center py-3 border-b border-slate-200">
            <div><p id="menuStatTx" class="font-bold text-slate-800">-</p><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Transactions</p></div>
            <div class="border-x border-slate-200"><p id="menuStatProj" class="font-bold text-slate-800">-</p><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Projects</p></div>
            <div><p id="menuStatDb" class="font-bold text-slate-800">-</p><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Databases</p></div>
        </div>

        <details id="profAccountCard" class="prof-card border-b border-slate-200">
        <summary class="cursor-pointer select-none list-none px-1 py-3.5 flex items-center justify-between font-bold text-slate-800"><span class="flex items-center gap-3"><i class="fas fa-user w-5 text-center text-slate-400"></i>My account</span><i class="fas fa-chevron-down text-xs text-slate-400 prof-chev transition-transform"></i></summary>
        <form id="profileInlineForm" class="px-1 pb-4" autocomplete="off" data-fk>
            <div class="flex items-center justify-between mb-3">
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400">Details</h3>
                <div class="flex items-center gap-2">
                    <button type="button" id="profileCancelBtn" data-fk-skip class="hidden px-3 py-1.5 text-sm font-bold text-slate-500 hover:text-slate-700">Cancel</button>
                    <button type="submit" id="profileSaveBtn" class="hidden px-4 py-1.5 rounded-full bg-blue-600 text-white text-sm font-bold shadow-sm"><i class="fas fa-check mr-1"></i>Save</button>
                    <button type="button" id="profileEditBtn" class="px-4 py-1.5 rounded-full border border-blue-200 bg-white text-blue-700 text-sm font-bold flex items-center gap-1.5"><i class="fas fa-pen text-xs"></i>Edit</button>
                </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
                <div class="col-span-2"><input data-fl="Display name" id="profName" required disabled class="prof-field"></div>
                <div class="col-span-2 sm:col-span-1"><input data-fl="Username" id="profUser" required disabled class="prof-field"></div>
                <div class="col-span-2 sm:col-span-1"><input data-fl="Contact number" id="profContact" inputmode="tel" disabled class="prof-field"></div>
                <div class="col-span-2"><input data-fl="Email" id="profEmail" type="email" disabled class="prof-field"></div>
            </div>
            <input type="file" id="profAvatarInput" accept="image/*" class="hidden">
            <div id="profPassRow" class="hidden block mt-3"><input data-fl="Confirm password to save the new photo" id="profAvatarPass" type="password" autocomplete="current-password" class="prof-field" style="background:#fff;border-color:#93c5fd"></div>
        </form>
        </details>

        <details id="profSettingsCard" class="prof-card border-b border-slate-200">
        <summary class="cursor-pointer select-none list-none px-1 py-3.5 flex items-center justify-between font-bold text-slate-800"><span class="flex items-center gap-3"><i class="fas fa-gear w-5 text-center text-slate-400"></i>My settings</span><i class="fas fa-chevron-down text-xs text-slate-400 prof-chev transition-transform"></i></summary>
        <div class="px-1 pb-2">
        <div>
            <button type="button" onclick="window.openImportDbModal()" class="w-full py-3 border-t border-slate-100 font-semibold text-sm text-slate-700 flex items-center gap-3 text-left"><i class="fas fa-database w-5 text-center text-slate-400"></i> Import Databases</button>
            <button type="button" onclick="window.openChangePasswordModal()" class="w-full py-3 border-t border-slate-100 font-semibold text-sm text-slate-700 flex items-center gap-3 text-left"><i class="fas fa-lock w-5 text-center text-slate-400"></i> Change Password</button>
        </div>

        <div class="py-3 border-t border-slate-100" id="appLockRow">
            <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-slate-700 flex items-center gap-3"><i class="fas fa-lock w-5 text-center text-slate-400"></i> App lock</span>
                <span id="appLockState" class="text-xs font-bold text-slate-400">Off</span>
            </div>
            <p class="text-[11px] text-slate-400 mt-1 pl-8">Ask for a 4-digit PIN when the app opens. Kept on this device only.</p>
            <div class="pl-8 mt-2">
                <button type="button" id="appLockOn" class="tap-s w-full py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700">Set a PIN</button>
                <div id="appLockOpts" style="display:none">
                    <label class="flex items-center justify-between gap-2 text-xs text-slate-600">Lock after leaving the app for
                        <select id="appLockGrace" class="border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white"><option value="0">right away</option><option value="1">1 min</option><option value="5">5 min</option><option value="15">15 min</option></select></label>
                    <div class="grid grid-cols-2 gap-2 mt-2">
                        <button type="button" id="appLockChange" class="tap-s py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700">Change PIN</button>
                        <button type="button" id="appLockOff" class="tap-s py-2 rounded-lg border border-slate-200 text-xs font-bold text-red-600">Turn off</button>
                    </div>
                </div>
            </div>
        </div>

        <div class="py-3 border-t border-slate-100">
            <p class="text-sm font-semibold text-slate-700 flex items-center gap-3"><i class="fas fa-box-archive w-5 text-center text-slate-400"></i> Backup &amp; restore</p>
            <p class="text-[11px] text-slate-400 mt-1 pl-8">One file with your records, projects, teaching, lotto and loans. Split groups and your photo are not included.</p>
            <div class="grid grid-cols-2 gap-2 mt-2 pl-8">
                <button type="button" id="backupDownloadBtn" class="tap-s py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 disabled:opacity-50"><i class="fas fa-download mr-1"></i>Download</button>
                <button type="button" id="backupRestoreBtn" class="tap-s py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-700"><i class="fas fa-upload mr-1"></i>Restore</button>
            </div>
            <input type="file" id="backupFileInput" accept=".json,application/json" class="hidden">
        </div>

        <div class="py-3 border-t border-slate-100">
            <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-slate-700 flex items-center gap-3"><i class="fas fa-bell w-5 text-center text-slate-400"></i> Notifications</span>
                <button type="button" id="pushToggleBtn" role="switch" aria-label="Notifications" aria-pressed="false" class="tap-s relative shrink-0 rounded-full bg-gray-300 transition-colors" style="width:44px;height:24px"><span class="push-knob absolute rounded-full bg-white shadow transition-transform" style="top:2px;left:2px;width:20px;height:20px"></span></button>
            </div>
            <p id="pushHint" class="hidden text-[11px] text-red-500 mt-1 pl-8"></p>
        </div>
        </div>
        </details>

        <button type="button" data-logout class="mt-5 w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3.5 rounded-xl shadow-sm flex items-center justify-center gap-2"><i class="fas fa-power-off"></i> Log Out</button>
        <button type="button" id="appVersionBtn" class="mt-3 w-full text-center text-[11px] text-slate-400 py-1.5">Version <span id="appVersionText" class="font-semibold text-slate-500"></span></button>
    </section>
        <div id="welcomePanel" class="app-view hidden h-full flex-col items-center justify-center py-10 pb-28">
            <div class="w-full max-w-md mx-auto text-center">
                <img id="welcomeAvatar" src="" class="w-24 h-24 rounded-full mx-auto mb-4 shadow-lg object-cover ring-4 ring-white bg-white">
                <h2 class="text-2xl font-bold tracking-tight text-slate-800">Welcome back, <span id="welcomeName"></span>!</h2>
                <p class="text-sm text-slate-500 mt-1">What would you like to do today?</p>
                <div class="grid grid-cols-2 gap-3 mt-8 text-left">
                    <a href="#/records" class="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md p-4 transition hover:-translate-y-0.5">
                        <span class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3"><i class="fas fa-table-list"></i></span>
                        <p class="font-semibold text-slate-800 text-sm">Records</p>
                        <p class="text-xs text-slate-400 mt-0.5">View and manage hours</p>
                    </a>
                    <a href="#/finance" class="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md p-4 transition hover:-translate-y-0.5">
                        <span class="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3"><i class="fas fa-chart-line"></i></span>
                        <p class="font-semibold text-slate-800 text-sm">Finance</p>
                        <p class="text-xs text-slate-400 mt-0.5">Income, expenses, projects</p>
                    </a>
                    <a href="#/log" class="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md p-4 transition hover:-translate-y-0.5">
                        <span class="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-3"><i class="fas fa-pen-to-square"></i></span>
                        <p class="font-semibold text-slate-800 text-sm">Log Hours</p>
                        <p class="text-xs text-slate-400 mt-0.5">Batch session generator</p>
                    </a>
                    <a href="#/resources" class="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md p-4 transition hover:-translate-y-0.5">
                        <span class="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center mb-3"><i class="fas fa-folder-open"></i></span>
                        <p class="font-semibold text-slate-800 text-sm">Resources</p>
                        <p class="text-xs text-slate-400 mt-0.5">Links and documents</p>
                    </a>
                </div>
            </div>
        </div>

        <div id="logPanel" class="app-view hidden max-w-xl mx-auto pb-28">
            <div class="mb-4 px-1">
                <h2 class="text-xl sm:text-2xl font-bold text-slate-800"><i class="fas fa-calendar-plus text-blue-600 mr-2"></i>Teaching load</h2>
                <p class="text-xs text-slate-500 mt-1">Add each subject once. We create a session for every week from the first to the last class.</p>
            </div>

            <form id="logForm" class="space-y-3">
                <div class="rounded-2xl bg-white border border-slate-100 shadow-sm p-3.5">
                    <h3 class="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">School</h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input type="text" id="commonUniversity" list="uniList" required autocomplete="off" aria-label="University" placeholder="University" class="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[15px] bg-white outline-none focus:ring-2 focus:ring-blue-500">
                        <input type="text" id="commonCollege" list="colList" required autocomplete="off" aria-label="Department or college" placeholder="Department / College" class="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[15px] bg-white outline-none focus:ring-2 focus:ring-blue-500">
                    </div>
                    <p class="text-[10px] text-slate-400 mt-1.5">Remembered for next time.</p>
                </div>

                <div id="schedule-container" class="space-y-3"></div>

                <button type="button" id="addScheduleBtn" class="w-full py-3 rounded-2xl border-2 border-dashed border-slate-200 text-slate-500 font-bold text-sm hover:border-blue-300 hover:text-blue-600 transition"><i class="fas fa-plus mr-2"></i>Add another subject</button>

                <div class="rounded-2xl bg-white border border-slate-100 shadow-sm p-3.5">
                    <p id="logTotals" class="text-[13px] text-slate-500 text-center" aria-live="polite"></p>
                    <button type="submit" id="logSubmitBtn" class="mt-3 w-full bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-blue-700 transition shadow disabled:opacity-50 disabled:cursor-not-allowed"><i class="fas fa-save mr-2"></i>Save</button>
                    <p id="logStatusMsg" class="hidden" role="status"></p>
                </div>
            </form>
        </div>

        <div id="viewPanel" class="app-view hidden max-w-3xl mx-auto flex-col space-y-2 pb-28">
            <div class="shrink-0 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-blue-900 text-white px-4 py-3 shadow-md relative overflow-hidden flex items-center justify-between gap-3">
                <div class="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-blue-500/20 blur-2xl pointer-events-none"></div>
                <div class="relative grid grid-cols-2 gap-3 flex-1 min-w-0">
                    <div id="cardPaid" role="button" tabindex="0" aria-label="Paid summary" class="min-w-0 cursor-pointer active:scale-[.98] transition">
                        <p class="text-xs font-medium text-emerald-300 uppercase tracking-wider"><i class="fas fa-circle-check mr-1 text-[10px]"></i>Paid</p>
                        <p class="text-xl sm:text-2xl font-extrabold mt-0.5 tracking-tight truncate" id="summaryPaid">₱0.00</p>
                        <p class="mt-0.5 text-[11px] text-slate-300 truncate" id="summaryPaidSub">&nbsp;</p>
                    </div>
                    <div id="cardUnpaid" role="button" tabindex="0" aria-label="Unpaid summary" class="min-w-0 cursor-pointer active:scale-[.98] transition">
                        <p class="text-xs font-medium text-amber-300 uppercase tracking-wider"><i class="fas fa-hourglass-half mr-1 text-[10px]"></i>Unpaid</p>
                        <p class="text-xl sm:text-2xl font-extrabold mt-0.5 tracking-tight truncate" id="summaryUnpaid">₱0.00</p>
                        <p class="mt-0.5 text-[11px] truncate text-slate-400" id="summaryUnpaidSub">&nbsp;</p>
                    </div>
                </div>
                <div id="cardRendered" role="button" tabindex="0" aria-label="Rendered hours summary" class="relative shrink-0 text-right cursor-pointer active:scale-[.98] transition">
                    <p class="text-[10px] font-semibold text-sky-300 uppercase tracking-wider leading-none"><i class="fas fa-clock mr-1"></i>Rendered</p>
                    <p class="text-xs font-bold leading-none mt-1"><span id="summaryHours">0</span> hrs</p>
                    <p class="text-[10px] text-slate-400 leading-none mt-1" id="summarySessions">0 sessions</p>
                </div>
            </div>

            <div class="shrink-0 bg-white rounded-2xl shadow-sm border border-gray-100 p-2">
                <div class="flex items-center gap-1.5">
                    <button id="prevMonthBtn" type="button" class="w-8 h-8 text-gray-500 hover:text-blue-600 transition outline-none bg-gray-100 hover:bg-blue-50 rounded-xl border border-gray-200 shrink-0" title="Previous month" aria-label="Previous month"><i class="fas fa-chevron-left"></i></button>
                    <button id="recMonthChip" type="button" aria-expanded="false" class="flex-1 min-w-0 h-8 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-bold text-slate-700 flex items-center justify-center gap-2"><i class="fas fa-calendar-days text-blue-500 text-xs"></i><span id="recMonthText" class="truncate">This month</span><i class="fas fa-chevron-down text-[10px] text-slate-400"></i></button>
                    <button id="nextMonthBtn" type="button" class="w-8 h-8 text-gray-500 hover:text-blue-600 transition outline-none bg-gray-100 hover:bg-blue-50 rounded-xl border border-gray-200 shrink-0" title="Next month" aria-label="Next month"><i class="fas fa-chevron-right"></i></button>
                </div>
                <div id="recRangeBox" style="display:none" class="pt-2">
                    <div class="flex items-center gap-1 sm:gap-2 w-full">
                        <input type="date" id="filterStart" aria-label="From" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0">
                        <span class="text-[10px] sm:text-xs font-bold text-gray-400 text-center">to</span>
                        <input type="date" id="filterEnd" aria-label="To" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0">
                        <button id="clearDatesBtn" type="button" class="text-gray-400 hover:text-red-500 px-2 py-1.5 transition outline-none" title="Show all time" aria-label="Show all time"><i class="fas fa-times"></i></button>
                    </div>
                </div>
            </div>

            <div class="flex items-center gap-2">
                <div class="grid grid-cols-3 gap-0.5 p-0.5 bg-slate-200/70 rounded-xl flex-1" role="tablist" aria-label="Status">
                    <button class="record-tab py-2 rounded-[10px] text-xs font-bold bg-white text-slate-800 shadow-sm" data-type="Rendered" role="tab">All</button>
                    <button class="record-tab py-2 rounded-[10px] text-xs font-bold text-slate-500" data-type="Unpaid" role="tab">Unpaid</button>
                    <button class="record-tab py-2 rounded-[10px] text-xs font-bold text-slate-500" data-type="Paid" role="tab">Paid</button>
                </div>
                <input type="hidden" id="filterType" value="Rendered">
                <button id="recViewToggle" type="button" class="h-9 px-3 shrink-0 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 shadow-sm flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition" title="Switch between week and subject"><i class="fas fa-layer-group text-blue-500"></i><span id="recViewText">By week</span><i class="fas fa-right-left text-[9px] text-slate-300"></i></button>
            </div>

            <div class="relative">
                <i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs pointer-events-none"></i>
                <input id="recSearch" type="search" autocomplete="off" aria-label="Search sessions" placeholder="Search subject or school" class="w-full h-9 pl-8 pr-3 rounded-xl bg-white border border-slate-200 text-sm outline-none focus:border-blue-400">
            </div>

            <div id="recSelBar" style="display:none" class="sticky top-2 z-20 rounded-2xl bg-slate-800 text-white shadow-lg px-3 py-2 flex items-center gap-2">
                <p class="flex-1 min-w-0 leading-tight"><span class="block text-xs font-bold"><span id="recSelCount">0</span> selected</span><span id="recSelAmt" class="block text-[11px] font-semibold text-emerald-300 truncate">₱0</span></p>
                <button id="markPaidBtn" type="button" class="px-3 h-9 rounded-xl bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"><i class="fas fa-check-circle"></i>Mark paid</button>
                <button id="editRecordsBtn" type="button" class="w-9 h-9 rounded-xl text-amber-300 hover:bg-white/10" title="Edit selected" aria-label="Edit selected"><i class="fas fa-edit"></i></button>
                <button id="duplicateRecordsBtn" type="button" class="w-9 h-9 rounded-xl text-sky-300 hover:bg-white/10" title="Duplicate selected" aria-label="Duplicate selected"><i class="fas fa-copy"></i></button>
                <button id="deleteRecordsBtn" type="button" class="w-9 h-9 rounded-xl text-red-300 hover:bg-white/10" title="Delete selected" aria-label="Delete selected"><i class="fas fa-trash"></i></button>
            </div>

            <label id="recSelectRow" style="display:none" class="flex items-center gap-2 px-1 text-xs font-semibold text-slate-500 select-none"><input type="checkbox" id="selectAllRecords" class="w-4 h-4 rounded text-blue-600"> Select all unpaid</label>

            <div id="dataTableBody" class="space-y-3"><p class="py-10 text-center text-sm text-slate-400">Loading…</p></div>

            <div class="flex justify-center pt-1 pb-2" data-log-actions>
                <a href="#/log" class="px-4 py-2 rounded-full text-sm font-bold bg-blue-600 text-white shadow-sm active:scale-95 transition"><i class="fas fa-plus mr-1.5"></i>Teaching load</a>
            </div>
        </div>

        <div id="splitPanel" class="app-view hidden max-w-xl mx-auto pb-24">
            <div id="splitTabs" role="tablist" class="flex bg-slate-100 rounded-xl p-1 text-sm font-bold">
                <button type="button" role="tab" data-stab-btn="groups" class="flex-1 py-2 rounded-lg">Groups</button>
                <button type="button" role="tab" data-stab-btn="friends" class="flex-1 py-2 rounded-lg">Friends<span id="profCircleBadge" class="hidden ml-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] leading-[18px] font-bold align-middle"></span></button>
            </div>
            <div id="splitGroupsHost" data-stab="groups" class="mt-3"></div>
            <div id="splitFriendsHost" data-stab="friends" class="hidden"></div>
        </div>

        <div id="morePanel" class="app-view hidden max-w-xl mx-auto pb-24">
            <div class="space-y-2.5">
                <a href="#/resources" class="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3"><span class="w-10 h-10 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center shrink-0"><i class="fas fa-folder-open"></i></span><span class="flex-1"><span class="block text-sm font-bold text-slate-800">Resources</span><span class="block text-xs text-slate-500">Saved links by category</span></span><i class="fas fa-chevron-right text-slate-300"></i></a>
                <a href="#/lotto" class="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3"><span class="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><i class="fas fa-ticket"></i></span><span class="flex-1"><span class="block text-sm font-bold text-slate-800">Lotto</span><span class="block text-xs text-slate-500">Your bets and draw results</span></span><i class="fas fa-chevron-right text-slate-300"></i></a>
            </div>
        </div>

        <div id="resourcePanel" class="app-view hidden max-w-3xl mx-auto pb-24">
            <div class="sticky top-0 z-10 -mx-1 px-1 pt-1 pb-2 bg-[#f2f4f8]/95 backdrop-blur">
                <div class="relative">
                    <i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
                    <input id="resSearch" type="search" inputmode="search" autocomplete="off" placeholder="Search links, categories or sites" aria-label="Search links" class="w-full h-11 pl-10 pr-10 rounded-2xl bg-white border border-slate-200 text-sm text-slate-800 placeholder-slate-400 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 shadow-sm">
                    <button type="button" id="resSearchClear" class="hidden absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 text-slate-400 hover:text-slate-700" aria-label="Clear search"><i class="fas fa-times-circle"></i></button>
                </div>
                <div class="flex items-center justify-between mt-2 px-1">
                    <p id="resSummary" class="text-xs font-medium text-slate-500" aria-live="polite"></p>
                    <div class="flex items-center gap-3">
                        <button type="button" id="resArchiveBtn" style="display:none" class="text-xs font-bold text-slate-500 flex items-center gap-1.5 py-1" title="Archived links"><i class="fas fa-box-archive text-[10px]"></i><span>Archive</span><span id="resArchiveCount" class="bg-slate-200 text-slate-600 rounded-full px-1.5 text-[10px] leading-4"></span></button>
                        <button type="button" id="resToggleAll" class="text-xs font-bold text-blue-600 flex items-center gap-1.5 py-1"><i class="fas fa-expand text-[10px]"></i><span>Expand all</span></button>
                    </div>
                </div>
            </div>
            <div id="resourceGrid" class="flex flex-col gap-2.5"></div>
            <div id="resMenu" role="menu" class="hidden fixed z-[60] w-44 bg-white rounded-xl shadow-xl border border-slate-100 py-1">
                <button type="button" data-act="edit" role="menuitem" class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><i class="fas fa-pen w-4 text-center text-slate-400"></i>Edit</button>
                <button type="button" data-act="copy" role="menuitem" class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><i class="fas fa-link w-4 text-center text-slate-400"></i>Copy link</button>
                <button type="button" data-act="dup" role="menuitem" class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><i class="fas fa-copy w-4 text-center text-slate-400"></i>Duplicate</button>
                <button type="button" data-act="arc" role="menuitem" class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><i class="fas fa-box-archive w-4 text-center text-slate-400"></i>Archive</button>
                <button type="button" data-act="del" role="menuitem" class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 border-t border-slate-100"><i class="fas fa-trash w-4 text-center text-red-400"></i>Delete</button>
            </div>
        </div>
    `;
}
