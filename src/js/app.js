const apps = [
    { id: 'lighttodo', iconPath: 'src/assets/icons/lighttodo.png', githubRepo: 'zhtdbobo/LightTodo' },
    { id: 'lightmarkit', iconPath: 'src/assets/icons/lightmarkit.png', githubRepo: 'zhtdbobo/LightMarkit' }
];

const GITHUB_API_SOURCES = [
    'https://github.moeyy.xyz/https://api.github.com/',
    'https://gh-proxy.com/https://api.github.com/',
    'https://ghfast.top/https://api.github.com/',
    'https://api.github.com/'
];
const DOWNLOAD_PROXY = 'https://gh-proxy.com/';
const REQUEST_TIMEOUT_MS = 6500;
const API_SOURCE_STAGGER_MS = 450;
const CACHE_TTL_MS = 30 * 60 * 1000;
const requestPromises = new Map();
let detailRequestId = 0;

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    })[character]);
}

async function fetchWithTimeout(url) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        return await fetch(url, { signal: controller.signal });
    } finally {
        window.clearTimeout(timeoutId);
    }
}

function delay(milliseconds) {
    return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}

async function fetchGitHubSource(source, path, delayMs) {
    if (delayMs) await delay(delayMs);
    const response = await fetchWithTimeout(source + path);
    if (!response.ok) throw new Error(`${response.status} ${source}`);
    return response.json();
}

async function fetchGitHubJson(path) {
    try {
        return await Promise.any(GITHUB_API_SOURCES.map((source, index) => (
            fetchGitHubSource(source, path, index * API_SOURCE_STAGGER_MS)
        )));
    } catch (error) {
        const errors = error.errors?.map(item => item.message).filter(Boolean) || [];
        throw new Error(errors.join('; ') || 'GitHub 请求失败');
    }
}

function readCachedGitHubInfo(repoPath) {
    return readCache(`github:v4:${repoPath}`);
}

function readCache(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        // 隐私模式下 localStorage 可能不可用，不影响页面继续请求。
    }
    return null;
}

function cacheGitHubInfo(repoPath, value) {
    cacheValue(`github:v4:${repoPath}`, value);
}

function cacheValue(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify({
            savedAt: Date.now(),
            value
        }));
    } catch {
        // 缓存失败时直接使用本次请求结果。
    }
}

function normalizeRelease(release) {
    return {
        name: release.name || release.tag_name || '未命名版本',
        tagName: release.tag_name || '未标注',
        body: release.body || '本次发布暂未填写说明。',
        publishedAt: release.published_at || release.created_at || null,
        prerelease: Boolean(release.prerelease),
        assets: Array.isArray(release.assets) ? release.assets.map(asset => ({
            name: asset.name || '未命名文件',
            downloadUrl: asset.browser_download_url || ''
        })).filter(asset => asset.downloadUrl) : []
    };
}

function normalizeGitHubInfo(repoPath, repository, releases) {
    const fallbackName = repoPath.split('/').pop();
    const normalizedReleases = Array.isArray(releases)
        ? releases.map(normalizeRelease)
        : [];
    const latestRelease = normalizedReleases.find(release => !release.prerelease)
        || normalizedReleases[0]
        || null;

    return {
        name: repository.name || fallbackName,
        description: repository.description || '该仓库暂未填写简介。',
        topics: Array.isArray(repository.topics) ? repository.topics : [],
        stars: Number(repository.stargazers_count) || 0,
        language: repository.language || '未标注',
        updatedAt: repository.updated_at || null,
        repositoryUrl: repository.html_url || `https://github.com/${repoPath}`,
        release: latestRelease,
        releases: normalizedReleases
    };
}

async function requestGitHubInfo(repoPath, forceRefresh = false) {
    const cached = readCachedGitHubInfo(repoPath);
    if (!forceRefresh && cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
        return cached.value;
    }

    const [repositoryResult, releasesResult] = await Promise.allSettled([
        fetchGitHubJson(`repos/${repoPath}`),
        fetchGitHubJson(`repos/${repoPath}/releases?per_page=100`)
    ]);

    if (repositoryResult.status === 'rejected') {
        if (cached?.value) return cached.value;
        throw repositoryResult.reason;
    }

    if (releasesResult.status === 'rejected') {
        console.warn(`${repoPath} 的 Release 暂时不可用`, releasesResult.reason.message);
    }

    const info = normalizeGitHubInfo(
        repoPath,
        repositoryResult.value,
        releasesResult.status === 'fulfilled' ? releasesResult.value : []
    );
    if (releasesResult.status === 'rejected' && cached?.value?.releases?.length) {
        info.release = cached.value.release;
        info.releases = cached.value.releases;
    }
    cacheGitHubInfo(repoPath, info);
    return info;
}

