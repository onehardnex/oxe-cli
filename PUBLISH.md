# Panduan Publish `@onehardnex/oxe-cli` ke npmjs.com

Dokumen ini berisi langkah lengkap untuk mem-publish **`@onehardnex/oxe-cli`** secara **manual** (dari terminal / Termux / laptop) maupun **otomatis via GitHub Actions** lengkap dengan npm `--provenance`.

---

## 1. Prasyarat di npmjs.com

1. Buat / masuk ke akun di [https://www.npmjs.com](https://www.npmjs.com).
2. **Aktifkan 2FA (Two-Factor Authentication)** di *Account Settings → Two-Factor Authentication* (wajib untuk publish di npmjs.com).
3. **Pastikan scope `@onehardnex` milik kamu:**
   - Karena nama package adalah **`@onehardnex/oxe-cli`**, kamu **harus** punya:
     - Akun npm dengan username **`onehardnex`**, **ATAU**
     - **Organization** gratis bernama **`onehardnex`** di npmjs.com (*Avatar → Add Organization → Unlimited public packages (Free)*).
   - *(Jika ingin memakai username lain, ubah field `"name"` di `package.json` & `package-lock.json`, mis. `"@usernamekamu/oxe-cli"` atau `"oxe-cli"`.)*
4. Pastikan Node.js `>= 20.0.0` dan npm terpasang (`node -v && npm -v`).

---

## 2. Cek Kesiapan Lokal (Sebelum Upload)

Di dalam folder `oxe-cli/`:

```bash
npm install
npm run release:check
```

Perintah `release:check` otomatis menjalankan:
1. `npm run clean` (hapus `dist/` lama)
2. `npm run typecheck` (cek TypeScript strict)
3. `npm run build` (compile `dist/` + `scripts/postbuild.mjs`: cek shebang LF `#!/usr/bin/env node`, `chmod 755`, sinkronisasi `OXE_VERSION === package.json`, dan semua file `exports`)
4. `npm test` (jalankan seluruh unit + integration + Git E2E + TUI test)
5. `npm pack --dry-run` (pratinjau isi tarball & ukuran sebelum upload)

### Simulasi publish tanpa upload sungguhan:
```bash
npm run publish:dry
```

### (Opsional) Tes instalasi global dari tarball `.tgz` lokal:
```bash
npm pack
npm install -g ./onehardnex-oxe-cli-1.4.1.tgz
oxe --version    # -> 1.4.1
oxe --help
rm -f onehardnex-oxe-cli-1.4.1.tgz
```

---

## 3. Cara Publish Manual (`npm publish`)

```bash
# 1. Login ke registry npmjs.com (buka tautan browser / masukkan OTP 2FA)
npm login

# 2. Verifikasi akun yang sedang login
npm whoami

# 3. Publish! (publishConfig.access = "public" sudah aktif di package.json)
npm publish
```

> Catatan: `prepublishOnly` otomatis menjalankan `clean → typecheck → build → test` tepat sebelum upload, jadi rilis yang gagal test tidak akan pernah terkirim ke npmjs.com.

Setelah berhasil, verifikasi di:
- Halaman package: `https://www.npmjs.com/package/@onehardnex/oxe-cli`
- Tes instalasi langsung:
  ```bash
  npx @onehardnex/oxe-cli@latest --version
  # atau global:
  npm install -g @onehardnex/oxe-cli
  oxe
  ```

---

## 4. Cara Publish Otomatis via GitHub Actions (Rekomendasi)

Workflow sudah tersedia di:
- `.github/workflows/ci.yml` — otomatis jalan di setiap push / PR ke `main` (Node 20 & 22).
- `.github/workflows/publish.yml` — otomatis publish ke npmjs.com + **`--provenance`** saat kamu push git tag `v*.*.*`.

### Opsi A — npm Granular Access Token (Paling Cepat)
1. Buka **npmjs.com → Avatar → Access Tokens → Generate New Token → Granular Access Token**.
2. Beri izin **Read and write** untuk scope `@onehardnex` (atau package `@onehardnex/oxe-cli`) dan centang **Bypass two-factor authentication (automation)** jika diminta.
3. Simpan token di GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `NPM_TOKEN`
   - Value: *(paste token npm kamu)*

### Opsi B — npm Trusted Publishing / OIDC (Tanpa Token Permanen)
1. Setelah rilis pertama (atau dari halaman setting package di npmjs.com), buka **Package Settings → Trusted Publisher → GitHub Actions**.
2. Isi Organization/Owner `OneHardNex`, Repository `oxe-cli`, dan Workflow filename `publish.yml`.
3. Workflow sudah menyertakan `permissions: id-token: write` sehingga npm otomatis mengautentikasi lewat OIDC dan menyertakan badge **Provenance**!

### Memicu rilis via tag Git:
```bash
git add -A
git commit -m "chore(release): v1.4.1"
git tag v1.4.1
git push origin main --tags
```
*(Bisa juga dijalankan manual dari tab GitHub **Actions → Publish to npm → Run workflow**.)*

---

## 5. Checklist Update Versi Berikutnya (mis. `1.4.2` / `1.5.0`)

1. Ubah versi di **3 tempat** agar sinkron (build akan otomatis error jika tidak cocok!):
   - `package.json` (`"version"`)
   - `package-lock.json` (`"version"` & `packages[""].version`, atau jalankan `npm version patch --no-git-tag-version`)
   - `src/core/version.ts` (`OXE_VERSION`)
2. Catat perubahan di `CHANGELOG.md` (dan `README.md` bila ada fitur baru).
3. Jalankan `npm run release:check`.
4. Jalankan `npm publish` **atau** push tag `git tag vX.Y.Z && git push origin main --tags`.

---

## 6. Troubleshooting Error Umum

| Error | Penyebab | Solusi |
| --- | --- | --- |
| `402 Payment Required` | Scoped package tanpa `--access public` | Sudah diatur via `publishConfig.access: "public"` di `package.json`; bisa juga jalankan `npm publish --access public` |
| `404 Not Found - Scope not found` / `403 Forbidden` | Akun/Organization `onehardnex` belum dibuat atau kamu belum login akun pemiliknya | Buat org gratis `onehardnex` di npmjs.com, atau ganti `"name"` di `package.json` |
| `403 You cannot publish over the previously published versions` | Versi `1.4.1` sudah pernah di-publish | Naikkan versi (`1.4.2` / `1.5.0`) di `package.json`, `package-lock.json`, & `src/core/version.ts` |
| `EOTP` (One-time password required) | 2FA aktif saat publish manual | Jalankan `npm publish --otp=123456` dengan kode dari aplikasi authenticator |
| `ENOTFOUND` / timeout di Termux | Jaringan lambat / proxy | Cek `npm config get registry` harus `https://registry.npmjs.org/` |
| `/usr/bin/env: 'node\r': No such file` | Line ending CRLF dari Windows | Sudah dicegah otomatis oleh `.gitattributes` + `scripts/postbuild.mjs` |
