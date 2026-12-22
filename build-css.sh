#!/bin/sh
# Rebuilds tw.css (the Tailwind classes the app uses) so the app styles even when the Tailwind CDN script is slow or blocked.
cd "$(dirname "$0")" && npx tailwindcss -c tailwind.config.js -i tw-in.css -o tw.css --minify
