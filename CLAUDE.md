# EKONIX Saha Değerlendirme — çalışma kuralları

Bu depoda değişiklik yaparken (insan ya da yapay zekâ) şunlara uy.

## Tasarım
- Tek kaynak: `DESIGN.md` (design-v1 "Saha Defteri"). Yeni ekran/bileşen bu kurallara göre yapılır.
- **Yazı tipi: Plus Jakarta Sans** (MKT Motors ile aynı). Başka yazı tipi ekleme, mevcut olanı değiştirme.
  Yazı tipi yalnızca `--font` değişkeniyle verilir; satır içi ya da yeni `font-family` yazma.
  Dosyalar `/fonts/` altında (kendi sunucumuz), Google Fonts gibi dış kaynak kullanma.
- Renk, köşe, gölge, rozet, sekme stilleri `index.html` içindeki `design-v1` CSS jetonlarındandır; yeni renk uydurma.
- Arayüz %75 tarayıcı yakınlaştırmasına göre tasarlanır; şifreyle her girişte ekranı kaplayan yakınlaştırma uyarısını (`#zmDlg`; `login.html` `saha-zoom-notice` işaretini bırakır) ve tablo başlıklarındaki `nowrap`'ı kaldırma. Menüde sabit uyarı kutusu yoktur. Başlık ile hücre aynı yana hizalı olmalı.
- Başlıklar Türkçe Başlık Düzeni (her kelime büyük; ve/ile/için küçük).

## Dil (TR / EN / 中文)
- Kaynak dil Türkçe; İngilizce `i18n.js` içindeki sözlükle çalışma anında çevrilir. Yeni bir ekran metni/mesaj eklenince `i18n.js`'e İngilizce karşılığı da eklenir (başlıklar English Title Case). Sözlükte olmayan metin Türkçe kalır.
- Çince (zh-CN) sözlüğü `i18n.zh.js` içindedir (`D`: Türkçe → Çince, `rules`: desenler) ve yalnızca Çince seçiliyken yüklenir. Yeni metne Çince karşılık da eklenir; eklenmezse o metin Çince arayüzde İngilizce görünür.
- Tarih/sayı biçimi `LOC` değişkeniyle verilir; `'tr-TR'` yazma. Kullanıcı verisi (ad, not) çevrilmez.

