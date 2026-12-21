export const CONFIG = {
    API_BASE: 'https://teachapi.plv.workers.dev',
    ENDPOINTS: {
        GET_DATA: '/api/data',
        POST_ACTION: '/api/action'
    }
};

export const State = {
    currentUser: null,
    teachingData: [],
    resourceData: []
};

export const Utils = {
    formatCurrency: (amount) => {
        return new Intl.NumberFormat('en-PH', { 
            style: 'currency', 
            currency: 'PHP' 
        }).format(parseFloat(amount) || 0);
    },
    
    parseCurrency: (amountStr) => {
        if (!amountStr) return 0;
        return parseFloat(String(amountStr).replace(/[^0-9.-]+/g, "")) || 0;
    },

    // First and last day of the month `offset` months away from a YYYY-MM-DD text (or from today), pure text maths so no time zone can shift it
    monthBounds: (ymd, offset = 0) => {
        let y, m;
        const t = /^(\d{4})-(\d{2})/.exec(String(ymd || ''));
        if (t) { y = Number(t[1]); m = Number(t[2]) - 1; } else { const n = new Date(); y = n.getFullYear(); m = n.getMonth(); }
        const a = new Date(Date.UTC(y, m + offset, 1)), z = new Date(Date.UTC(y, m + offset + 1, 0));
        const f = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
        return { from: f(a), to: f(z) };
    },

    formatDateYYYYMMDD: (dateStr) => {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr; 
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
};

export const API = {
    get: async (endpoint, params = {}) => {
        const url = new URL(`${CONFIG.API_BASE}${endpoint}`);
        
        // Auto-inject userId for scoped requests so worker.js doesn't throw a 401
        if (State.currentUser && State.currentUser.id) {
            params.userId = State.currentUser.id;
        }

        Object.keys(params).forEach(key => url.searchParams.append(key, params[key]));
        
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    },
    
    post: async (endpoint, body) => {
        // Auto-inject userId for scoped requests so worker.js doesn't throw a 401
        if (State.currentUser && State.currentUser.id) {
            body.userId = State.currentUser.id;
        }

        const response = await fetch(`${CONFIG.API_BASE}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return await response.json();
    }
};
