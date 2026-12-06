// ===== Which panel is this page? =====
const PANEL_ID = document.body.dataset.panel;
const P = PANELS[PANEL_ID];
if (!P) {
    document.body.textContent = 'Unknown panel: ' + PANEL_ID + ' (check data-panel on <body> and PANELS in config.js)';
    throw new Error('Unknown panel: ' + PANEL_ID);
}
const API_BASE = `https://api.github.com/repos/${COMMON.owner}/${P.repo}`;

// ===== Elements =====
const formEl = document.getElementById('downloadForm');
const urlsEl = formEl.querySelector('textarea[name="urls"]');
const passwordEl = formEl.querySelector('input[name="password"]');
const startEl = formEl.querySelector('input[name="start_seconds"]');
const endEl = formEl.querySelector('input[name="end_seconds"]');
const githubPageBtnEl = document.getElementById('githubPageBtn');

const LS_TOKEN = 'gh_token';
const LS_STATE = 'panel_state_' + PANEL_ID;

githubPageBtnEl.href = `https://github.com/${COMMON.owner}/${P.repo}/`;

// فیلدهایی که خودشون مدیریت خاص دارن؛ بقیه فیلدهای دارای name (مثل quality) خودکار به workflow فرستاده می‌شن
const RESERVED_FIELDS = ['urls', 'password', 'start_seconds', 'end_seconds'];

function extraFields() {
    return Array.from(formEl.elements).filter(el => el.name && !RESERVED_FIELDS.includes(el.name) && el.type !== 'checkbox' && el.type !== 'submit' && el.type !== 'button');
}

// ===== Remember last values (replaces the old json file), password is never stored =====
function loadState() {
    try {
        const st = JSON.parse(localStorage.getItem(LS_STATE) || '{}');
        Object.keys(st).forEach(name => {
            const el = formEl.elements[name];
            if (el && el.name !== 'password') el.value = st[name];
        });
    } catch (e) { }
}

function saveState() {
    try {
        const st = {};
        Array.from(formEl.elements).forEach(el => {
            if (el.name && el.name !== 'password' && el.type !== 'submit' && el.type !== 'button') st[el.name] = el.value;
        });
        localStorage.setItem(LS_STATE, JSON.stringify(st));
    } catch (e) { }
}

formEl.addEventListener('input', saveState);
formEl.addEventListener('change', saveState);
loadState();

// ===== GitHub API helpers =====
async function getToken(forcePrompt = false) {
    let token = localStorage.getItem(LS_TOKEN);
    if (token && !forcePrompt) return token;

    const result = await Swal.fire({
        title: 'GitHub Token',
        text: 'Enter your Personal Access Token (stored only in this browser).',
        input: 'password',
        inputPlaceholder: 'github_pat_...',
        showCancelButton: true,
        confirmButtonText: 'Save',
        inputValidator: v => (!v ? 'Token is required' : undefined)
    });
    if (!result.isConfirmed) return null;
    token = result.value.trim();
    localStorage.setItem(LS_TOKEN, token);
    return token;
}

function ghHeaders(token) {
    return {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json'
    };
}

function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin);
}

function randomId(len = 8) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const arr = new Uint32Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, n => chars[n % chars.length]).join('');
}