## Proje
- Tek dosyalı uygulama: `index.html` (+ `login.html`), Vercel Functions `api/`, Neon Postgres.
- Hesaplar Neon `users` tablosunda; şifreler yalnızca hash. Şifreyi düz metin saklama/gösterme.
- **Referans Ortağı** (`role='partner'`, dış kurum, ör. TOBFED): sunucuda varsayılan olarak her uç kapalıdır (`requireAuth`); tek açık yer `GET /api/sites?partner=1`. Gördüğü alanlar `lib/partner.js` beyaz listesindedir. Kullanıcı kararı: proje detayı (Genel, Şarj Üniteleri, Altyapı & Güç), kendi projelerinin tüm Şirket İçi Bilgilendirme notları (salt okunur) ve yalnızca Saha Fotoğrafları klasörü açık; **para, oran, skor** (finans, maliyet, tarife, kira, ücret, kur, paylaşım, sözleşme süresi), telefon, diğer klasörler, Rakip Analizi, teklif ve sözleşmeler kapalı. Notlara ya da serbest metne yazılan rakam süzülemez. Bir uca `partner: true` verme ya da listeye alan ekleme yalnızca kullanıcı isterse yapılır. Arayüzü ayrı sayfadır: `partner.html`; stilleri ve sol menü işaretlemesini çalışma anında `index.html`'den alır (menü sınıfları, `data-nav`, `#sbToggle`, `#logoutBtn`, `.lang-sw` değişirse bu sayfayı da kontrol et). Ana Sayfa / Proje Listesi düzeni değişirse oradaki karşılığı da güncellenir.
- Sahip hesabı (`furkan.kece@ekonix.com.tr`) korumalıdır; kodda kaldırma/zayıflatma.
- Proje dosyaları Vercel Blob'da (private mağaza `ekonix-files`, `BLOB_READ_WRITE_TOKEN`); yükleme tarayıcıdan doğrudan Blob'a gider (`/api/files` jeton verir ve kaydı yazar; Hobby planda en fazla 12 Vercel işlevi olduğu ve 12'si dolu olduğu için ayrı dosya açma). `vendor/vercel-blob-client.js`, `@vercel/blob/client`ın esbuild ile paketlenmiş halidir (CDN kullanılmaz).
- Sözleşme Takibi (İş Geliştirme > Sözleşme Takibi; `lib/contracts.js`, `/api/files` üzerinden): giriş yapan herkes (Kısıtlı dahil, salt okunur) görür; silme ve sözleşme türü ekleme yalnızca sahip. Güncel aşama ve "top kimde" aşama kayıtlarından hesaplanır; belgeler aşama kaydına bağlanır. Arayüzde ön ek `sz` (`cn` ön eki "Yeni Kişi" penceresine aittir).
- Zamanlı Analiz (Rakip Analizi > Aktif Analizler; `lib/monitor.js`, arayüz ön eki `za`, API `/api/sites?za=…`, yalnızca sahip): **deneme aşaması**. Ölçümü `api/olcum.js` yapar (Vercel Schedules, `vercel.json` `schedules`; 15 dakikada bir, Hobby'de 15 dakikaya kadar kayabilir; dışarıya açık adresi yoktur ve başka tetikleyici/rewrite eklenmez). Aktif plan yokken Blob'daki `monitor/durum.json` notu sayesinde Neon uyandırılmaz; plan durumunu değiştiren her yol `writeNote` çağırır. `TRIAL` sınırlarını (48 ölçüm, 30/60 dakika, 10 istasyon, tek plan, ayda 2.500 istek) TomTom'un saklama koşulları ve kotası doğrulanıp kullanıcı onaylamadan yükseltme. Silme, ölçümleri kalıcı siler (bilerek Çöp Kutusu dışında). "Örnek Veri" etiketli hazır rapor gerçek veri değildir; etiketi kaldırma.
- TomTom Kullanımı (Rakip Analizi'nde dördüncü kutu, yalnızca sahip; arayüz ön eki `tu`, API `/api/sites?za=usage|billing`): sistemin kendi saydığı istekler (`tomtom_log`). TomTom'a istek yapan her yeni yol `addUsage(s, n, { kind, user, siteId })` çağırır. Aylık hak ve fiyatı sahip girer; koda varsayılan fiyat yazma, tutar her zaman "tahmini" olarak gösterilir.
- Teklif Takibi (İş Geliştirme > Teklif Takibi; `lib/quotes.js`, `/api/files` üzerinden; arayüz ön eki `tq`): numara `EKOTKF-0001`, revizyonlar R1, R2… (numara geri gitmez). Giriş yapan herkes (Kısıtlı salt okunur) görür; silme yalnızca sahip. **Tekliflerde tutar/para birimi yoktur** (şirket yatırımcıdır, fiyat teklifi vermez); geri ekleme. Not alanının adı "Öne Çıkan Başlıklar"dır: pencerede en altta, listede tek satır "…" ve tıklayınca açılır. Güncel durum saklanmaz, durum kayıtları ile son revizyondan hesaplanır. Her değişiklik İşlem Geçmişi'ne eski ve yeni değerle yazılır.
- Çöp Kutusu (`lib/trash.js`, Yönetim > Çöp Kutusu, yalnızca sahip): proje, proje dosyası, şirket içi not, sevkiyat, sevkiyat belgesi, aday müşteri, sözleşme, sözleşme belgesi, teklif, teklif revizyonu ve teklif belgesi silinirken önce `trashPut` ile kopyalanır, Blob dosyası hemen silinmez (30 gün). Bu kayıtlara yeni bir silme yolu eklenirse o da `trashPut`'tan geçer; bu tablolara bağlı yeni yan tablo eklenirse silme ve geri alma listesine yazılır.
- Her değişiklik `main`'e commit + push edilir, Vercel otomatik yayınlar.

## Hub (kutucuklu bölüm seçimi)
- Kullanıcı bir sayfanın içeriğini "kutucuklar" halinde ister: üstte tıklanabilir kutular (simge + başlık + alt satır), seçilen kutunun içeriği altında açılır. MKT Motors'ta aynı yapıya "hub" (HubCard) denir; burada da bu ad kullanılır: "hub yap" = bölümleri kutucuklara böl.
- Sol menü de hub'tır: yalnızca ana başlıklar (Ana Sayfa, Projeler, Toplantılar, İş Geliştirme, Yönetim; Bildirimler menü maddesi değil, logonun yanındaki zil simgesidir: `#bellBtn`); alt sayfalar `HUBS` içinde tanımlıdır ve hem `.hub-card` kutucuklarından hem de menüde başlığın altındaki sabit, her zaman açık listeden açılır (Toplantılar, Yönetim ve Yeni Proje Ekle menüde listelenmez; `paintNavSubLists`, `.nav-sub`; aç/kapa yok). Yeni sayfa eklenince `HUBS` ve `HUB_VIEW`'a yazılır; görünürlük `hubCan()` ile verilir. Hub sayfasındaki `.hub-card` kutuları ikişerli, yukarıdan aşağıya ve ortalı dizilir; tek kalan kutu ortada aynı genişlikte durur.
- Uygulama: `.hub-tiles` ızgarası içinde `.comp-tile` kutuları (Rakip Analizi: Analiz Yap / Geçmiş Analizler; Dosyalar: klasörler). Seçili kutu `.on`; içerik sayısı varsa simgenin köşesinde `.ct-n` rozeti ve alt satırda "N dosya" gibi sayı gösterilir. Yeni renk/yazı tipi eklenmez.

