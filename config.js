// نسخه app.js: هر بار app.js رو عوض کردی این عدد رو بالا ببر (فقط همین‌جا، به HTMLها دست نزن)
const APP_VERSION = 6;

// ======================= تنظیمات مشترک بین همه پنل‌ها =======================
// (توکن اینجا نیست! توکن فقط توی مرورگر خودت ذخیره می‌شه)
const COMMON = {
    owner: "Parsaprsal",
    branch: "main",
    baleUserId: "1456060418",
    checkAllWorkflows: false   // true = اگه هر workflow ای توی ریپوی اون پنل در حال اجرا بود، جلوی شروع رو بگیر
};

// ======================= تنظیمات هر پنل =======================
// اسم هر پنل باید با data-panel توی <body> فایل HTML اون پنل یکی باشه
const PANELS = {

    // ---- پنل گوگل درایو (gd.html) ----
    gd: {
        repo: "gd-downloader",
        workflow: "gdrive-downloader.yml",
        githubFolder: "downloadings",   // پوشه‌ای که فایل downloading_xxxx.md توش ساخته می‌شه
        trackerFile: true,              // false = فایل md ساخته نشه و ورودی downloading_file هم فرستاده نشه
        skipInputs: [],                 // اسم ورودی‌هایی که workflow نداره و نباید فرستاده بشن
        renameInputs: {},               // تغییر اسم ورودی، مثلاً { urls: "video_urls" }
        urlsSeparator: " ",             // جداکننده لینک‌ها توی ورودی (مثلاً " " یا "\n" یا ",")
        joinLines: {},                  // فیلدهای چندخطی که با جداکننده به یه رشته تبدیل بشن، مثلاً { files: "," }
        // ورودی‌های ثابتی که همیشه به workflow فرستاده می‌شن (هر کدوم که workflow نداره پاکش کن)
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل یوتیوب (youtube.html) ----
    yt: {
        repo: "youtube-downloader",
        workflow: "aa.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        skipInputs: [],
        renameInputs: { urls: "video_urls" },   // workflow یوتیوب اسم ورودی لینک‌ها رو video_urls گذاشته
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل تلگرام (tg.html) ---- اسم فایل workflow رو چک کن
    tg: {
        repo: "telegram-downloader",
        workflow: "telegram-downloader.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        skipInputs: [],
        renameInputs: {},
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل تورنت (tor.html) ---- اسم فایل workflow رو چک کن
    tor: {
        repo: "torrent-downloader",
        workflow: "torrent-downloader.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        skipInputs: [],
        renameInputs: { files: "file_filter" },   // فیلد Files صفحه = ورودی file_filter توی workflow
        joinLines: { files: "," },                // هر خط فیلد Files با کاما به هم وصل می‌شه
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل لینک مستقیم (url.html) ---- workflow این پنل ورودی‌های bale/github نداره
    url: {
        repo: "telegram-downloader",
        workflow: "main-a.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        skipInputs: [],
        renameInputs: {},
        urlsSeparator: " ",
        fixedInputs: {}
    },

    // ---- پنل MySite (ph.html) ----
    ph: {
        repo: "lamama",
        workflow: "downloader.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        skipInputs: [],
        renameInputs: {},
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    }
};
