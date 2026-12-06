// ===== Elements =====
const formEl = document.getElementById('downloadForm');
const urlsEl = formEl.querySelector('textarea[name="urls"]');
const passwordEl = formEl.querySelector('input[name="password"]');
const githubPageBtnEl = document.getElementById('githubPageBtn');

const LS_TOKEN = 'gh_token';
const LS_STATE = 'panel_state';

githubPageBtnEl.href = `https://github.com/${CONFIG.owner}/${CONFIG.repo}/`;

// ===== Remember last urls (replaces download.json) =====
function loadState() {
    try {
        const st = JSON.parse(localStorage.getItem(LS_STATE) || '{}');
        urlsEl.value = st.urls || '';
    } catch (e) { }
}

function saveState() {
    try {
        localStorage.setItem(LS_STATE, JSON.stringify({ urls: urlsEl.value }));
    } catch (e) { }
}

urlsEl.addEventListener('input', saveState);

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
    const url = `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/${path}`;

    // اگه فایل از قبل وجود داشته باشه sha لازمه
    let sha = null;
    const getRes = await fetch(`${url}?ref=${CONFIG.branch}&_=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
    if (getRes.status === 200) sha = (await getRes.json()).sha;
    else if (getRes.status === 401) throw new Error('401');

    const body = { message: `Upload ${path}`, content: toBase64(content), branch: CONFIG.branch };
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
    const url = `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/actions/workflows/${CONFIG.workflow}/dispatches`;
    const res = await fetch(url, {
        method: 'POST',
        headers: ghHeaders(token),
        body: JSON.stringify({ ref: CONFIG.branch, inputs })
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

async function getActiveRuns(token) {
    const base = CONFIG.checkAllWorkflows
        ? `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/actions/runs`
        : `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/actions/workflows/${CONFIG.workflow}/runs`;

    const statuses = ['in_progress', 'queued'];
    const results = await Promise.all(statuses.map(async st => {
        const res = await fetch(`${base}?status=${st}&per_page=10&_=${Date.now()}`, { headers: ghHeaders(token), cache: 'no-store' });
        if (res.status === 401) throw new Error('401');
        if (!res.ok) throw new Error(`Could not check running workflows (${res.status}): ${await res.text()}`);
        return (await res.json()).workflow_runs || [];
    }));
    return results.flat();
}

function runsToHtml(runs) {
    return runs.slice(0, 5).map(r => `
        <div style="text-align:left; margin:10px 0; padding:10px; border:1px solid #333; border-radius:8px; background:#121212; font-size:14px;">
            <div><b>${escapeHtml(r.display_title || r.name)}</b> <span style="color:#777;">#${escapeHtml(r.run_number)}</span></div>
            <div>Workflow: ${escapeHtml(r.name)}</div>
            <div>Status: <b>${escapeHtml(r.status)}</b></div>
            <div>Triggered by: ${escapeHtml(r.triggering_actor?.login || r.actor?.login || '-')} (${escapeHtml(r.event)})</div>
            <div>Started: ${escapeHtml(r.run_started_at ? new Date(r.run_started_at).toLocaleString() : '-')}</div>
            <div>Running for: ${escapeHtml(formatElapsed(r.run_started_at || r.created_at))}</div>
            <div><a href="${escapeHtml(r.html_url)}" target="_blank" style="color:#21a363;">Open run on GitHub</a></div>
        </div>`).join('');
}

// ===== Submit =====
async function runDownload() {
    const urls = urlsEl.value.split('\n').map(u => u.trim()).filter(Boolean);
    if (!urls.length) {
        Swal.fire({ icon: 'warning', title: 'No URLs', text: 'Please enter at least one URL.' });
        return;
    }
    const password = passwordEl.value;

    let token = await getToken();
    if (!token) return;

    Swal.fire({
        title: 'Processing Request',
        text: 'Checking running workflows...',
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

        const id = randomId();
        const mdFilename = `downloading_${id}.md`;
        const mdContent = urls.map(u => `"${u}","${id}"`).join('\n') + '\n';

        await uploadFile(token, `${CONFIG.githubFolder}/${mdFilename}`, mdContent);

        await triggerWorkflow(token, {
            urls: urls.join(' '),
            password: password,
            downloading_file: mdFilename,
            send_to_bale: 'true',
            save_to_github: 'false',
            bale_user_id: CONFIG.baleUserId
        });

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

function handleError(err) {
    if (err.message === '401') {
        localStorage.removeItem(LS_TOKEN);
        Swal.fire({ icon: 'error', title: 'Invalid Token', text: 'Token rejected by GitHub. Try again with a new token.' });
    } else {
        Swal.fire({ icon: 'error', title: 'Error', text: err.message });
    }
}

// ===== Cancel all running / queued workflows =====
async function cancelRunningWorkflows() {
    const token = await getToken();
    if (!token) return;

    Swal.fire({
        title: 'Checking',
        text: 'Checking running workflows...',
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
            const res = await fetch(
                `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/actions/runs/${r.id}/cancel`,
                { method: 'POST', headers: ghHeaders(token) }
            );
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
            const lines = failed.map(x => `<div>#${escapeHtml(x.run.run_number)} ${escapeHtml(x.run.name)}: HTTP ${x.status}</div>`).join('');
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

formEl.addEventListener('submit', e => {
    e.preventDefault();
    runDownload();
});
