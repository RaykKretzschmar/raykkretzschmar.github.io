#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CV_SRC_DIR="$ROOT_DIR/ressources/cv-src"

# Homebrew GLib/Pango/Cairo libraries for WeasyPrint on macOS
if [[ -d /opt/homebrew/lib ]]; then
    export DYLD_FALLBACK_LIBRARY_PATH="/opt/homebrew/lib${DYLD_FALLBACK_LIBRARY_PATH:+:$DYLD_FALLBACK_LIBRARY_PATH}"
fi

weasyprint "$CV_SRC_DIR/lebenslauf-de.html" "$ROOT_DIR/ressources/Lebenslauf_Rayk_Kretzschmar.pdf"
weasyprint "$CV_SRC_DIR/resume-en.html" "$ROOT_DIR/ressources/Resume_Rayk_Kretzschmar.pdf"

echo "Built:"
ls -lh "$ROOT_DIR/ressources/Lebenslauf_Rayk_Kretzschmar.pdf" "$ROOT_DIR/ressources/Resume_Rayk_Kretzschmar.pdf"
