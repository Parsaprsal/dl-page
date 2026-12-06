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

        Swal.fire({
            icon: 'success',
            title: 'Action Triggered',
            text: 'GitHub Action successfully triggered!',
            timer: 3000,
            showConfirmButton: false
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

        if (!failed.length) {
            Swal.fire({
                icon: 'success',
                title: 'Cancelled',
                text: `${ok} workflow run${ok > 1 ? 's' : ''} cancelled.`,
                timer: 3000,
                showConfirmButton: false
            });
        } else {
            const lines = failed.map(x => `<div>${escapeHtml(x.run._repo)} #${escapeHtml(x.run.run_number)} ${escapeHtml(x.run.name)}: HTTP ${x.status}</div>`).join('');
            Swal.fire({
                icon: 'warning',
                title: 'Some runs could not be cancelled',
                html: `<div style="color:#aaa;">${ok} cancelled, ${failed.length} failed.</div>${lines}`
            });
        }
    } catch (err) {
        handleError(err);
    }
}

document.getElementById('cancelBtn').addEventListener('click', cancelRunningWorkflows);
