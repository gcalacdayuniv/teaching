const squash = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');

export const FinanceUtils = {
    // Tag readers shared by file import, connected databases and the form. Blank or unknown -> ''.
    normRegularity(v) {
        const k = squash(v);
        return { fixed: 'Fixed', regular: 'Regular', occasional: 'Occasional', onetime: 'One-time', once: 'One-time' }[k] || '';
    },
    normNecessity(v) {
        const k = squash(v);
        return { need: 'Need', needs: 'Need', want: 'Want', wants: 'Want', savings: 'Savings', saving: 'Savings' }[k] || '';
    },
    // yes / true / 1 / "not counted" -> true, no / false / 0 -> false, anything else -> null (use the default)
    parseFlag(v) {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : null;
        const k = squash(v) || String(v ?? '').trim();
        if (['yes', 'y', 'true', 'excluded', 'exclude', 'notcounted', 'dontcount', '1'].includes(k)) return true;
        if (['no', 'n', 'false', 'counted', 'include', '0'].includes(k)) return false;
        return null;
    },

    formatMoney(amount) {
        return parseFloat(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    // Flattens ledger transactions plus paid teaching earnings into one uniform list of rows.
    // Mirrors how renderCards() totals things, so charts, budgets and exports always agree
    // with the numbers shown on the Finance screen.
    // A record is "not counted" when it is flagged itself or belongs to a project flagged as excluded.
    isExcludedTx(t, projects) {
        if (Number(t.Exclude_From_Total) === 1) return true;
        if (!t.Project_ID) return false;
        const p = (projects || []).find(x => x.Project_ID === t.Project_ID);
        return !!p && Number(p.Exclude_From_Total) === 1;
    },

    // Rows that are not counted are dropped unless includeExcluded is true (export keeps everything).
    normalizeLedger(transactions, teachingHours, projects, includeExcluded = false) {
        const projName = new Map((projects || []).map(p => [p.Project_ID, p.Name]));
        const rows = [];

        const earnings = {};
        (teachingHours || []).forEach(th => {
            const date = this.getGMT8Date(th.Date_Paid || th.Date);
            const uni = th.University || 'Unknown';
            const col = th.College || th.Department || 'Unknown';
            const subj = th.Subject_Code || th.Subject || 'Unknown';
            const key = `${date}_${uni}_${col}_${subj}`;
            if (!earnings[key]) earnings[key] = { date, uni, col, subj, amount: 0 };
            earnings[key].amount += parseFloat(th.Total_Earnings || 0);
        });

        Object.values(earnings).forEach(a => {
            rows.push({
                date: a.date, type: 'Income', group: 'Teaching', regularity: 'Regular',
                sub: [a.uni, a.col, a.subj, '', ''],
                description: `${a.uni} - ${a.subj}`, amount: a.amount, project: ''
            });
        });

        (transactions || []).forEach(t => {
            const excluded = this.isExcludedTx(t, projects);
            if (excluded && !includeExcluded) return;
            rows.push({
                excluded, regularity: t.Regularity || '', necessity: t.Necessity || '',
                rawId: (!t.isExternal && (t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id)) || null,
                date: this.getGMT8Date(t.Date),
                type: t.Type === 'Income' ? 'Income' : 'Expense',
                group: t.Main_Group || projName.get(t.Project_ID) || 'Uncategorized',
                sub: [t.Sub_Group_1 || '', t.Sub_Group_2 || '', t.Sub_Group_3 || '', t.Sub_Group_4 || '', t.Sub_Group_5 || ''],
                description: t.Description || '',
                amount: parseFloat(t.Amount) || 0,
                project: projName.get(t.Project_ID) || ''
            });
        });

        rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        return rows;
    },

    // Compact money for chart axes: 1,200 -> 1.2k, 3,400,000 -> 3.4M
    compactMoney(n) {
        const v = Math.abs(n);
        if (v >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
        return `${Math.round(n)}`;
    },

    manilaToday() {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    },

    compressImage(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = (event) => {
                const img = new Image();
                img.src = event.target.result;
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const MAX_WIDTH = 800;
                    const MAX_HEIGHT = 800;
                    let width = img.width;
                    let height = img.height;

                    if (width > height) {
                        if (width > MAX_WIDTH) {
                            height *= MAX_WIDTH / width;
                            width = MAX_WIDTH;
                        }
                    } else {
                        if (height > MAX_HEIGHT) {
                            width *= MAX_HEIGHT / height;
                            height = MAX_HEIGHT;
                        }
                    }
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    resolve(canvas.toDataURL('image/jpeg', 0.7)); 
                };
                img.onerror = (e) => reject(e);
            };
            reader.onerror = (e) => reject(e);
        });
    }
};
