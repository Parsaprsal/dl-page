// لودر مشترک: config.js از ریپوی پرایوت خونده می‌شه، بعد app.js لود می‌شه
(function () {
    const CONFIG_URL = 'https://api.github.com/repos/Parsaprsal/telegram-downloader/contents/config.js?ref=main';
    const LS_TOKEN = 'gh_token';   // همون کلیدی که app.js استفاده می‌کنه

    function showError(msg) {
        document.body.insertAdjacentText('afterbegin', msg);
    }

    async function askToken(message) {
        const result = await Swal.fire({
            title: 'GitHub Token',
            text: message,
            input: 'password',
            inputPlaceholder: 'github_pat_...',
            confirmButtonText: 'Save',
            allowOutsideClick: false,
            inputValidator: v => (!v.trim() ? 'Token is required' : undefined)
        });
        if (!result.value) return null;
        const token = result.value.trim();
        localStorage.setItem(LS_TOKEN, token);
        return token;
    }

    async function fetchConfig() {
        let token = localStorage.getItem(LS_TOKEN)
            || await askToken('Enter your Personal Access Token (stored only in this browser).');

        while (token) {
            const res = await fetch(`${CONFIG_URL}&_=${Date.now()}`, {
                headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github.raw+json' },
                cache: 'no-store'
            });
            if (res.ok) return res.text();
            if (res.status === 401) {
                localStorage.removeItem(LS_TOKEN);
                token = await askToken('Token rejected by GitHub. Enter a new one.');
            } else if (res.status === 403 || res.status === 404) {
                token = await askToken(`Cannot read config.js (HTTP ${res.status}). Use a token with access to telegram-downloader.`);
            } else {
                throw new Error('HTTP ' + res.status);
            }
        }
        throw new Error('no token');
    }

    fetchConfig().then(code => {
        const config = document.createElement('script');
        config.textContent = code;
        document.body.appendChild(config);

        const app = document.createElement('script');
        app.src = 'app.js?v=' + APP_VERSION;
        app.onerror = () => showError('Failed to load app.js');
        // بعضی صفحه‌ها بعد از لود app.js کار اضافه دارن
        app.onload = () => {
            if (typeof onPanelReady === 'function') onPanelReady();   // index.html
            else if (typeof loadQueue === 'function') loadQueue();    // queue.html
        };
        document.body.appendChild(app);
    }).catch(err => showError('Failed to load config.js: ' + err.message));
})();
