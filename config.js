const APP_VERSION = 3;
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

    // ---- پنل گوگل درایو (index.html) ----
    gd: {
        repo: "gd-downloader",
        workflow: "gdrive-downloader.yml",
        githubFolder: "downloadings",   // پوشه‌ای که فایل downloading_xxxx.md توش ساخته می‌شه
        trackerFile: true,              // false = فایل md ساخته نشه و ورودی downloading_file هم فرستاده نشه
        // ورودی‌های ثابتی که همیشه به workflow فرستاده می‌شن (هر کدوم که workflow نداره پاکش کن)
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    },

    // ---- پنل یوتیوب (youtube.html) ---- ریپو و اسم workflow رو خودت پر کن
    yt: {
        repo: "youtube-downloader",
        workflow: "aa.yml",
        githubFolder: "downloadings",
        trackerFile: true,
        fixedInputs: {
            send_to_bale: "true",
            save_to_github: "false",
            bale_user_id: COMMON.baleUserId
        }
    }
};
