const policy = [
	"default-src 'none'",
	"script-src 'unsafe-inline'",
	"style-src 'unsafe-inline'",
	'img-src data: blob:',
	'font-src data:',
	"base-uri 'none'",
	"form-action 'none'",
	"frame-src 'none'",
	"worker-src 'none'",
	"connect-src 'none'"
].join('; ');

// Install the policy and sizing bridge before parsing any generated markup.
export function artifactDocument(html: string) {
	return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta http-equiv="x-dns-prefetch-control" content="off">
<style>
:root { font: 14px/1.5 system-ui, sans-serif; color: CanvasText; }
body { margin: 0; display: flow-root; overflow-wrap: anywhere; }
*, *::before, *::after { box-sizing: border-box; }
img, video, canvas { max-width: 100%; }
button, input, select, textarea { font: inherit; }
</style>
<script>
(() => {
 const send = (type, height) => parent.postMessage({type, height}, '*');
 addEventListener('error', () => send('artifact-error'), {once:true});
 addEventListener('unhandledrejection', () => send('artifact-error'), {once:true});
 addEventListener('keydown', e => { if (e.key === 'Escape') send('artifact-escape'); });
 addEventListener('DOMContentLoaded', () => {
  new ResizeObserver(() => send('artifact-size', document.body.getBoundingClientRect().height)).observe(document.body);
 });
})();
</script></head><body>${html}</body></html>`;
}
