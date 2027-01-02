import { ARTIFACT_MAX_HEIGHT, ARTIFACT_STAGE_HEIGHT } from '../artifact-size.js';
import { artifactBridge, type ArtifactBridgeConfig } from './artifact-bridge.js';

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

const bridgeConfig: ArtifactBridgeConfig = {
	stage: ARTIFACT_STAGE_HEIGHT,
	minStage: 280,
	max: ARTIFACT_MAX_HEIGHT
};
const bridge = `(${artifactBridge.toString()})(${JSON.stringify(bridgeConfig)});`;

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
:where(svg[viewBox]) { max-width: 100%; }
:where(svg[viewBox][width][height]:not([width$="%"], [height$="%"])) { height: auto; }
:where(td, th) { overflow-wrap: break-word; }
:where(pre) { max-width: 100%; overflow-x: auto; }
button, input, select, textarea { font: inherit; }
</style>
<script>${bridge}</script></head><body>${html}</body></html>`;
}
