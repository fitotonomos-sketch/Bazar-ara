# راهنمای استقرار بازارآرا

این پروژه یک فرانت‌اند React (خروجی در `dist/`) و یک سرور Node.js/Express (خروجی در `dist-server/server.js`) دارد. بسته به نوع هاست، یکی از سه روش زیر را انتخاب کنید.

---

## ۱) هاست دایرکت‌ادمین / سی‌پنل با پشتیبانی Node.js (روش پیشنهادی)

بسیاری از هاست‌های ایرانی دایرکت‌ادمین گزینه «Setup Node.js App» (بر پایه Passenger) دارند. برای آن:

1. در رایانه خود (یا ترمینال هاست) وابستگی‌ها را نصب و پروژه را بسازید:
   ```bash
   npm install
   npm run build
   ```
2. همه فایل‌های پروژه را در مسیر برنامه (مثلاً `domains/example.ir/bazarara`) آپلود کنید؛ اگر `node_modules` را آپلود نکردید، در ترمینال هاست `npm install --omit=dev` را اجرا کنید. فایل‌های لازم: `package.json`، `bun.lock`، `app.js`، `dist/`، `dist-server/`، `public/`، `firebase-config.json`، `node_modules/`.
3. در دایرکت‌ادمین: **Setup Node.js App → Create Application**
   - Node.js version: 20 یا 22
   - Application root: مسیر برنامه (نمونه: `domains/example.ir/bazarara`)
   - Application URL: دامنه یا زیردامنه شما
   - Application startup file: `app.js`
4. در بخش Environment Variables همان صفحه این مقادیر را وارد کنید:
   ```
   NODE_ENV=production
   PORT=3000
   APP_URL=https://example.ir
   SESSION_SECRET=<یک رشته تصادفی طولانی>
   BACKEND_ADMIN_TOKEN=<یک توکن طولانی و امن>
   DATA_DIR=./data
   ```
   متغیرهای اختیاری (درگاه، پیامک، تلگرام، هوش مصنوعی) در `.env.example` آمده است.
5. دکمه Restart را بزنید و آدرس `/api/health` را باز کنید؛ باید `{"ok":true,...}` ببینید.
6. اگر هاست اجازه نوشتن در پوشه برنامه را نمی‌دهد، مسیر `DATA_DIR` را به پوشه‌ای با دسترسی نوشتن تنظیم کنید یا از PostgreSQL/Neon/Supabase استفاده کنید (`DB_DRIVER` و `DATABASE_URL`).

نکته: در این حالت فایل `.htaccess` لازم نیست؛ Passenger خودش درخواست‌ها را به Node می‌دهد.

---

## ۲) هاست اشتراکی فقط استاتیک (بدون Node.js)

اگر هاست فقط HTML/CSS/JS سرو می‌کند:

1. در `.env` مقدار `VITE_FIREBASE_ENABLED=true` را بگذارید (حالت پیش‌فرض) و بسازید:
   ```bash
   npm install
   npm run build
   ```
2. محتوای پوشه `dist/` را در `public_html` آپلود کنید. فایل `.htaccess` داخل `dist/` (کپی‌شده از `public/.htaccess`) مسیرهای SPA، کش، فشرده‌سازی و هدرهای امنیتی را تنظیم می‌کند. اگر هاست از `.htaccess` پشتیبانی نمی‌کند، مطمئن شوید همه مسیرها به `index.html` هدایت می‌شوند.
3. در این حالت سایت مستقیماً از Firebase می‌خواند و می‌نویسد. مسیرهای `/api/*` (هوش مصنوعی، پرداخت، پیامک، تلگرام، همگام‌سازی بک‌اند) در دسترس نیستند و دکمه‌های مربوطه خطا می‌دهند.
4. اگر می‌خواهید اتصال Firebase از ابتدا خاموش باشد، قبل از build مقدار `VITE_FIREBASE_ENABLED=false` را بگذارید؛ در این صورت فقط داده‌های نمونه نمایش داده می‌شود چون سروری برای خواندن دیتابیس مستقل وجود ندارد.

---

## ۳) VPS ایران / لیارا / ابرآروان / داکر

- داکر: `docker compose up -d --build` (PostgreSQL + اپلیکیشن روی پورت 3000).
- بدون داکر: `npm install && npm run build && npm start`.
- متغیرهای محیطی را از `.env.example` تنظیم کنید. برای PostgreSQL داخلی، `DB_DRIVER=postgres` و `DATABASE_URL` را بگذارید. اسکیمای آماده در `database/schema.sql` و `/api/backend/schema.sql` است.
- پروکسی معکوس (Nginx/Apache) باید `X-Forwarded-For` و `X-Forwarded-Proto` را ارسال کند.

---

## گام‌های بعد از استقرار

