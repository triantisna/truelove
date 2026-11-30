# TRUELOVE Platform — Project Context & Engineering Rules

## 1. Project Overview
**TRUELOVE** (`truelove-platform`) adalah platform generator hadiah digital romantis interaktif berbasis link (`/{slug}`). Pelanggan memilih kategori momen, mengeksplorasi demo template, lalu memesan via form landing page yang terhubung ke WhatsApp admin; admin kemudian membuat, mengelola, menerbitkan website personal pelanggan, dan memantau pesanan serta respons interaktif penerima dari dashboard `/admin`.

## 2. Tech Stack & Runtime
- **Framework**: Next.js `15.5` (App Router), React `19.1`, TypeScript `5.8` (`strict: true`, path alias `@/*`).
- **Database & ORM**: Prisma `7` (`@prisma/client` + `@prisma/adapter-pg` + `pg`) dengan output client di `generated/prisma/client`. Host database: Supabase PostgreSQL (`DATABASE_URL` untuk transaction pooler runtime, `DIRECT_URL` untuk migrasi & seed CLI di `prisma.config.ts`).
- **Authentication**: NextAuth `v5 beta` (`next-auth@^5.0.0-beta.32`, `@auth/prisma-adapter`) dengan strategi sesi `jwt` dan provider `Credentials`.
- **Media Storage**: Cloudinary (`cloudinary` v2) untuk upload foto (direct signed upload via `/api/upload/signature`) dan musik latar (`/api/music`).
- **Validation & UI**: Zod `v4`, Framer Motion `12`, `canvas-confetti`, `qrcode.react`.
- **Styling**: Custom CSS (`app/globals.css`, `app/landing.css`, inline styles / scoped `<style>`). **Proyek ini TIDAK menggunakan Tailwind CSS.**

## 3. Main Directory Structure
- `app/` — App Router pages & API route handlers:
  - `app/page.tsx` — Landing page, katalog paket, dan form pemesanan WhatsApp.
  - `app/explore/[category]/page.tsx` — Eksplorasi desain per kategori dengan iframe demo + modal daftar field yang bisa di-custom.
  - `app/demo/[templateId]/page.tsx` — Renderer demo template menggunakan `mockData`.
  - `app/[slug]/page.tsx` — Halaman publik hadiah pelanggan (dengan dynamic Open Graph metadata).
  - `app/admin/login/page.tsx` — Halaman login admin.
  - `app/admin/(dashboard)/*` — Dashboard admin: overview (`/`), CRUD websites (`/websites`, `/websites/create`, `/websites/[id]/edit`), orders (`/orders`, `/orders/create`), dan music library (`/music`).
  - `app/api/*` — REST API endpoints: `auth/[...nextauth]`, `websites`, `websites/[id]`, `websites/[id]/response`, `orders`, `orders/[id]`, `music`, `upload/signature`, `health`, `health/database`.
- `components/`
  - `components/templates/<category>/<template>/` — 47 template aktif di 7 kategori (`anniversary`, `apology`, `birthday`, `date-invitation`, `love-letter`, `our-story`, `proposal`). Tiap template berisi `index.tsx`, `config.ts`, dan `schema.json`.
  - `components/admin/` — Komponen form & aksi dashboard (`CreateWebsiteForm`, `EditWebsiteForm`, `MediaUploader`, `MusicPicker`, `TemplatePicker`, `PackagePicker`, `ManualOrderForm`, `OrderActions`, `QRModalAction`, `DeleteWebsiteAction`, `LogoutButton`).
  - `components/motion/` — Primitif animasi reusable (`Reveal`, `TiltCard`, `FloatingHearts`, `GlowOrbs`, `Pressable`, `FloatingMusicPlayer`).
- `config/` — Registrasi statis `categories.ts`, `packages.ts`, `templates.ts`.
- `lib/` — Prisma singleton (`prisma.ts`), guard admin (`admin-auth.ts`), izin paket (`package-permissions.ts`), website CRUD + media rehydration (`websites.ts`), renderer registry (`website-renderer.tsx`), Zod schema (`validation.ts`), Cloudinary (`cloudinary.ts`, `upload.ts`), receiver response helper (`website-response.ts`), env & health (`env.ts`, `db-health.ts`), fallback mock (`mock-data.ts`).
- `prisma/` — `schema.prisma`, `migrations/`, dan `seed.ts`.
- `types/` — Definisi TypeScript (`website.ts`, `template.ts`, `package.ts`, `css.d.ts`).

## 4. Architectural Rules & Invariants
1. **Prisma adalah satu-satunya Data Access Layer**: Supabase hanya berfungsi sebagai PostgreSQL hosting. Jangan gunakan Supabase JS client untuk query tabel bisnis (`templates`, `packages`, `websites`, `website_media`, `music`, `orders`, `users`).
2. **Kontrak Registrasi Template (Wajib Sinkron)**:
   - Setiap template baru harus memiliki `index.tsx`, `config.ts`, dan `schema.json` di `components/templates/<category>/<folder>/`.
   - ID template harus terdaftar identik di **dua tempat**: `config/templates.ts` dan `rendererMap` di `lib/website-renderer.tsx`.
   - Setelah menambah/mengubah template atau paket di `config/`, jalankan `npm run db:seed` agar tabel `templates` dan `packages` di PostgreSQL tetap sinkron (karena `createWebsite` & `updateWebsite` mencari relasi via `key`).