function fetchGitHubInfo(repoPath, forceRefresh = false) {
    if (forceRefresh) requestPromises.delete(repoPath);

    if (!requestPromises.has(repoPath)) {
        const request = requestGitHubInfo(repoPath, forceRefresh)
            .finally(() => requestPromises.delete(repoPath));
        requestPromises.set(repoPath, request);
    }
    return requestPromises.get(repoPath);
}

function formatDate(value) {
    if (!value) return '未知';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '未知';
    return date.toLocaleDateString('zh-CN');
}

function getAcceleratedUrl(downloadUrl) {
    return `${DOWNLOAD_PROXY}${downloadUrl}`;
}

function selectPlatformAsset(assets, platform) {
    const platformSuffixes = {
        windows: ['.exe'],
        macos: ['.dmg']
    };
    const suffixes = platformSuffixes[platform] || [];

    return suffixes
        .map(suffix => assets.find(asset => asset.name.toLowerCase().endsWith(suffix)))
        .find(Boolean) || null;
}

function createPlatformDownload(platform, asset) {
    const platformNames = {
        windows: 'Windows',
        macos: 'macOS'
    };
    const platformDescriptions = {
        windows: '适用于 Windows 10/11',
        macos: '适用于 Intel 与 Apple 芯片 Mac'
    };
    const name = platformNames[platform];

    return `
        <section class="platform-download">
            <div class="platform-download-info">
                <h2>${name}</h2>
                <p>${platformDescriptions[platform]}</p>
                <span class="platform-asset-name">${asset ? escapeHtml(asset.name) : '当前版本暂无安装包'}</span>
            </div>
            ${asset ? `
                <a href="${escapeHtml(getAcceleratedUrl(asset.downloadUrl))}" class="action-button primary" target="_blank" rel="noopener noreferrer">
                    下载
                </a>
            ` : '<button class="action-button primary" type="button" disabled>暂无安装包</button>'}
        </section>
    `;
}

function cleanReleaseBody(release) {
    const lines = String(release.body || '').split(/\r?\n/);
    while (lines.length && !lines[0].trim()) lines.shift();

    if (lines[0]?.trim().startsWith('# ')) {
        const firstHeading = lines[0].trim().slice(2).trim().toLowerCase();
        const releaseNames = [release.name, release.tagName].map(value => String(value).trim().toLowerCase());
        if (releaseNames.includes(firstHeading)) lines.shift();
    }

    return lines.join('\n').trim() || '本次发布暂未填写说明。';
}

function renderInlineMarkdown(value) {
    return escapeHtml(value).replace(/`([^`]+)`/g, '<code>$1</code>');
}

function renderReleaseBody(release) {
    const lines = cleanReleaseBody(release).split(/\r?\n/);
    const blocks = [];
    let paragraph = [];
    let listItems = [];
    let listType = '';
    let codeLines = [];
    let inCodeBlock = false;

    const flushParagraph = () => {
        if (!paragraph.length) return;
        blocks.push(`<p>${renderInlineMarkdown(paragraph.join(' '))}</p>`);
        paragraph = [];
    };
    const flushList = () => {
        if (!listItems.length) return;
        blocks.push(`<${listType}>${listItems.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${listType}>`);
        listItems = [];
        listType = '';
    };
    const flushCode = () => {
        blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
    };

    lines.forEach(line => {
        const trimmed = line.trim();
        if (trimmed.startsWith('```')) {
            flushParagraph();
            flushList();
            if (inCodeBlock) flushCode();
            inCodeBlock = !inCodeBlock;
            return;
        }
        if (inCodeBlock) {
            codeLines.push(line);
            return;
        }
        if (!trimmed) {
            flushParagraph();
            flushList();
            return;
        }

        const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
        if (headingMatch) {
            flushParagraph();
            flushList();
            blocks.push(`<h5>${renderInlineMarkdown(headingMatch[1])}</h5>`);
            return;
        }

        const unorderedMatch = trimmed.match(/^[-*]\s+(.+)$/);
        const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
        if (unorderedMatch || orderedMatch) {
            flushParagraph();
            const nextListType = unorderedMatch ? 'ul' : 'ol';
            if (listType && listType !== nextListType) flushList();
            listType = nextListType;
            listItems.push((unorderedMatch || orderedMatch)[1]);
            return;
        }

        flushList();
        paragraph.push(trimmed);
    });

    flushParagraph();
    flushList();
    if (inCodeBlock || codeLines.length) flushCode();
    return blocks.join('');
}

