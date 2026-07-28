const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'js', 'app.js'), 'utf8');
const context = {
    AbortController,
    URLSearchParams,
    console,
    document: { addEventListener() {} },
    fetch: async () => { throw new Error('Unexpected network request'); },
    localStorage: { getItem() { return null; }, setItem() {} },
    window: { clearTimeout, location: { search: '' }, setTimeout }
};

vm.createContext(context);
vm.runInContext(source, context);

const releaseAssets = [
    { name: 'latest.json', downloadUrl: 'https://example.com/latest.json' },
    { name: 'LightMarkit_0.3.5_universal.dmg', downloadUrl: 'https://example.com/LightMarkit.dmg' },
    { name: 'LightMarkit_0.3.5_x64-setup.exe', downloadUrl: 'https://example.com/LightMarkit.exe' },
    { name: 'LightMarkit_0.3.5_x64-setup.exe.sig', downloadUrl: 'https://example.com/LightMarkit.exe.sig' },
    { name: 'LightMarkit_universal.app.tar.gz', downloadUrl: 'https://example.com/LightMarkit.app.tar.gz' },
    { name: 'LightMarkit_universal.app.tar.gz.sig', downloadUrl: 'https://example.com/LightMarkit.app.tar.gz.sig' }
];

test('selects the Windows installer from release assets', () => {
    assert.equal(
        context.selectPlatformAsset(releaseAssets, 'windows').name,
        'LightMarkit_0.3.5_x64-setup.exe'
    );
});

test('selects the macOS disk image from release assets', () => {
    assert.equal(
        context.selectPlatformAsset(releaseAssets, 'macos').name,
        'LightMarkit_0.3.5_universal.dmg'
    );
});

test('does not expose updater metadata and signature files as installers', () => {
    const updaterAssets = releaseAssets.filter(asset => !asset.name.endsWith('.exe') && !asset.name.endsWith('.dmg'));

    assert.equal(context.selectPlatformAsset(updaterAssets, 'windows'), null);
    assert.equal(context.selectPlatformAsset(updaterAssets, 'macos'), null);
});

test('renders separate Windows and macOS downloads in the app detail', () => {
    const html = context.renderAppDetail(
        { iconPath: 'icon.png' },
        {
            description: 'Test app',
            language: 'JavaScript',
            name: 'LightMarkit',
            release: { assets: releaseAssets, publishedAt: '2026-07-29', tagName: 'v0.3.5' },
            releases: [],
            repositoryUrl: 'https://github.com/zhtdbobo/LightMarkit',
            stars: 1,
            updatedAt: '2026-07-29'
        }
    );

    assert.equal((html.match(/>\s*下载\s*</g) || []).length, 2);
    assert.doesNotMatch(html, /下载 Windows 版|下载 macOS 版/);
    assert.match(html, /LightMarkit_0\.3\.5_x64-setup\.exe/);
    assert.match(html, /LightMarkit_0\.3\.5_universal\.dmg/);
    assert.match(html, /https:\/\/gh-proxy\.com\/https:\/\/example\.com\/LightMarkit\.exe/);
    assert.doesNotMatch(html, /LightMarkit_universal\.app\.tar\.gz/);
});