3. **Konvensi Dynamic Content (`Website.content`)**:
   - Semua field template terbaru menggunakan `camelCase` (`senderName`, `receiverName`, `heroTitle`, `mainMessage`, `backgroundMusic`, dll.). Hindari menambah key `snake_case` baru.
   - Tipe field yang didukung `schema.json`: `'text' | 'textarea' | 'date' | 'media' | 'music'`.
   - Respons interaktif penerima (mis. RSVP date, jawaban proposal/apology) disimpan lewat `saveWebsiteResponse()` ke `POST /api/websites/[id]/response` (otomatis dilewati untuk ID `demo*`/`preview*`/`mock*` atau status non-`PUBLISHED`).
4. **Animasi & Aksesibilitas**:
   - Gunakan primitif di `components/motion/` dan pertahankan dukungan `prefers-reduced-motion` di `app/globals.css`.
5. **Konfigurasi Environment**:
   - Jangan pernah hardcode domain produksi (`truelove-kappa.vercel.app`) atau nomor WhatsApp admin di komponen/route baru — selalu baca dari `lib/env.ts` (`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_WHATSAPP_NUMBER`) dan samakan env Cloudinary (`CLOUDINARY_CLOUD_NAME` vs `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`).

## 5. Security & Quality Guidelines
- **Autentikasi API**: `middleware.ts` saat ini hanya melindungi `/admin/:path*`. Setiap route API admin (`websites`, `orders`, `music`, `upload`, `upload/signature`, `DELETE /response`) **wajib** memverifikasi sesi admin (`auth()` + `session.user.role === 'ADMIN'`) di server, kecuali endpoint yang memang publik (`POST /api/orders` untuk form pelanggan dengan validasi ketat & kalkulasi harga server-side, serta `POST /api/websites/[id]/response` untuk penerima kado).
- **Validasi Server-Side**: Jangan hanya mengandalkan pembatasan UI untuk izin paket (`allowText`, `allowMusic`) atau kalkulasi harga order (base package + add-on premium Rp20.000). Validasi ulang di server.
- **Integritas Media & Cache**: Pastikan `publicId` tetap ikut dipetakan saat query `WebsiteMedia` agar penghapusan Cloudinary berfungsi, dan panggil `revalidatePath()` untuk slug lama maupun slug baru saat edit website.
- **Jangan commit file sensitif**: `.env*` sudah masuk `.gitignore`; jangan letakkan credential atau API key di kode sumber.

## 6. Useful Commands
- `npm run dev` — Jalankan Next.js dev server.
- `npm run typecheck` — Cek TypeScript (`tsc --noEmit`).
- `npm run build` — Generate Prisma client lalu build produksi (`prisma generate && next build`).
- `npm run db:generate` / `npm run db:migrate` / `npm run db:deploy` / `npm run db:seed` — Operasional Prisma.
- `npm run db:check` — Uji koneksi PostgreSQL dan hitung jumlah `templates`, `packages`, `websites`.

## 7. Audit Status & Completed Improvements
Seluruh temuan utama audit keamanan, bug fungsional, dan technical debt telah diselesaikan (Gelombang 1–3):
- **Keamanan (Gelombang 1)**: Guard `requireAdmin()` pada seluruh API admin, kalkulasi harga & `templateId` server-side di `POST /api/orders`, auth `bcryptjs` berbasis DB (`auth.ts`) + Edge-safe `auth.config.ts` & `middleware.ts` (`role === 'ADMIN'`, redirect `/admin/login`), validasi `expiresAt` & batas payload 16 KB di `POST /api/websites/[id]/response`, serta penghapusan kebocoran raw database error.
- **Bug Fungsional (Gelombang 2)**: Sinkronisasi `camelCase` pada `EditWebsiteForm` & `CreateWebsiteForm` (termasuk `musicId`, input `date`, `eventDate`, reset state saat ganti template), pelonggaran validasi `title` untuk template non-`heroTitle`, perbaikan double-slash QR Code & seluruh hardcoded URL/WhatsApp ke `lib/env.ts`, revalidasi slug lama & baru pada `PATCH`/`DELETE`, pemetaan `publicId` media untuk cleanup Cloudinary, perbaikan typo `ourstory-01`, dan fallback Open Graph valid.
- **Technical Debt & Enforcement (Gelombang 3)**: Validasi & sanitasi izin paket (`allowText`, `allowMusic`) di backend melalui `lib/package-permissions.ts`, penambahan `tier` & `mockData` pada `TemplateDefinition` (menghapus `as any`), penghapusan duplikasi media di `Website.content` dengan rehydration otomatis dari `WebsiteMedia` pada `toWebsiteRecord()`, serta penghapusan file legacy tidak terpakai (`supabase-schema.sql`, `README.txt`, `README_PHASE_2B.txt`, `app/api/upload/route.ts`).

*Catatan minor opsional*: `prisma/seed.ts` masih memiliki contoh seed awal `for-melvina` berformat `snake_case` (tetap kompatibel berkat fallback normalisasi di `toWebsiteRecord()`).
