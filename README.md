# Script Deposu

Bu depo, çeşitli web tabanlı araçları ve scriptleri içeren bir koleksiyondur. Her araç, belirli veri işleme veya dosya yönetimi görevlerini otomatize etmek için tasarlanmıştır.

## Araçlar

### 1. ZIP ve XLSX Dosya İşleme Aracı (`extract_zip_web`)
Kaynak klasördeki ZIP dosyalarını otomatik olarak çıkarır ve hem çıkarılan dosyaları hem de kaynak klasördeki XLSX dosyalarını belirlenen kategorilere (Montaj Raporu, Okuma Raporu, Bifi, Bifi_Reading) göre organize eder.
- **Özellikler:**
  - Toplu ZIP çıkarma
  - Dosya ismine göre otomatik kategorizasyon
  - XLSX dosyalarını taşıma ve organize etme
  - Dosya Sistemi Erişim API'si (File System Access API) kullanır

### 2. BIFI Excel İşleme Aracı (`bifi_web`)
BIFI Excel dosyalarını işleyen, belirli tarihlere ve okuma türlerine göre filtreleyen web tabanlı bir araçtır.
- **Özellikler:**
  - Çoklu Excel dosyası yükleme ve işleme
  - Tarih ve okuma türüne (Current, EndOfMonth, All) göre filtreleme
  - Sonuçları tek bir dosyada birleştirme veya ayrı ayrı indirme
  - Web Workers ile arka planda hızlı işlem

### 3. Excel Okuma Raporları Birleştirici (`okuma_web`)
Birden fazla Excel dosyasındaki okuma verilerini (PÖ veya HCA sayfaları) tek bir dosyada birleştirir.
- **Özellikler:**
  - Çoklu Excel dosyası desteği
  - PÖ ve HCA sayfalarından veri çıkarma
  - Birleştirilmiş rapor oluşturma

### 4. CSV Sıralama Aracı (`csv_sort`)
CSV dosyalarını "Zip code" sütununa göre sıralayan ve düzenleyen bir araçtır. Birleştirmede şehir sütunundan silinecek kelimeler sayfadan girilir ve tarayıcıda saklanır.
- **Özellikler:**
  - CSV dosyalarını işleme
  - Zip code'a göre sıralama
  - Boş Zip code değerlerini temizleme
  - Toplu işlem ve ZIP olarak indirme

### 5. Oyun Hediye Kodu Aracı (`gift_code`)
Bir mobil oyun için birden fazla hesapta hediye kodlarını (gift codes) aktif etmek için kullanılan bir araçtır.
- **Özellikler:**
  - Çoklu hesap ID desteği
  - Oyun API'si ile oyuncu bilgilerini doğrulama
  - Toplu hediye kodu aktivasyonu

### 6. Görselden Metne Dönüştürücü (`image_text_extractor`)
Görsellerden (PNG, JPG) metin çıkaran ve sonuçları Excel veya Word formatında dışa aktaran bir araçtır.
- **Özellikler:**
  - Tarayıcı tabanlı OCR
  - Türkçe ve İngilizce dil desteği
  - Toplu işlem yapabilme
  - Excel (.xlsx) ve Word (.docx) olarak indirme

### 7. Telehandler Batarya–Motor Uyum Hesaplayıcısı (`telehandler_battery`)
Elektrikli telehandler için LFP batarya sistemi (4 paket, 192S, 614.4 V, ~143 kWh) ile PMSM tahrik motorlarının uyumunu kontrol eden tek sayfalık hesaplayıcı.
- **Özellikler:**
  - Batarya deşarj/şarj haritaları ve akım kontrolleri
  - Motor eğrisi, kablo/sigorta, fren direnci, termal ve ömür hesapları
  - Görev çevrimi simülasyonu

