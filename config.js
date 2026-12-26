// نسخه app.js: هر بار app.js رو عوض کردی این عدد رو بالا ببر (فقط همین‌جا، به HTMLها دست نزن)
const APP_VERSION = 12;

// ======================= تنظیمات مشترک بین همه پنل‌ها =======================
// (توکن اینجا نیست! توکن فقط توی مرورگر خودت ذخیره می‌شه)
const COMMON = {
    owner: "Parsaprsal",
    branch: "main",
    baleUserId: "1456060418",
    // صف درخواست‌ها وقتی ورکفلویی در حال اجراست
    queue: {
        repo: "telegram-downloader",
        path: "dl-queue.json",
        branch: ""        // خالی = COMMON.branch
    },
    // اعلان تلگرام برای هر شروع/لغو عملیات (با Bot API).
    // توکن بات و chat_id از یه فایل JSON توی یه ریپوی پرایوت خونده می‌شن، با همون توکن گیتهاب کاربر:
    //   { "bot_token": "123456789:AAF...", "chat_id": -1004486372220 }
    notify: {
        enabled: true,
        repo: "telegram-downloader",   // ← اسم ریپوی پرایوتی که فایل توش هست
        path: "telegram.json",       // ← مسیر فایل توی اون ریپو
        branch: "",                  // خالی = برنچ پیش‌فرض ریپو
        includeIp: true,             // IP کاربر توی پیام (از ipify / ipapi.co گرفته می‌شه)
        includePassword: false       // false = توی پیام فقط «🔒 رمز دارد» میاد، نه خود رمز
    }
};
// چک «در حال اجرا» و دکمه Cancel روی همه ریپوهای تعریف‌شده توی PANELS (پایین) و همه workflowهاشون کار می‌کنه.

// ======================= تنظیمات هر پنل =======================
// اسم هر پنل باید با data-panel توی <body> فایل HTML اون پنل یکی باشه
const PANELS = {
    // ---- صفحه اصلی (index.html) ----
    index: {
        label: "Main",
        repo: "telegram-downloader",
        workflow: "instabot.yml"
    },
    // ---- پنل گوگل درایو (gd.html) ----
    gd: {
        label: "Google Drive",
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
        label: "YouTube",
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
        label: "Telegram",
        repo: "telegram-downloader",
        workflow: "send-to-telegram.yml",
        githubFolder: "downloadings",
        trackerFile: false,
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
        label: "Torrent",
        repo: "torrent-downloader",
        workflow: "torrent-downloader.yml",
        githubFolder: "downloadings",
        trackerFile: false,
        skipInputs: [],
        renameInputs: { files: "file_filter" },   // فیلد Files صفحه = ورودی file_filter توی workflow
        joinLines: { files: ",,," },                // هر خط فیلد Files با کاما به هم وصل می‌شه
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل لینک مستقیم (url.html) ---- workflow این پنل ورودی‌های bale/github نداره
    url: {
        label: "Direct URL",
        repo: "telegram-downloader",
        workflow: "direct-downloader.yml",
        githubFolder: "downloadings",
        trackerFile: false,
        skipInputs: [],
        renameInputs: {},
        urlsSeparator: " ",
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل MySite (ph.html) ----
    ph: {
        label: "MySite",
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