async function uploadFile(token, path, content) {
    const url = `${API_BASE}/contents/${path}`;

    // اگه فایل از قبل وجود داشته باشه sha لازمه
    let sha = null;
    const getRes = await fetch(`${url}?ref=${COMMON.branch}&_=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
    if (getRes.status === 200) sha = (await getRes.json()).sha;
    else if (getRes.status === 401) throw new Error('401');

    const body = { message: `Upload ${path}`, content: toBase64(content), branch: COMMON.branch };
    if (sha) body.sha = sha;

    for (let attempt = 1; attempt <= 5; attempt++) {
        const res = await fetch(url, { method: 'PUT', headers: ghHeaders(token), body: JSON.stringify(body) });
        if (res.status === 200 || res.status === 201) return;
        if (res.status === 401) throw new Error('401');
        if (res.status === 409 || res.status === 502) {
            await new Promise(r => setTimeout(r, 2000 * attempt));
            continue;
        }
        throw new Error(`Upload failed (${res.status}): ${await res.text()}`);
    }
    throw new Error('Upload failed after 5 attempts');
}

async function triggerWorkflow(token, inputs) {
    const res = await fetch(`${API_BASE}/actions/workflows/${P.workflow}/dispatches`, {
        method: 'POST',
        headers: ghHeaders(token),
        body: JSON.stringify({ ref: COMMON.branch, inputs })
    });
    if (res.status === 401) throw new Error('401');
    if (res.status !== 204) throw new Error(`Trigger failed (${res.status}): ${await res.text()}`);
}

// ===== Check running workflows =====
function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatElapsed(fromIso) {
    if (!fromIso) return '-';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(fromIso).getTime()) / 1000));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + 'h ' : '') + (m ? m + 'm ' : '') + s + 's';
}

// همه ریپوهایی که توی PANELS (config.js) تعریف شدن، بدون تکرار
function allRepos() {
    return [...new Set(Object.values(PANELS).map(p => p.repo))];
}

// اجراهای در حال اجرا / توی صف همه workflowها توی همه ریپوها
async function getActiveRuns(token) {
    const statuses = ['in_progress', 'queued'];
    const jobs = [];
    allRepos().forEach(repo => statuses.forEach(st => jobs.push({ repo, st })));

    const results = await Promise.all(jobs.map(async ({ repo, st }) => {
        const url = `https://api.github.com/repos/${COMMON.owner}/${repo}/actions/runs?status=${st}&per_page=10&_=${Date.now()}`;
        const res = await fetch(url, { headers: ghHeaders(token), cache: 'no-store' });
        if (res.status === 401) throw new Error('401');
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            const hint = res.status === 404
                ? ' Not found: check the repo name in config.js and that the token can access this repo.'
                : '';
            throw new Error(`Could not check running workflows for ${COMMON.owner}/${repo}: HTTP ${res.status} ${body.message || ''}.${hint}`);
        }
        return ((await res.json()).workflow_runs || []).map(r => ({ ...r, _repo: repo }));
    }));
    return results.flat();
}

function runsToHtml(runs) {
    return runs.slice(0, 5).map(r => `
        <div style="text-align:left; margin:10px 0; padding:10px; border:1px solid #333; border-radius:8px; background:#121212; font-size:14px;">
            <div><b>${escapeHtml(r.display_title || r.name)}</b> <span style="color:#777;">#${escapeHtml(r.run_number)}</span></div>
            <div>Repo: ${escapeHtml(r._repo)}</div>
            <div>Workflow: ${escapeHtml(r.name)}</div>
            <div>Status: <b>${escapeHtml(r.status)}</b></div>
            <div>Triggered by: ${escapeHtml(r.triggering_actor?.login || r.actor?.login || '-')} (${escapeHtml(r.event)})</div>
            <div>Started: ${escapeHtml(r.run_started_at ? new Date(r.run_started_at).toLocaleString() : '-')}</div>
            <div>Running for: ${escapeHtml(formatElapsed(r.run_started_at || r.created_at))}</div>
            <div><a href="${escapeHtml(r.html_url)}" target="_blank" style="color:#21a363;">Open run on GitHub</a></div>
        </div>`).join('');
}

function handleError(err) {
    if (err.message === '401') {
        localStorage.removeItem(LS_TOKEN);
        Swal.fire({ icon: 'error', title: 'Invalid Token', text: 'Token rejected by GitHub. Try again with a new token.' });
    } else {
        Swal.fire({ icon: 'error', title: 'Error', text: err.message });
    }
}

// ===== Telegram notifications (از طریق workflow اعلان‌رسان توی COMMON.notify) =====
async function fetchJsonWithTimeout(url, ms = 4000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) {
        return null;
    } finally {
        clearTimeout(t);
    }
}

