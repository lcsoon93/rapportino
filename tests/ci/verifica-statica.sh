#!/bin/bash
# Controlli P0 senza rete: niente pagine legacy pubblicate, niente librerie JS da CDN,
# copie vendor pinnate e verificate con SHA-256.
set -euo pipefail
cd "$(dirname "$0")/../.."

for f in backup.html rapporto.html rubrica.html copertina.html js/vendor/591.supabase.js; do
  if [ -e "$f" ]; then echo "ERRORE: file legacy ancora presente: $f" >&2; exit 1; fi
done

if grep -RInE 'cdnjs\.cloudflare\.com|jspdf/2\.5\.1|supabase-js 2\.45\.4' index.html search.html sw.js js/vendor/LEGGIMI.txt; then
  echo "ERRORE: riferimento a libreria vecchia o CDN" >&2; exit 1
fi

# jsPDF e' caricato solo alla generazione del PDF, mai all'avvio
if grep -q 'jspdf.umd.min.js' index.html search.html; then
  echo "ERRORE: jsPDF caricato all'avvio invece che alla generazione" >&2; exit 1
fi
grep -q 'js/vendor/jspdf.umd.min.js' js/services/pdf/carica.js
grep -q 'Content-Security-Policy' index.html
grep -q 'Content-Security-Policy' search.html
if grep -q '"orientation"' manifest.webmanifest; then
  echo "ERRORE: manifest con orientamento bloccato" >&2; exit 1
fi
grep -q './js/vendor/supabase.js' index.html
grep -q './js/vendor/supabase.js' search.html

echo "97cff153c9765f25b5bafb6938f33239fb98f3211759e1aa56ff9a5186c81649  js/vendor/jspdf.umd.min.js" | sha256sum -c -
echo "cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246  js/vendor/supabase.js" | sha256sum -c -
grep -q 'jspdf 4.2.1' js/vendor/LEGGIMI.txt
grep -q '@supabase/supabase-js 2.120.1' js/vendor/LEGGIMI.txt

if [ -e package.json ]; then
  echo "ERRORE: package.json alla radice interferirebbe con Deno/Supabase" >&2; exit 1
fi
if grep -RIn 'jsr:@supabase/supabase-js@2"' supabase/functions; then
  echo "ERRORE: import Deno Supabase non pinnato" >&2; exit 1
fi

echo "Controlli statici P0/P1: ok"