1. وارد `/sistanwolf` شوید (با حساب مدیر اصلی فایربیس).
2. تب **بک‌اند و همگام‌سازی**:
   - برای Production، پیش از استقرار مقدار محرمانه `BACKEND_ADMIN_TOKEN` را در تنظیمات هاست ثبت کنید و با همان توکن وارد شوید. مسیر Claim بدون این توکن در محیط Production عمداً بسته است.
   - دکمه «ارسال و همگام‌سازی داده‌ها» را بزنید تا داده‌ها در دیتابیس مستقل ذخیره شوند.
   - برای اجرای سایت بدون فایربیس، دکمه «غیرفعال کردن اتصال فایربیس» را بزنید.
3. تب **هوش مصنوعی**: کلید API سرویس دلخواه (Gemini، OpenAI، OpenRouter، DeepSeek و هر API سازگار با OpenAI) را وارد و ذخیره کنید، سپس «تست اتصال» را بزنید.
4. در کنسول فایربیس، فایل `firestore.rules` را در بخش Rules منتشر کنید.
5. در `firebase-config.json` مقادیر پروژه فایربیس خودتان را قرار دهید (یا پروژه فعلی را نگه دارید).
6. دامنه را با HTTPS راه‌اندازی کنید (Let's Encrypt در دایرکت‌ادمین/سی‌پنل موجود است).

## فعال‌سازی مجدد فایربیس

اگر فایربیس را غیرفعال کردید و بعداً خواستید برگردانید:

- ساده‌ترین راه: صفحه `/sistanwolf` را باز کنید؛ فرم «فعال‌سازی فایربیس» با نشست معتبر مدیریت بک‌اند نمایش داده می‌شود.
- یا در متغیرهای محیطی سرور `FIREBASE_ENABLED=true` را بگذارید و برنامه را ری‌استارت کنید. این متغیر همیشه بر تنظیمات پنل اولویت دارد.

---

## ۴) Render Static Frontend + Dynamic API (دو سرویس مستقل)

فایل `render-static.yaml` یک Blueprint جایگزین است که رابط کاربری را روی Render Static Site و API/منطق سرور را روی Render Web Service مستقر می‌کند. در این روش:

1. Blueprint فایل `render-static.yaml` را در Render انتخاب و هر دو سرویس را بسازید.
2. در سرویس `bazarara-api` حتماً یکی از `DATABASE_URL` یا `NEON_DATABASE_URL` را به PostgreSQL پایدار متصل کنید. در صورت استفاده از Supabase REST، مقدارهای `SUPABASE_URL` و `SUPABASE_SERVICE_ROLE_KEY` را نیز تنظیم کنید.
3. مقدارهای `BACKEND_ADMIN_TOKEN` و `SESSION_SECRET` را به‌صورت دو مقدار تصادفی و مستقل تنظیم کنید.
4. اگر دامنه Frontend تغییر کرد، همان Origin را در `FRONTEND_ORIGINS` سرویس API وارد کنید و `APP_URL` را نیز به دامنه Frontend تغییر دهید.
5. `VITE_API_BASE_URL` در سرویس Frontend باید Origin سرویس API باشد؛ این متغیر در زمان Build داخل خروجی قرار می‌گیرد.
6. در این معماری Firebase باید فعلاً فعال بماند؛ چون ورود مشتریان/فروشندگان و بخشی از عملیات خصوصی پنل‌ها هنوز مستقیماً به Firebase Auth و Firestore وابسته است. API مستقل برای کاتالوگ عمومی و سرویس‌های سمت سرور استفاده می‌شود.

**مهم:** استقرار Frontend به‌صورت Static به معنای استاتیک بودن داده‌ها نیست؛ اطلاعات عمومی می‌تواند از API و دیتابیس زنده دریافت شود. با این حال، این نسخه هنوز مهاجرت کامل احراز هویت و تمام عملیات خصوصی به بک‌اند مستقل را انجام نداده است.

## ۵) تنظیم SEO و Google Search Console

- متغیر `APP_URL` را روی URL نهایی و HTTPS دامنهٔ اصلی تنظیم کنید؛ این مقدار برای canonical، `robots.txt` و `sitemap.xml` استفاده می‌شود.
- برای HTML سمت سرور و خروجی‌های داینامیک `robots.txt`، `sitemap.xml`، `llms.txt` و `llms-full.txt`، درخواست‌های دامنهٔ اصلی باید به سرویس Node/Express برسند. به همین دلیل `render.yaml` یا هاست Node تک‌سرویسی مسیر ساده‌تر است.
- در استقرار Static + API، فقط `VITE_API_BASE_URL` کافی نیست؛ برای همان دامنهٔ اصلی باید Reverse Proxy مسیرهای SEO و صفحات را به API/Node هدایت کند.
- پس از ورود به پنل اصلی، تب «بک‌اند و همگام‌سازی» را اجرا کنید تا محصولات منتشرشده، تنظیمات و کمپین‌ها در دیتابیس عمومی مستقل همگام شوند.
- برای URL-prefix property گوگل، محتوای meta verification را در تنظیمات SEO پنل وارد کنید. برای Domain property، رکورد TXT را در DNS ثبت کنید. سپس `https://دامنه/sitemap.xml` را در Search Console ثبت کنید.

## ۶) الزام دیتابیس پایدار در Production

در محیط `NODE_ENV=production` ذخیره‌سازی محلی JSON به‌صورت پیش‌فرض مسدود است تا اطلاعات بازارگاه روی فایل‌سیستم موقتی سرویس‌هایی مثل Render Free گم نشود. یک PostgreSQL پایدار (ترجیحاً Neon یا Supabase) تنظیم کنید. فقط در صورتی که هاست واقعاً دیسک پایدار متصل و پشتیبان‌گیری‌شده دارد، می‌توانید آگاهانه `ALLOW_HOST_JSON_IN_PRODUCTION=true` قرار دهید.

`SESSION_SECRET` باید ثابت بماند؛ تغییر آن نشست‌های مدیریتی قبلی را باطل می‌کند.

## ۷) محدودیت‌های شناخته‌شده پیش از فروش واقعی

- اتصال درگاه هنوز تأیید سمت سرور و ثبت قطعی نتیجه پرداخت را پیاده‌سازی نکرده است؛ حالت Live زرین‌پال را تا تکمیل مسیر Verify فعال نکنید.
- APIهای ارسال پیامک و تلگرام هنوز نیازمند احراز هویت و محدودسازی مقصد/رویداد در سمت سرور هستند؛ Rate Limit فعلی به‌تنهایی کنترل سوءاستفاده در مقیاس Production نیست.
- خاموش کردن Firebase هنوز ورود مشتریان و فروشندگان و عملیات خصوصی پنل‌ها را غیرفعال می‌کند.

---

## ۸) استقرار روی هاست و سرور پارس وی دی اس (ParsVDS)

تنظیمات فعلی **Render** (`render.yaml` و `render-static.yaml`) بدون تغییر باقی مانده و هم‌زمان می‌توانید پروژه را روی سرویس‌های **پارس وی دی اس** نیز اجرا کنید.

### الف) سرور مجازی لینوکس پارس وی دی اس (Ubuntu + PM2 + Nginx)
1. Node.js نسخه 20 یا 22 و PM2 را نصب کنید:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs nginx
   sudo npm install -g pm2
   ```
2. پروژه را کلون یا آپلود کرده، بسازید و با `ecosystem.config.cjs` اجرا کنید:
   ```bash
   npm install
   npm run build
   pm2 start ecosystem.config.cjs
   pm2 save
   pm2 startup
   ```
3. متغیرهای محیطی زیر را در فایل `.env` یا بخش `env` فایل `ecosystem.config.cjs` تنظیم کنید:
   ```env
   NODE_ENV=production
   PORT=3000
   APP_URL=https://yourdomain.ir
   FRONTEND_ORIGINS=https://yourdomain.ir
   SESSION_SECRET=<رشته تصادفی طولانی>
   BACKEND_ADMIN_TOKEN=<توکن امن مدیریتی>
   GEMINI_API_KEY=<کلید جمنای در صورت استفاده از AI>
   ```
   اگر روی سرور دیتابیس PostgreSQL دارید `DB_DRIVER=postgres` و `DATABASE_URL` را تنظیم کنید؛ در غیر این صورت برای دیسک پایدار VPS می‌توانید آگاهانه `ALLOW_HOST_JSON_IN_PRODUCTION=true` و `DATA_DIR=./data` قرار دهید.
4. پیکربندی Nginx (Reverse Proxy به پورت `3000`):
   ```nginx
   server {
     server_name yourdomain.ir www.yourdomain.ir;
     client_max_body_size 15M;

     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection 'upgrade';
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```
   سپس با Certbot گواهی HTTPS رایگان (Let's Encrypt) فعال کنید:
   ```bash
   sudo certbot --nginx -d yourdomain.ir -d www.yourdomain.ir
   ```

### ب) هاست Node.js دایرکت‌ادمین / سی‌پنل پارس وی دی اس
- از فایل آماده `app.js` به‌عنوان **Application startup file** استفاده کنید (جزئیات کامل در بخش ۱ همین راهنما).
- پس از ساخت پروژه (`npm run build`) پوشه‌های `dist/`، `dist-server/`، `public/`، `package.json`، `app.js` و `firebase-config.json` را آپلود و برنامه را Restart کنید.

### پ) نکته مهم فایربیس و استخراج محصول از دیجیکالا
- دامنه نهایی سرور پارس وی دی اس را در کنسول Firebase بخش **Authentication → Settings → Authorized domains** اضافه کنید تا ورود کاربران روی دامنه جدید فعال شود.
- قابلیت **دریافت خودکار محصول از دیجیکالا** نیاز به دسترسی خروجی HTTPS سرور به `api.digikala.com` دارد؛ در سرورهای پارس وی دی اس ایران معمولاً با سرعت و پایداری بالایی کار می‌کند.
- فایل‌های `render.yaml` و `render-static.yaml` کاملاً دست‌نخورده مانده‌اند تا استقرار فعلی روی `bazar-ara.onrender.com` بدون هیچ مشکلی ادامه یابد.