function createReleaseHistory(releases) {
    if (!releases.length) return '<p>该仓库目前没有公开 Release。</p>';

    return `
        <div class="release-list">
            ${releases.map((release, index) => `
                <details class="release-entry" data-release-tag="${escapeHtml(release.tagName)}">
                    <summary class="release-entry-header">
                        <div>
                            <span class="release-title">${escapeHtml(release.name)}</span>
                            <span class="release-tag">${escapeHtml(release.tagName)}</span>
                            ${release.prerelease ? '<span class="release-badge">预发布</span>' : ''}
                            ${index === 0 ? '<span class="release-badge latest">最新</span>' : ''}
                        </div>
                        <time datetime="${escapeHtml(release.publishedAt || '')}">${escapeHtml(formatDate(release.publishedAt))}</time>
                    </summary>
                    <div class="release-body">${renderReleaseBody(release)}</div>
                </details>
            `).join('')}
        </div>
    `;
}

function renderAppDetail(selectedApp, githubInfo) {
    const release = githubInfo.release;
    const assets = release?.assets || [];
    const windowsAsset = selectPlatformAsset(assets, 'windows');
    const macosAsset = selectPlatformAsset(assets, 'macos');

    return `
        <a class="back-button" href="apps.html">← 返回应用列表</a>
        <div class="detail-header">
            <div class="detail-icon" aria-hidden="true"><img src="${escapeHtml(selectedApp.iconPath)}" alt=""></div>
            <div class="detail-info">
                <h1>${escapeHtml(githubInfo.name)}</h1>
                <p>${escapeHtml(githubInfo.description)}</p>
            </div>
        </div>
        <div class="platform-downloads">
            ${createPlatformDownload('windows', windowsAsset)}
            ${createPlatformDownload('macos', macosAsset)}
        </div>
        <div class="detail-actions">
            <a href="${escapeHtml(githubInfo.repositoryUrl)}" target="_blank" rel="noopener noreferrer" class="action-button secondary">查看 GitHub 仓库</a>
        </div>
        <div class="detail-content">
            <section class="detail-block">
                <h3>仓库信息</h3>
                <div class="info-grid">
                    <div class="info-item"><div class="info-label">最新版本</div><div class="info-value">${escapeHtml(release?.tagName || '暂无发布')}</div></div>
                    <div class="info-item"><div class="info-label">主要语言</div><div class="info-value">${escapeHtml(githubInfo.language)}</div></div>
                    <div class="info-item"><div class="info-label">Stars</div><div class="info-value">★ ${escapeHtml(githubInfo.stars)}</div></div>
                    <div class="info-item"><div class="info-label">仓库更新</div><div class="info-value">${escapeHtml(formatDate(githubInfo.updatedAt))}</div></div>
                    <div class="info-item"><div class="info-label">Release 时间</div><div class="info-value">${escapeHtml(formatDate(release?.publishedAt))}</div></div>
                    <div class="info-item"><div class="info-label">历史版本</div><div class="info-value">${escapeHtml(githubInfo.releases.length)}</div></div>
                </div>
            </section>
            <section class="detail-block">
                <h3>版本记录</h3>
                ${createReleaseHistory(githubInfo.releases)}
            </section>
        </div>
    `;
}

async function showAppDetail(appId, forceRefresh = false) {
    const selectedApp = apps.find(app => app.id === appId);
    if (!selectedApp) {
        document.getElementById('appDetail').innerHTML = `
            <a class="back-button" href="apps.html">← 返回应用列表</a>
            <div class="detail-error" role="alert"><h2>没有找到这个应用</h2></div>
        `;
        return;
    }

    const currentRequestId = ++detailRequestId;
    const detailContainer = document.getElementById('appDetail');
    detailContainer.innerHTML = `
        <a class="back-button" href="apps.html">← 返回应用列表</a>
        <div class="detail-loading" role="status">正在从 GitHub 获取仓库与 Release 信息...</div>
    `;

    try {
        const githubInfo = await fetchGitHubInfo(selectedApp.githubRepo, forceRefresh);
        if (currentRequestId !== detailRequestId) return;
        detailContainer.innerHTML = renderAppDetail(selectedApp, githubInfo);
    } catch (error) {
        console.warn('GitHub 信息暂时不可用', error.message);
        if (currentRequestId !== detailRequestId) return;
        detailContainer.innerHTML = `
            <a class="back-button" href="apps.html">← 返回应用列表</a>
            <div class="detail-error" role="alert">
                <h2>暂时无法读取 GitHub 信息</h2>
                <p>当前网络无法连接 GitHub。已尝试多个镜像与官方接口，请稍后重试。</p>
                <button class="action-button primary" type="button" data-action="retry" data-app-id="${escapeHtml(selectedApp.id)}">重新加载</button>
                <a class="action-button secondary" href="https://github.com/${escapeHtml(selectedApp.githubRepo)}" target="_blank" rel="noopener noreferrer">直接打开 GitHub</a>
            </div>
        `;
    }
}