// اطلاعات کاربر: اکانت گیتهاب صاحب توکن + مشخصات مرورگر/دستگاه + (اختیاری) IP و موقعیت تقریبی
async function collectUserInfo(token) {
    const n = COMMON.notify || {};
    const info = { github: null, githubError: null, browser: {}, ip: null };

    const ghPromise = (async () => {
        try {
            const res = await fetch('https://api.github.com/user', { headers: ghHeaders(token), cache: 'no-store' });
            if (res.ok) info.github = await res.json();
            else info.githubError = res.status;
        } catch (e) { }
    })();

    const ipPromise = (async () => {
        if (!n.includeIp) return;
        const geo = await fetchJsonWithTimeout('https://ipapi.co/json/');
        if (geo && geo.ip) {
            info.ip = { ip: geo.ip, city: geo.city, region: geo.region, country: geo.country_name, isp: geo.org, timezone: geo.timezone };
            return;
        }
        const plain = await fetchJsonWithTimeout('https://api.ipify.org?format=json');
        if (plain && plain.ip) info.ip = { ip: plain.ip };
    })();

    try {
        const conn = navigator.connection || {};
        info.browser = {
            userAgent: navigator.userAgent,
            platform: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform,
            language: (navigator.languages && navigator.languages.join(', ')) || navigator.language,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            screen: `${screen.width}x${screen.height} @${window.devicePixelRatio}x`,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            cpuCores: navigator.hardwareConcurrency,
            memoryGB: navigator.deviceMemory,
            touchPoints: navigator.maxTouchPoints,
            network: conn.effectiveType ? `${conn.effectiveType}${conn.downlink ? ' ~' + conn.downlink + 'Mbps' : ''}` : undefined,
            referrer: document.referrer || '-',
            page: location.href
        };
    } catch (e) { }

    await Promise.all([ghPromise, ipPromise]);
    return info;
}

const SEP = '━━━━━━━━━━━━━━━━━━';

function addLine(lines, label, value) {
    if (value === undefined || value === null || value === '') return;
    lines.push(`  • ${label}: ${value}`);
}

function userBlock(info) {
    const lines = ['👤 اطلاعات کاربر'];
    const g = info && info.github;
    if (g) {
        addLine(lines, 'GitHub', g.login + (g.name ? ` (${g.name})` : ''));
        addLine(lines, 'GitHub ID', g.id);
        addLine(lines, 'ایمیل عمومی', g.email);
        addLine(lines, 'پروفایل', g.html_url);
    } else {
        addLine(lines, 'GitHub', 'نامشخص' + (info && info.githubError ? ` (HTTP ${info.githubError})` : ''));
    }
    const ip = info && info.ip;
    if (ip) {
        addLine(lines, 'IP', ip.ip);
        addLine(lines, 'موقعیت تقریبی', [ip.city, ip.region, ip.country].filter(Boolean).join(', '));
        addLine(lines, 'ISP', ip.isp);
    }
    const b = (info && info.browser) || {};
    addLine(lines, 'سیستم‌عامل/پلتفرم', b.platform);
    addLine(lines, 'مرورگر (User-Agent)', b.userAgent);
    addLine(lines, 'زبان', b.language);
    addLine(lines, 'منطقه زمانی', b.timezone);
    addLine(lines, 'صفحه نمایش', b.screen);
    addLine(lines, 'اندازه پنجره', b.viewport);
    addLine(lines, 'هسته CPU', b.cpuCores);
    addLine(lines, 'RAM تقریبی (GB)', b.memoryGB);
    addLine(lines, 'نقاط لمسی', b.touchPoints);
    addLine(lines, 'شبکه', b.network);
    addLine(lines, 'Referrer', b.referrer);
    addLine(lines, 'صفحه پنل', b.page);
    return lines.join('\n');
}

function panelTitle() {
    return `${PANEL_ID.toUpperCase()}${P.label ? ' (' + P.label + ')' : ''}`;
}

function timeBlock(date) {
    return `🕒 زمان: ${date.toLocaleString()} (محلی)\n🌐 UTC: ${date.toISOString()}`;
}

function buildStartMessage({ urls, inputs, info, startedAt }) {
    const n = COMMON.notify || {};
    const urlsKey = (P.renameInputs && P.renameInputs.urls) || 'urls';
    const lines = [];
    lines.push(`🚀 شروع عملیات دانلود — ${panelTitle()}`);
    lines.push(SEP);
    lines.push(`🧩 پنل: ${panelTitle()}`);
    lines.push(`📦 ریپو: ${COMMON.owner}/${P.repo}`);
    lines.push(`⚙️ Workflow: ${P.workflow}`);
    lines.push(`🌿 Branch: ${COMMON.branch}`);
    lines.push(`🔎 اجراها: https://github.com/${COMMON.owner}/${P.repo}/actions/workflows/${P.workflow}`);
    lines.push(SEP);
    lines.push(`🔗 لینک‌ها (${urls.length} مورد):`);
    urls.forEach((u, i) => lines.push(`${i + 1}. ${u}`));
    lines.push(SEP);
    lines.push('🔧 ورودی‌های ارسال‌شده به workflow:');
    Object.entries(inputs).forEach(([k, v]) => {
        if (k === urlsKey) return;
        if (k === 'password') {
            const pw = String(v || '');
            addLine(lines, k, !pw ? '(خالی)' : (n.includePassword ? pw : `🔒 تنظیم شده (${pw.length} کاراکتر)`));
            return;
        }
        addLine(lines, k, v === '' ? '(خالی)' : v);
    });
    lines.push(SEP);
    lines.push(userBlock(info));
    lines.push(SEP);
    lines.push(timeBlock(startedAt));
    return lines.join('\n');
}

