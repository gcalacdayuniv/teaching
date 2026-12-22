// js/format.js - the small helpers every screen needs (one copy, instead of one per file)

// Makes text safe to place inside HTML
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ₱1,234.50 (always two decimals)
export const peso = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ₱1,234.5 (no padding zeros; a missing value shows as ₱0)
export const pesoShort = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 });
