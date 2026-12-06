// ===== Elements =====
const formEl = document.getElementById('downloadForm');
const urlsEl = formEl.querySelector('textarea[name="urls"]');
const passwordEl = formEl.querySelector('input[name="password"]');
const saveToBaleEl = document.getElementById('saveToBale');
const saveToGithubEl = document.getElementById('saveToGithub');
const downloadBtnEl = document.getElementById('downloadBtn');
const githubPageBtnEl = document.getElementById('githubPageBtn');

const LS_TOKEN = 'gh_token';
const LS_STATE = 'panel_state';

githubPageBtnEl.href = `https://github.com/${CONFIG.owner}/${CONFIG.repo}/`;

// ===== Remember last urls + toggles (replaces download.json) =====
function loadState() {
    try {
        const st = JSON.parse(localStorage.getItem(LS_STATE) || '{}');
        urlsEl.value = st.urls || '';
        saveToBaleEl.checked = !!st.send_to_bale;
        saveToGithubEl.checked = !!st.save_to_github;
    } catch (e) { }
}

function saveState() {
    try {
        localStorage.setItem(LS_STATE, JSON.stringify({
            urls: urlsEl.value,
            send_to_bale: saveToBaleEl.checked,
            save_to_github: saveToGithubEl.checked
        }));
    } catch (e) { }
}

// ===== Require at least one destination (Bale/Github) before allowing Download =====
function hasDestinationSelected() {
    return saveToBaleEl.checked || saveToGithubEl.checked;
}

function updateDownloadButtonState() {
    downloadBtnEl.disabled = !hasDestinationSelected();
}

saveToBaleEl.addEventListener('change', () => { updateDownloadButtonState(); saveState(); });
saveToGithubEl.addEventListener('change', () => { updateDownloadButtonState(); saveState(); });
urlsEl.addEventListener('input', saveState);

loadState();
updateDownloadButtonState();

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

// ===== Submit =====
async function runDownload() {
    if (!hasDestinationSelected()) {
        Swal.fire({
            icon: 'warning',
            title: 'Select a Destination',
            text: 'Please enable at least one of "Save to Bale" or "Save to Github" before downloading.'
        });
        return;
    }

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
        text: 'Uploading tracker file and triggering workflow...',
        allowOutsideClick: false,
        didOpen: () => { Swal.showLoading(); }
    });

    try {
        const id = randomId();
        const mdFilename = `downloading_${id}.md`;
        const mdContent = urls.map(u => `"${u}","${id}"`).join('\n') + '\n';

        await uploadFile(token, `${CONFIG.githubFolder}/${mdFilename}`, mdContent);

        await triggerWorkflow(token, {
            urls: urls.join(' '),
            password: password,
            downloading_file: mdFilename,
            send_to_bale: saveToBaleEl.checked ? 'true' : 'false',
            save_to_github: saveToGithubEl.checked ? 'true' : 'false',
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
        if (err.message === '401') {
            localStorage.removeItem(LS_TOKEN);
            Swal.fire({ icon: 'error', title: 'Invalid Token', text: 'Token rejected by GitHub. Try again with a new token.' });
        } else {
            Swal.fire({ icon: 'error', title: 'Error', text: err.message });
        }
    }
}

formEl.addEventListener('submit', e => {
    e.preventDefault();
    runDownload();
});