function buildCancelMessage({ results, repos, info, at }) {
    const ok = results.filter(x => x.status === 202).length;
    const lines = [];
    lines.push(`🛑 لغو عملیات — درخواست از پنل ${panelTitle()}`);
    lines.push(SEP);
    lines.push(`🧩 دکمه Cancel از صفحه: ${panelTitle()}`);
    lines.push(`📦 ریپوهای بررسی‌شده: ${repos.join(', ')}`);
    lines.push(`📊 نتیجه: ${ok} از ${results.length} اجرا با موفقیت درخواست لغو شد`);
    lines.push(SEP);
    results.forEach((x, i) => {
        const r = x.run;
        lines.push(`${i + 1}) ${r._repo} · ${r.name} #${r.run_number}`);
        addLine(lines, 'عنوان', r.display_title);
        addLine(lines, 'وضعیت قبل از لغو', r.status);
        addLine(lines, 'شروع‌کننده', (r.triggering_actor && r.triggering_actor.login) || (r.actor && r.actor.login));
        addLine(lines, 'رویداد', r.event);
        addLine(lines, 'Branch', r.head_branch);
        addLine(lines, 'شروع', r.run_started_at ? new Date(r.run_started_at).toLocaleString() : (r.created_at ? new Date(r.created_at).toLocaleString() : ''));
        addLine(lines, 'مدت اجرا تا لغو', formatElapsed(r.run_started_at || r.created_at));
        addLine(lines, 'درخواست لغو', x.status === 202 ? '✅ ثبت شد (202)' : `❌ ناموفق (HTTP ${x.status})`);
        addLine(lines, 'لینک', r.html_url);
    });
    lines.push(SEP);
    lines.push(userBlock(info));
    lines.push(SEP);
    lines.push(timeBlock(at));
    return lines.join('\n');
}

// ===== ارسال اعلان به تلگرام با Bot API =====
// توکن بات و chat_id از یه فایل JSON توی ریپوی پرایوت (COMMON.notify.repo / path) با توکن گیتهاب کاربر خونده می‌شن
// و فقط تو حافظه همین صفحه می‌مونن (جایی ذخیره نمی‌شن).
let telegramConfigCache = null;

async function loadTelegramConfig(token) {
    if (telegramConfigCache) return telegramConfigCache;
    const n = COMMON.notify;
    const refQuery = n.branch ? `ref=${encodeURIComponent(n.branch)}&` : '';
    const url = `https://api.github.com/repos/${COMMON.owner}/${n.repo}/contents/${n.path}?${refQuery}_=${Date.now()}`;
    const res = await fetch(url, {
        headers: { ...ghHeaders(token), 'Accept': 'application/vnd.github.raw+json' },
        cache: 'no-store'
    });
    if (!res.ok) {
        throw new Error(res.status === 404
            ? `file ${n.repo}/${n.path} not found (check repo/path in config.js and that the token can read this repo)`
            : `could not read ${n.repo}/${n.path} (HTTP ${res.status})`);
    }
    let cfg;
    try { cfg = JSON.parse(await res.text()); } catch (e) { throw new Error(`${n.path} is not valid JSON`); }
    if (!cfg.bot_token || cfg.chat_id === undefined || cfg.chat_id === null) {
        throw new Error(`${n.path} must contain "bot_token" and "chat_id"`);
    }
    telegramConfigCache = { botToken: String(cfg.bot_token).trim(), chatId: cfg.chat_id };
    return telegramConfigCache;
}

