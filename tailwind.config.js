// Same theme as the tailwind.config block in index.html. Build: sh build-css.sh (README rule 12).
module.exports = Object.assign({ content: ['./index.html', './js/**/*.js'] }, {
    theme: {
        extend: {
            fontFamily: {
                sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif']
            },
            colors: {
                // Cooler, modern neutral scale (slate) replaces the default gray everywhere
                gray: {
                    50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8',
                    500: '#64748b', 600: '#475569', 700: '#334155', 800: '#1e293b', 900: '#0f172a'
                }
            },
            borderRadius: {
                xl: '0.875rem',
                '2xl': '1.25rem'
            },
            boxShadow: {
                sm: '0 1px 2px rgba(15,23,42,0.04), 0 2px 8px rgba(15,23,42,0.05)',
                md: '0 2px 4px rgba(15,23,42,0.04), 0 8px 24px rgba(15,23,42,0.08)',
                xl: '0 8px 16px rgba(15,23,42,0.06), 0 20px 40px rgba(15,23,42,0.10)',
                '2xl': '0 24px 60px rgba(15,23,42,0.22)'
            }
        }
    }
});