function createAppCard(app) {
    const repositoryName = app.githubRepo.split('/').pop();
    const card = document.createElement('a');
    card.className = 'app-card';
    card.href = `apps.html?app=${encodeURIComponent(app.id)}`;
    card.dataset.appId = app.id;
    card.setAttribute('aria-label', `查看 ${repositoryName} 详情`);
    card.innerHTML = `
        <span class="app-header"><span class="app-icon" aria-hidden="true"><img src="${escapeHtml(app.iconPath)}" alt=""></span></span>
        <span class="app-title">${escapeHtml(repositoryName)}</span>
        <span class="app-description">点击查看 GitHub 仓库与最新 Release</span>
        <span class="app-meta">
            <span class="app-tag">GitHub</span>
        </span>
    `;
    return card;
}

function updateAppCard(app, githubInfo) {
    const card = document.querySelector(`.app-card[data-app-id="${app.id}"]`);
    if (!card) return;

    card.querySelector('.app-title').textContent = githubInfo.name;
    card.querySelector('.app-description').textContent = githubInfo.description;
    card.querySelector('.app-meta').innerHTML = `
        ${githubInfo.topics.slice(0, 2).map(topic => `<span class="app-tag">${escapeHtml(topic)}</span>`).join('')}
        <span class="app-status"><span class="status-dot"></span>★ ${escapeHtml(githubInfo.stars)}</span>
        <span class="app-tag">${escapeHtml(githubInfo.language)}</span>
    `;
    card.setAttribute('aria-label', `查看 ${githubInfo.name} 详情`);

}

function getFreshCachedValue(key) {
    const cached = readCache(key);
    return cached && Date.now() - cached.savedAt < CACHE_TTL_MS ? cached.value : null;
}

async function fetchOwnerRepositories(owner) {
    const cacheKey = `github:v1:owner:${owner}`;
    const cached = getFreshCachedValue(cacheKey);
    if (cached) return cached;

    try {
        const repositories = await fetchGitHubJson(`users/${owner}/repos?per_page=100&type=owner`);
        cacheValue(cacheKey, repositories);
        return repositories;
    } catch (error) {
        const stale = readCache(cacheKey);
        if (stale?.value) return stale.value;
        throw error;
    }
}

async function fetchRepositorySummary(app) {
    const cached = readCachedGitHubInfo(app.githubRepo);
    if (cached?.value) return cached.value;

    const repository = await fetchGitHubJson(`repos/${app.githubRepo}`);
    return normalizeGitHubInfo(app.githubRepo, repository, []);
}

async function hydrateAppCards() {
    const owners = [...new Set(apps.map(app => app.githubRepo.split('/')[0]))];
    const ownerResults = await Promise.allSettled(owners.map(fetchOwnerRepositories));
    const repositories = ownerResults
        .filter(result => result.status === 'fulfilled')
        .flatMap(result => result.value);

    await Promise.allSettled(apps.map(async app => {
        const repository = repositories.find(item => (
            String(item.full_name).toLowerCase() === app.githubRepo.toLowerCase()
        ));
        const info = repository
            ? normalizeGitHubInfo(app.githubRepo, repository, [])
            : await fetchRepositorySummary(app);
        updateAppCard(app, info);
    }));
}

function initApps() {
    const grid = document.getElementById('appsGrid');
    apps.forEach(app => grid.appendChild(createAppCard(app)));

    hydrateAppCards().catch(error => console.warn('无法加载应用列表信息', error.message));
}

function initAppsPage() {
    const appsView = document.getElementById('appsView');
    const detailContainer = document.getElementById('appDetail');
    if (!appsView || !detailContainer) return;

    document.getElementById('appDetail')?.addEventListener('click', event => {
        const retryButton = event.target.closest('[data-action="retry"]');
        if (retryButton) showAppDetail(retryButton.dataset.appId, true);
    });

    const appId = new URLSearchParams(window.location.search).get('app');
    if (appId) {
        appsView.hidden = true;
        detailContainer.hidden = false;
        showAppDetail(appId);
        return;
    }

    appsView.hidden = false;
    detailContainer.hidden = true;
    initApps();
}

document.addEventListener('DOMContentLoaded', initAppsPage);
