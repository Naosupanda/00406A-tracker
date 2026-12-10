import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PLUGIN_DIR = process.env.PLUGIN_DIR || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'etf-00406a-tracker');
const NODE_EXE = process.env.NODE_EXE || process.execPath;
const PROJECT_DIR = process.env.TRACKER_PROJECT_DIR || path.resolve(import.meta.dirname, '..');

const sdkBase = path.join(PLUGIN_DIR, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm', 'client');
const { Client } = await import(pathToFileURL(path.join(sdkBase, 'index.js')).href);
const { StdioClientTransport } = await import(pathToFileURL(path.join(sdkBase, 'stdio.js')).href);

async function main() {
  const transport = new StdioClientTransport({
    command: NODE_EXE,
    args: ['--no-warnings', path.join(PLUGIN_DIR, 'server.mjs')],
    env: {
      ...process.env,
      TRACKER_PROJECT_DIR: PROJECT_DIR,
      TRACKER_PYTHON_EXE: process.env.TRACKER_PYTHON_EXE || 'python',
    },
  });

  const client = new Client({ name: 'verify-mcp-plugin', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);

  try {
    // 1. Verify UI resource
    const resList = await client.listResources();
    const uiRes = resList.resources.find((r) => r.uri === 'ui://etf-00406a-tracker/app.html');
    assert.ok(uiRes, 'UI resource ui://etf-00406a-tracker/app.html must exist');
    assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

    const resRead = await client.readResource({ uri: 'ui://etf-00406a-tracker/app.html' });
    const html = resRead.contents[0]?.text || '';
    const htmlBytes = Buffer.byteLength(html, 'utf8');
    assert.ok(htmlBytes > 10000 && htmlBytes < 10 * 1024 * 1024, `Unexpected HTML size: ${htmlBytes}`);
    assert.ok(!html.includes('fonts.googleapis.com'), 'MCP HTML must not include external Google Fonts links');

    // 2. Verify tools & metadata
    const toolsList = await client.listTools();
    const byName = Object.fromEntries(toolsList.tools.map((t) => [t.name, t]));
    assert.ok(byName.open_00406a_tracker, 'open_00406a_tracker missing');
    assert.equal(byName.open_00406a_tracker._meta?.ui?.resourceUri, 'ui://etf-00406a-tracker/app.html');
    const entrypoints = byName.open_00406a_tracker._meta?.['com.google.antigravity/ui']?.entrypoints || [];
    assert.ok(entrypoints.some((e) => e.type === 'global'), 'global entrypoint missing');
    assert.ok(entrypoints.some((e) => e.type === 'aux_pane'), 'aux_pane entrypoint missing');

    for (const appOnly of ['get_00406a_snapshot', 'get_00406a_stock_history', 'sync_00406a_data']) {
      assert.deepEqual(byName[appOnly]?._meta?.ui?.visibility, ['app'], `${appOnly} must be app-only`);
    }

    // 3. Call open_00406a_tracker with {}
    const openRes = await client.callTool({ name: 'open_00406a_tracker', arguments: {} });
    assert.ok(!openRes.isError, 'open_00406a_tracker returned isError');
    const summaryText = openRes.content?.[0]?.text || '';
    assert.ok(summaryText.includes('官方確認') && summaryText.includes('全市場 OI 推估'), 'Summary must separate official vs inferred');
    const sc = openRes.structuredContent;
    assert.ok(sc?.overview && sc?.stocks && sc?.options, 'structuredContent missing overview/stocks/options');
    const scBytes = Buffer.byteLength(JSON.stringify(sc), 'utf8');
    assert.ok(scBytes < 1024 * 1024, `structuredContent exceeds 1 MiB: ${scBytes}`);

    // 4. Call get_00406a_stock_history
    const histRes = await client.callTool({ name: 'get_00406a_stock_history', arguments: { code: '2330' } });
    assert.ok(!histRes.isError, 'get_00406a_stock_history returned isError');
    assert.ok(histRes.structuredContent?.history?.length > 0, '2330 history must be non-empty');

    console.log(
      `MCP PLUGIN VERIFIED! html=${htmlBytes}B structuredContent=${scBytes}B nav_date=${sc.nav_date} history_2330=${histRes.structuredContent.history.length}`
    );
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