### 8. Telehandler Güvenlik Gereksinimleri – PLr (`telehandler_plr`)
Döner olmayan teleskopik yükleyici (18 m, 4 t) kontrol yazılımı için güvenlik gereksinimleri spesifikasyonu (İngilizce). PL değerleri EN 1459-1 Tablo 2 ve EN 15000'e dayanır.
- **Özellikler:**
  - Numaralı "shall" gereksinimleri (koşul → tepki)
  - Gereksinim öncelik sırası ve güvenli durum tanımı
  - Parametre tablosu (onaylı / önerilen değerler)
  - Gereksinimleri düz metin olarak kopyalama

### 9. PL Hesaplayıcı – ISO 13849-1 (`pl_calculator`)
Makine güvenlik fonksiyonları için Required Performance Level (PLr) ve ulaşılan Performance Level (PL) hesaplayan tek sayfalık araç. Hesaplar ISO 13849-1:2023 basitleştirilmiş yöntemine dayanır.
- **Özellikler:**
  - Safety Function → Subsystem → Channel → Block → Element ağaç yapısı
  - Risk Graph (S/F/P) veya doğrudan PLr girişi; EN 1459-1 Tablo 2 şablonları
  - MTTFd / B10d / FIT girişleri, DCavg, CCF puanlaması, Table K.1 ile PFHd
  - JSON kaydet/aç, yazdırılabilir rapor, terim sözlüğü

### 10. Telehandler Yük Limiti ve Çatal Kompanzasyonu (`telehandler_load_limit`)
Teleskopik yükleyicinin bom ve teleskop kinematiğini hesaplayan Excel analizinin web sürümü. "Excel'deki gibi" ve "Düzeltilmiş" modları arasında geçiş yapılabilir.
- **Özellikler:**
  - Bom silindiri ve teleskop çubuklarıyla canlı mekanizma çizimi
  - Devrilme yükü, aks yükleri, pim kuvvetleri, silindir kuvvet ve basınçları
  - Kompanzasyon devresiyle çatal açısı ve bom açısına göre kayma
  - Bulunan hesap hataları, bağımsız ikinci kontrol, Excel/düzeltilmiş karşılaştırma sekmesi
  - Türkçe/İngilizce

### 11. Harness Explorer – Tesisat Analizi (`tesisat_analizi`)
Elektrik tesisatı (kablo demeti) çizimlerini tarayıcıda okuyan araç. DWG, DXF veya vektör PDF dosyası sürüklenir, çizimdeki kablo tabloları başlıklarından bulunur ve pin listesi çıkarılır. Dosya bilgisayardan çıkmaz, her şey tarayıcıda çalışır.
- **Özellikler:**
  - DWG (R13–R2018), DXF ve vektör PDF okuma; Excel (.xlsx) veya CSV pin listesi de açılır
  - Farklı tablo düzenleri ve sütun sıraları
  - Emin olunamayan tablolarda sütunları elle eşleme
  - Çift pin, eksik adres, aynı koda bağlı farklı kablolar gibi hata kontrolleri
  - Birden fazla tesisat dosyası, Excel'e aktarma
  - DWG okuma LibreDWG (GPL-3.0), PDF okuma PDF.js (Apache-2.0) ile yapılır; lisans metinleri `tesisat_analizi/vendor` içindedir

## Kurulum ve Kullanım

Bu proje statik web sayfalarından oluşmaktadır. Kullanmak için:

1. Bu depoyu klonlayın veya indirin.
2. Ana dizindeki `index.html` dosyasını modern bir web tarayıcısında açın.
3. Açılan ana menüden kullanmak istediğiniz aracı seçin.

Not: Bazı araçlar (özellikle `extract_zip_web`), tarayıcının Dosya Sistemi Erişim API'sini (File System Access API) kullandığı için yerel sunucu üzerinden veya güvenli bağlamda (HTTPS/localhost) çalıştırılması gerekebilir.

## Lisans

Bu proje [MIT Lisansı](LICENSE) altında lisanslanmıştır.