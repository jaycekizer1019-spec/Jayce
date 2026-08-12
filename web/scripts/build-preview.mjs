/**
 * Bundles the demo build into a single self-contained page.
 *
 * The publish target wraps the file in its own <!doctype>/<head>/<body>, so we
 * emit only page content: a title, the inlined stylesheet, the mount point, and
 * the inlined module script.
 *
 *   npm run build:preview
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(dir, '..', 'dist-demo');
const outFile = path.join(distDir, 'preview.html');

const js = fs.readFileSync(path.join(distDir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(distDir, 'app.css'), 'utf8');

// A bare </script> inside the bundle would close the inline tag early.
const safeJs = js.replace(/<\/script>/gi, '<\\/script>');

const html = `<title>Aurum Payroll</title>
<style>
${css}
/* The host page paints its own background behind this one. */
html, body { background: #05070f; }
</style>

<div id="root"></div>

<script type="module">
${safeJs}
</script>
`;

fs.writeFileSync(outFile, html);
const mb = (fs.statSync(outFile).size / 1024 / 1024).toFixed(2);
console.log(`wrote ${outFile} (${mb} MB)`);
