# Tesisat Analizi – sürümler

Her yayında sürüm numarası artar (src/version.js) ve buraya bir satır eklenir. Sürüm adı sayfanın başlığında görünür.

## v1.2.2 – 19.12.2026
- "Revizyon" sekmesi başlığa "Tesisat karşılaştırma" düğmesi olarak taşındı.

## v1.2.1 – 19.12.2026
- Anahtar dosyaları için iki ayrı indirme düğmesi (tarayıcı ikinci dosyayı kendiliğinden indirmiyordu). Anahtar bu tarayıcıda saklı, yeniden kurulum gerekmez.

## v1.2.0 – 19.12.2026
- Yedek: tüm düzenlemeler (açıklamalar, pinout'lar, gerilim kuralları, sigorta/röle, opsiyonlar, geçişler, FLRY-B) şifreli tek dosyada. Pinout kütüphanesiyle aynı anahtar ve parola; dosyayı yalnız parola açar.
- Sayfa açılınca sitedeki data/yedek.enc.json dosyasını bulur, parolayla açar, neyin alınacağını sorar.
- Anahtar parolası en az 6 karakter (kısa parolada yumuşak not).
- "Ek (splice)" yerine her yerde "Splice".
- Türkçe / English düğmesi (başlıkta); sayfa yazıları ve konnektör açıklamaları seçilen dilde. Kontrol mesajları şimdilik Türkçe.
- Firma konnektör listesi (şifreli kütüphanede): Türkçe ve İngilizce açıklama, pin sayısı; açıklama sırası elle girilen > firma listesi > çizim.
- Çizimde konnektörün pin sayısından büyük pin numarası uyarı verir.

## v1.1.0 – 19.12.2026
- FLRY-B kesit / sigorta tablosu (Pin izleme > FLRY-B): düzenlenebilir, bu tarayıcıda saklanır; sigorta uyarısı bu tabloyu kullanır.
- Windows'ta yazılar daha net: Segoe UI önce, kaydırılan alanlara düz arka plan (ClearType).

## v1.0.0 – 19.12.2026
- Sürüm adı başlıkta; yayınlanan dosyalara sürüm eklenir, tarayıcı eski dosyayı tutmaz.
- Tesisatlar arası pin eşleme ve iz (MAIN–CABIN, CABIN–kabin aydınlatma), Geçişler tablosu.
- Sigorta kutusu ve röle modülü kart görünümü; sigorta cihaz/amper, röle diyot seçimi, sigorta yönü kontrolü.
- Opsiyon konnektörü işareti; buton ve form görünüm düzeltmeleri.
