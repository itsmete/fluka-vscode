# FLUKA VS Code Extension — Project Instructions

## Proje Özeti

Bu proje, FLUKA Monte Carlo parçacık transport simülasyon yazılımı için
bir VS Code dil eklentisidir. FLUKA `.inp` dosyaları 80 sütunluk
fixed-column format kullanır; bu eklenti syntax highlighting, doğrulama
ve geliştirici yardım araçları sağlar.

## Teknik Yığın

- TypeScript (strict mode, `noImplicitAny: true`, `strictNullChecks: true`)
- VS Code Extension API (vscode 1.85+)
- TextMate grammar (`.tmLanguage.json`) — syntax highlighting için
- Language Server Protocol — ilerleyen aşama, şimdilik basit provider'lar
- Node.js 18+, `@vscode/test-electron` test ortamı

## Proje Yapısı
fluka-vscode/

├── .claude/

│   └── settings.json          # Claude Code ayarları

├── src/

│   ├── extension.ts           # Giriş noktası, activate/deactivate

│   ├── providers/

│   │   ├── diagnostics.ts     # Tab ve sütun hata denetimi

│   │   ├── hover.ts           # Kart dokümantasyonu (FLUKA_Manual.txt)

│   │   └── completion.ts      # Otomatik tamamlama

│   └── grammar/

│       └── fluka.tmLanguage.json  # TextMate grammar

├── test/

│   └── suite/

├── syntaxes/                  # VS Code'un beklediği grammar konumu

├── FLUKA_Manual.txt           # Referans — sadece oku, değiştirme

├── package.json

├── tsconfig.json

└── CLAUDE.md                  # Bu dosya

## FLUKA Dil Özellikleri — KESİNLİKLE ÖĞRENİLMESİ GEREKEN

FLUKA_Manual.txt dosyasını her oturum başında tara. Önemli noktalar:

- **Fixed-column format:** Her satır tam 80 karakterdir. Tab karakteri
  (`\t`) bu formatı bozar; kullanımı **derleme hatası** seviyesinde
  bir uyarı gerektirir.
- **Sütun haritası:**
  - Col 1–8:   Kart adı (BEAM, BEAMPOS, GEOBEGIN, ASSIGNMA, USRBIN...)
  - Col 9–10:  Boş (her zaman boş olmalı)
  - Col 11–20: WHAT(1) — sayısal alan
  - Col 21–30: WHAT(2)
  - Col 31–40: WHAT(3)
  - Col 41–50: WHAT(4)
  - Col 51–60: WHAT(5)
  - Col 61–70: WHAT(6)
  - Col 71–80: SDUM — string alan
- **Yorum satırları:** `*` ile başlayan satırlardır, syntax olarak tam
  farklı renk almalı.
- **DEFAULTS kartı:** Standart seçenekler: PRECISIO, EM-CASCA, NEW-DEFA
- **Geometri blokları:** GEOBEGIN ile başlar, GEOEND ile biter; içeride
  body tanımları (RPP, SPH, RCC...) ve region tanımları ayrı renk almalı.
- **Özel materyaller:** BLCKHOLE, AIR, WATER, LEAD — built-in isimler
  farklı renk almalı.

## Geliştirme Kuralları

### Kod Kalitesi

1. Tüm public fonksiyonlar JSDoc ile dokümante edilmeli.
2. `any` tipi yasak — gerekirse `unknown` kullan ve tür daralt.
3. Magic number yasak — sütun sınırları sabit olarak tanımlanmalı:
   `const FLUKA_COLUMNS = { CARD_END: 8, WHAT1_START: 10, SDUM_START: 70 }`
4. Her provider kendi test dosyasına sahip olmalı.
5. Diagnostics ve grammar ayrı katmanlarda kalmalı — karıştırma.

### TextMate Grammar Kuralları

- Grammar scope adları: `keyword.control.fluka`, `comment.line.fluka`,
  `constant.numeric.fluka`, `string.unquoted.sdum.fluka`
- Her regex pattern yorumla açıklanmalı.
- Grammar değiştirildiğinde mutlaka test dosyasıyla doğrulanmalı.

### FLUKA_Manual.txt Kullanımı

- Hover provider için bu dosyadan kart açıklaması çek.
- Dosyayı asla değiştirme — salt okunur referans.
- Kart adı araması büyük/küçük harfe duyarsız olmalı.

## Git İş Akışı — ZORUNLU

Bu kural grubunu her zaman takip et, istisnası yok:

### Commit Sıklığı

Her aşağıdaki eylemden sonra commit at:

- Yeni bir dosya oluşturulduğunda
- Var olan bir dosyaya anlamlı bir değişiklik yapıldığında
- Bir özellik çalışır hale geldiğinde
- Bir hata düzeltildiğinde
- Test eklendi veya güncellendi

**Her büyük yanıt sonunda commit at.** Oturum sonu beklemek yasak.

### Commit Formatı — Conventional Commits

<type>(<scope>): <kısa açıklama>
[opsiyonel gövde]

Tipler:
- `feat` — yeni özellik
- `fix` — hata düzeltme
- `refactor` — davranış değişmeden yeniden yapılandırma
- `test` — test ekleme/güncelleme
- `docs` — yalnızca dokümantasyon
- `chore` — yapılandırma, bağımlılık güncellemeleri

Örnekler:

feat(grammar): add GEOBEGIN/GEOEND block highlighting

fix(diagnostics): correct tab detection in column 8 edge case

feat(hover): parse card descriptions from FLUKA_Manual.txt

test(diagnostics): add cases for tab in SDUM field


### Push Politikası

- `git push` yalnızca açıkça istendiğinde yap.
- Lokal commit her zaman güvenlidir.

## Aşamalı Geliştirme Planı

Aşağıdaki sırayı takip et; bir aşamayı tamamlamadan bir sonrakine geçme:

1. **[PHASE 1] Proje iskeleti**
   - `package.json`, `tsconfig.json`, temel `extension.ts`
   - `.vscodeignore`, `launch.json`
   - `syntaxes/` klasörü

2. **[PHASE 2] TextMate Grammar**
   - Kart adları için highlighting
   - Yorum satırları (`*`) için highlighting
   - Sayısal alanlar için highlighting
   - SDUM alanı için highlighting
   - Geometri blokları için highlighting

3. **[PHASE 3] Diagnostics Provider**
   - Tab karakteri tespiti → hata seviyesinde uyarı
   - Satır uzunluğu > 80 karakter uyarısı
   - Sütun 9–10'un boş olup olmadığı kontrolü

4. **[PHASE 4] Hover Provider**
   - FLUKA_Manual.txt'ten kart açıklaması parse etme
   - İmleç kart adı üzerindeyken açıklamayı göster

5. **[PHASE 5] Completion Provider**
   - Kart adı otomatik tamamlama
   - Yaygın template'ler (BEAM, BEAMPOS, ASSIGNMA...)

Her phase'in kendi commit'i olmalı, tercihen branch üzerinde.

## Yasaklı Davranışlar

- `console.log` production kodunda yasak — `outputChannel` kullan.
- `setTimeout` ile timing hack yasak.
- Global state kullanımı yasak — Extension context üzerinden geç.
- FLUKA_Manual.txt'i değiştirme.
- `git push` açık istek olmadan yapma.
- Bir phase'i atlama.
