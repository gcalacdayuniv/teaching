// js/records-edit.js - the actions on selected teaching records: mark paid, edit, duplicate, delete.
// Mixed into RecordsManager (js/records-viewer.js); both files reach each other only when a button is pressed.
import { CONFIG, Utils, API } from './globals.js';
import { RecordsManager } from './records-viewer.js';

export const RecordsEdit = {
    openPaymentModal: () => {
        const checkedBoxes = document.querySelectorAll('.record-checkbox:checked');
        if (checkedBoxes.length === 0) {
            return window.Toast.show("Select at least one record to mark as paid.");
        }
        if ([...checkedBoxes].some(b => b.dataset.paid)) return window.Toast.show("Some selected records are already paid.");
        document.getElementById('selectedPaymentDate').value = new Date().toISOString().split('T')[0];
        const modal = document.getElementById('paymentModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    },

    confirmMarkAsPaid: async () => {
        const checkedBoxes = document.querySelectorAll('.record-checkbox:checked');
        const datePaid = document.getElementById('selectedPaymentDate').value;
        
        if (!datePaid) {
            { window.FormKit.setError(document.getElementById('selectedPaymentDate'), 'Pick the date it was paid.'); return; }
        }

        const entryIds = Array.from(checkedBoxes).map(cb => cb.value);
        const btn = document.getElementById('confirmPaymentBtn');
        const originalBtnHTML = btn.innerHTML;

        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        btn.disabled = true;

        try {
            const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                action: 'update_payment',
                entryIds: entryIds,
                datePaid: datePaid
            });
            
            if (data.status === 'success') {
                RecordsManager.closeModal('paymentModal');
                RecordsManager.fetchData(); 
            } else {
                window.Toast.show("Failed to update records: " + (data.message || 'Unknown error'), { kind: 'error' });
            }
        } catch (error) {
            window.Toast.show("An error occurred while updating the records.", { kind: 'error' });
            console.error("Payment Update Error:", error);
        } finally {
            btn.innerHTML = originalBtnHTML; 
            btn.disabled = false;
        }
    },

    openEditModal: () => {
        const checkedBoxes = document.querySelectorAll('.record-checkbox:checked');
        if (checkedBoxes.length === 0) return window.Toast.show("Select at least one record to edit.");

        const container = document.getElementById('editRecordsContainer');
        container.innerHTML = '';

        Array.from(checkedBoxes).forEach(cb => {
            const record = RecordsManager.cachedData.find(r => r.Entry_ID === cb.value);
            if(!record) return;

            // Recalculate original rate automatically
            const rate = (parseFloat(record.Total_Hours) > 0) ? (Utils.parseCurrency(record.Total_Earnings) / parseFloat(record.Total_Hours)).toFixed(2) : 0;

            const block = document.createElement('div');
            block.className = 'bg-white border border-gray-200 rounded-lg p-3 sm:p-4 shadow-sm relative edit-record-block';
            block.innerHTML = `
                <input type="hidden" name="edit_Entry_ID" value="${record.Entry_ID}">
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Date</label><input type="date" name="edit_Date" value="${Utils.formatDateYYYYMMDD(record.Date)}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">University</label><input type="text" name="edit_University" value="${record.University || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">College</label><input type="text" name="edit_College" value="${record.College || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Subject</label><input type="text" name="edit_Subject_Code" value="${record.Subject_Code || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 bg-gray-50"></div>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Start Time</label><input type="time" name="edit_Start_Time" value="${record.Start_Time || ''}" class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 time-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Total Hours</label><input type="number" step="0.5" name="edit_Total_Hours" value="${record.Total_Hours || 0}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 hours-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Hourly Rate</label><input type="number" step="0.01" name="edit_Rate" value="${rate}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-blue-500 rate-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">End Time</label><input type="time" name="edit_End_Time" value="${record.End_Time || ''}" class="w-full border-none bg-gray-100 p-2 rounded text-xs outline-none font-bold text-gray-500 pointer-events-none end-time-input" readonly></div>
                </div>
            `;
            container.appendChild(block);

            // Automatically recalculate end-time dynamically inside the modal form based on the updated edits
            block.addEventListener('input', (e) => {
                if(e.target.classList.contains('time-input') || e.target.classList.contains('hours-input')) {
                    const startStr = block.querySelector('.time-input').value;
                    const hrs = parseFloat(block.querySelector('.hours-input').value) || 0;
                    if(startStr && hrs) {
                        const [h, m] = startStr.split(':').map(Number);
                        const totalM = (h * 60) + m + (hrs * 60);
                        const endH = Math.floor(totalM / 60) % 24;
                        const endM = Math.round(totalM % 60);
                        block.querySelector('.end-time-input').value = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
                    }
                }
            });
        });

        const modal = document.getElementById('editRecordsModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    },

    submitEdits: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('saveEditRecordsBtn');
        const origHTML = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Saving...';
        btn.disabled = true;

        const container = document.getElementById('editRecordsContainer');
        const blocks = container.querySelectorAll('.edit-record-block');
        const recordsToUpdate = [];

        blocks.forEach(block => {
            const hrs = parseFloat(block.querySelector('input[name="edit_Total_Hours"]').value) || 0;
            const rate = parseFloat(block.querySelector('input[name="edit_Rate"]').value) || 0;
            recordsToUpdate.push({
                Entry_ID: block.querySelector('input[name="edit_Entry_ID"]').value,
                Date: block.querySelector('input[name="edit_Date"]').value,
                University: block.querySelector('input[name="edit_University"]').value,
                College: block.querySelector('input[name="edit_College"]').value,
                Subject_Code: block.querySelector('input[name="edit_Subject_Code"]').value,
                Start_Time: block.querySelector('input[name="edit_Start_Time"]').value,
                End_Time: block.querySelector('input[name="edit_End_Time"]').value,
                Total_Hours: hrs,
                Total_Earnings: hrs * rate
            });
        });

        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                action: 'edit_hours_batch',
                records: recordsToUpdate
            });

            if(res.status === 'success') {
                RecordsManager.closeModal('editRecordsModal');
                RecordsManager.fetchData();
            } else {
                window.Toast.show("Error updating records: " + (res.message || 'Unknown error'), { kind: 'error' });
            }
        } catch(err) {
            window.Toast.show("Failed to save changes. Please check network connection.", { kind: 'error' });
        } finally {
            btn.innerHTML = origHTML;
            btn.disabled = false;
        }
    },

    openDuplicateModal: () => {
        const checkedBoxes = document.querySelectorAll('.record-checkbox:checked');
        if (checkedBoxes.length === 0) return window.Toast.show("Select at least one record to duplicate.");

        const container = document.getElementById('duplicateRecordsContainer');
        container.innerHTML = '';

        Array.from(checkedBoxes).forEach(cb => {
            const record = RecordsManager.cachedData.find(r => r.Entry_ID === cb.value);
            if(!record) return;

            const rate = (parseFloat(record.Total_Hours) > 0) ? (Utils.parseCurrency(record.Total_Earnings) / parseFloat(record.Total_Hours)).toFixed(2) : 0;

            const block = document.createElement('div');
            block.className = 'bg-white border border-gray-200 rounded-lg p-3 sm:p-4 shadow-sm relative duplicate-record-block';
            block.innerHTML = `
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Start Date</label><input type="date" name="dup_StartDate" value="${Utils.formatDateYYYYMMDD(new Date())}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">End Date</label><input type="date" name="dup_EndDate" value="${Utils.formatDateYYYYMMDD(new Date())}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">University</label><input type="text" name="dup_University" value="${record.University || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">College</label><input type="text" name="dup_College" value="${record.College || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 bg-gray-50"></div>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Subject</label><input type="text" name="dup_Subject_Code" value="${record.Subject_Code || ''}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Start Time</label><input type="time" name="dup_Start_Time" value="${record.Start_Time || ''}" class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 time-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Total Hours</label><input type="number" step="0.5" name="dup_Total_Hours" value="${record.Total_Hours || 0}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 hours-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">Hourly Rate</label><input type="number" step="0.01" name="dup_Rate" value="${rate}" required class="w-full border p-2 rounded text-xs outline-none focus:ring-1 focus:ring-green-500 rate-input bg-gray-50"></div>
                    <div><label class="block text-[10px] font-bold text-gray-500 uppercase mb-1">End Time</label><input type="time" name="dup_End_Time" value="${record.End_Time || ''}" class="w-full border-none bg-gray-100 p-2 rounded text-xs outline-none font-bold text-gray-500 pointer-events-none end-time-input" readonly></div>
                </div>
            `;
            container.appendChild(block);

            block.addEventListener('input', (e) => {
                if(e.target.classList.contains('time-input') || e.target.classList.contains('hours-input')) {
                    const startStr = block.querySelector('.time-input').value;
                    const hrs = parseFloat(block.querySelector('.hours-input').value) || 0;
                    if(startStr && hrs) {
                        const [h, m] = startStr.split(':').map(Number);
                        const totalM = (h * 60) + m + (hrs * 60);
                        const endH = Math.floor(totalM / 60) % 24;
                        const endM = Math.round(totalM % 60);
                        block.querySelector('.end-time-input').value = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
                    }
                }
            });
        });

        const modal = document.getElementById('duplicateRecordsModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    },

    submitDuplicates: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('saveDuplicateRecordsBtn');
        const origHTML = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Saving...';
        btn.disabled = true;

        const container = document.getElementById('duplicateRecordsContainer');
        const blocks = container.querySelectorAll('.duplicate-record-block');
        const newRecords = [];
        let hasError = false;

        blocks.forEach(block => {
            if (hasError) return;

            const startDateStr = block.querySelector('input[name="dup_StartDate"]').value;
            const endDateStr = block.querySelector('input[name="dup_EndDate"]').value;
            const university = block.querySelector('input[name="dup_University"]').value;
            const college = block.querySelector('input[name="dup_College"]').value;
            const subjectCode = block.querySelector('input[name="dup_Subject_Code"]').value;
            const startTime = block.querySelector('input[name="dup_Start_Time"]').value;
            const endTime = block.querySelector('input[name="dup_End_Time"]').value;
            const totalHours = parseFloat(block.querySelector('input[name="dup_Total_Hours"]').value) || 0;
            const rate = parseFloat(block.querySelector('input[name="dup_Rate"]').value) || 0;

            let currentDate = new Date(startDateStr);
            const limitDate = new Date(endDateStr);

            if (currentDate > limitDate) {
                window.FormKit.setError(block.querySelector('input[name="dup_EndDate"]'), `End date must be on or after the start date (${subjectCode}).`);
                hasError = true;
                return;
            }

            while (currentDate <= limitDate) {
                const yyyy = currentDate.getFullYear();
                const mm = String(currentDate.getMonth() + 1).padStart(2, '0');
                const dd = String(currentDate.getDate()).padStart(2, '0');
                
                newRecords.push({
                    Date: `${yyyy}-${mm}-${dd}`,
                    University: university,
                    College: college,
                    Subject_Code: subjectCode,
                    Start_Time: startTime,
                    End_Time: endTime,
                    Total_Hours: totalHours,
                    Rate: rate
                });

                currentDate.setDate(currentDate.getDate() + 7);
            }
        });

        if (hasError) {
            btn.innerHTML = origHTML;
            btn.disabled = false;
            return;
        }

        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                action: 'add_hours_batch',
                records: newRecords
            });

            if(res.status === 'success') {
                RecordsManager.closeModal('duplicateRecordsModal');
                RecordsManager.fetchData();
            } else {
                window.Toast.show("Error duplicating records: " + (res.message || 'Unknown error'), { kind: 'error' });
            }
        } catch(err) {
            window.Toast.show("Failed to duplicate records. Please check network connection.", { kind: 'error' });
        } finally {
            btn.innerHTML = origHTML;
            btn.disabled = false;
        }
    },

    deleteSelectedRecords: async () => {
        const checkedBoxes = document.querySelectorAll('.record-checkbox:checked');
        if (checkedBoxes.length === 0) return window.Toast.show("Select at least one record to delete.");

        if (!confirm(`Are you sure you want to delete ${checkedBoxes.length} record(s)? This action cannot be undone.`)) return;

        const entryIds = Array.from(checkedBoxes).map(cb => cb.value);
        const btn = document.getElementById('deleteRecordsBtn');
        const origHTML = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        btn.disabled = true;

        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                action: 'delete_hours_batch',
                entryIds: entryIds
            });

            if(res.status === 'success') {
                RecordsManager.fetchData();
            } else {
                window.Toast.show("Error deleting records: " + (res.message || 'Unknown error'), { kind: 'error' });
            }
        } catch(err) {
            window.Toast.show("Failed to delete records. Please check network connection.", { kind: 'error' });
        } finally {
            btn.innerHTML = origHTML;
            btn.disabled = false;
        }
    }
};