// پیام‌های بلندتر از حد تلگرام (۴۰۹۶ کاراکتر) از مرز خط‌ها تقسیم می‌شن
function splitTelegramText(text, limit = 4000) {
    const parts = [];
    let current = '';
    for (let line of text.split('\n')) {
        while (line.length > limit) {
            if (current) { parts.push(current); current = ''; }
            parts.push(line.slice(0, limit));
            line = line.slice(limit);
        }
        const candidate = current ? `${current}\n${line}` : line;
        if (candidate.length > limit) { parts.push(current); current = line; }
        else current = candidate;
    }
    if (current) parts.push(current);
    return parts;
}

// خطا نمی‌ندازه؛ رشته خطا یا null (موفق) برمی‌گردونه. توکن بات هیچ‌وقت توی پیام خطا نمیاد.
async function sendTelegramNotification(token, text) {
    const n = COMMON.notify;
    if (!n || !n.enabled) return null;
    try {
        const cfg = await loadTelegramConfig(token);
        const parts = splitTelegramText(text);
        for (let i = 0; i < parts.length; i++) {
            const body = new URLSearchParams({
                chat_id: String(cfg.chatId),
                text: parts.length > 1 ? `(${i + 1}/${parts.length})\n${parts[i]}` : parts[i],
                disable_web_page_preview: 'true'
            });
            // form-encoded تا درخواست «ساده» باشه و preflight CORS لازم نشه
            const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, { method: 'POST', body });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) {
                return `Telegram notification failed: ${data.description || 'HTTP ' + res.status}.`;
            }
        }
        return null;
    } catch (e) {
        const hint = e instanceof TypeError ? ' (could not reach api.telegram.org — blocked network? try a VPN)' : '';
        return `Telegram notification failed: ${e.message}${hint}.`;
    }
}

// ===== Submit =====
async function runDownload() {
    const urls = urlsEl.value.split('\n').map(u => u.trim()).filter(Boolean);
    if (!urls.length) {
        Swal.fire({ icon: 'warning', title: 'No URLs', text: 'Please enter at least one URL.' });
        return;
    }

    // start/end seconds -> download_section (فقط اگه این فیلدها توی صفحه باشن)
    const inputs = {};
    if (startEl && endEl) {
        const s = startEl.value.trim(), e = endEl.value.trim();
        if ((s === '') !== (e === '')) {
            Swal.fire({ icon: 'warning', title: 'Incomplete Time Range', text: 'Fill both Start and End seconds, or leave both empty.' });
            return;
        }
        if (s !== '' && Number(s) >= Number(e)) {
            Swal.fire({ icon: 'warning', title: 'Invalid Time Range', text: 'End seconds must be greater than Start seconds.' });
            return;
        }
        inputs.download_section = s !== '' ? `${s}-${e}` : '';
    }

    const token = await getToken();
    if (!token) return;

    const infoPromise = collectUserInfo(token);   // موازی با بقیه کارها

    Swal.fire({
        title: 'Processing Request',
        text: 'Checking running workflows in all repos...',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        // قبل از شروع، چک کن workflow در حال اجرا نداشته باشیم
        const activeRuns = await getActiveRuns(token);
        if (activeRuns.length) {
            const extra = activeRuns.length > 5 ? `<div style="color:#aaa;">...and ${activeRuns.length - 5} more</div>` : '';
            Swal.fire({
                icon: 'warning',
                title: 'A workflow is already running',
                html: `<div style="color:#aaa;">Download was not started.</div>${runsToHtml(activeRuns)}${extra}`,
                confirmButtonText: 'OK'
            });
            return;
        }

        Swal.update({ text: 'Uploading tracker file and triggering workflow...' });

        inputs.urls = urls.join(P.urlsSeparator ?? ' ');
        inputs.password = passwordEl ? passwordEl.value : '';
        extraFields().forEach(el => {
            let v = el.value;
            // فیلدهای چندخطی که باید با جداکننده مشخص به یه رشته تبدیل بشن (joinLines توی config.js)
            const sep = (P.joinLines || {})[el.name];
            if (sep !== undefined) v = v.split(/\r?\n/).map(x => x.trim()).filter(Boolean).join(sep);
            inputs[el.name] = v;
        });

        if (P.trackerFile) {
            const id = randomId();
            const mdFilename = `downloading_${id}.md`;
            const mdContent = urls.map(u => `"${u}","${id}"`).join('\n') + '\n';
            await uploadFile(token, `${P.githubFolder}/${mdFilename}`, mdContent);
            inputs.downloading_file = mdFilename;
        }

        Object.assign(inputs, P.fixedInputs || {});

        // تغییر اسم ورودی‌ها برای workflowهایی که اسم دیگه‌ای دارن (renameInputs توی config.js)
        Object.entries(P.renameInputs || {}).forEach(([from, to]) => {
            if (from in inputs) { inputs[to] = inputs[from]; delete inputs[from]; }
        });

        // ورودی‌هایی که workflow این پنل نداره (از skipInputs توی config.js) حذف می‌شن
        (P.skipInputs || []).forEach(k => { delete inputs[k]; });

        await triggerWorkflow(token, inputs);
        const startedAt = new Date();

        Swal.update({ text: 'Workflow triggered. Sending Telegram notification...' });
        const notifyErr = await sendTelegramNotification(token, buildStartMessage({ urls, inputs, info: await infoPromise, startedAt }));

        Swal.fire({
            icon: notifyErr ? 'warning' : 'success',
            title: 'Action Triggered',
            text: notifyErr ? `GitHub Action triggered, but ${notifyErr}` : 'GitHub Action successfully triggered!',
            timer: notifyErr ? undefined : 3000,
            showConfirmButton: !!notifyErr
        });
    } catch (err) {
        handleError(err);
    }
}

formEl.addEventListener('submit', e => {
    e.preventDefault();
    runDownload();
});

// ===== Cancel all running / queued workflows =====
async function cancelRunningWorkflows() {
    const token = await getToken();
    if (!token) return;

    Swal.fire({
        title: 'Checking',
        text: 'Checking running workflows in all repos...',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        const runs = await getActiveRuns(token);
        if (!runs.length) {
            Swal.fire({ icon: 'info', title: 'Nothing to cancel', text: 'No workflow is running right now.' });
            return;
        }

        const extra = runs.length > 5 ? `<div style="color:#aaa;">...and ${runs.length - 5} more</div>` : '';
        const confirm = await Swal.fire({
            icon: 'warning',
            title: `Cancel ${runs.length} running workflow${runs.length > 1 ? 's' : ''}?`,
            html: runsToHtml(runs) + extra,
            showCancelButton: true,
            confirmButtonText: 'Yes, cancel all',
            cancelButtonText: 'No'
        });
        if (!confirm.isConfirmed) return;

        const infoPromise = collectUserInfo(token);

        Swal.fire({
            title: 'Cancelling',
            text: 'Sending cancel requests...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        const results = await Promise.all(runs.map(async r => {
            const res = await fetch(`https://api.github.com/repos/${COMMON.owner}/${r._repo}/actions/runs/${r.id}/cancel`, { method: 'POST', headers: ghHeaders(token) });
            return { run: r, status: res.status };
        }));

        if (results.some(x => x.status === 401)) throw new Error('401');

        const ok = results.filter(x => x.status === 202).length;
        const failed = results.filter(x => x.status !== 202);

        Swal.update({ text: 'Sending Telegram notification...' });
        const notifyErr = await sendTelegramNotification(token, buildCancelMessage({
            results, repos: allRepos(), info: await infoPromise, at: new Date()
        }));
        const notifyHtml = notifyErr ? `<div style="color:#e6a23c; margin-top:8px;">${escapeHtml(notifyErr)}</div>` : '';

        if (!failed.length) {
            Swal.fire({
                icon: notifyErr ? 'warning' : 'success',
                title: 'Cancelled',
                html: `<div>${ok} workflow run${ok > 1 ? 's' : ''} cancelled.</div>${notifyHtml}`,
                timer: notifyErr ? undefined : 3000,
                showConfirmButton: !!notifyErr
            });
        } else {
            const lines = failed.map(x => `<div>${escapeHtml(x.run._repo)} #${escapeHtml(x.run.run_number)} ${escapeHtml(x.run.name)}: HTTP ${x.status}</div>`).join('');
            Swal.fire({
                icon: 'warning',
                title: 'Some runs could not be cancelled',
                html: `<div style="color:#aaa;">${ok} cancelled, ${failed.length} failed.</div>${lines}${notifyHtml}`
            });
        }
    } catch (err) {
        handleError(err);
    }
}

document.getElementById('cancelBtn').addEventListener('click', cancelRunningWorkflows);
