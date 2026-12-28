# Tesisat Analizi – sürümler

Her yayında sürüm numarası artar (src/version.js) ve buraya bir satır eklenir. Sürüm adı sayfanın başlığında görünür.

## v1.11.8 — 2026-12-28
- Çizimden okunan konnektör adları düzeltildi: iş notları ("NOT: …", "KONNEKTORU DEGISTI", "KABLO GIRIS TARAFI"), renk kodları ve başka parçanın etiketi artık ad sayılmıyor.
- Türkçe ve İngilizce iki satır yazılan adların Türkçesi de okunuyor; önceden etiket altta olunca yalnız İngilizcesi alınıyordu.
- Adı ne kütüphanede ne çizimde olan konnektör listelerde "ad yok" diye görünüyor.
- Kütüphane: ikinci motor ailesinin konnektör adları ile yan konsol, kabin aydınlatma, çalışma lambası ve bom adları eklendi.

## v1.11.7 — 2026-12-28
- Bir geçişin birden fazla adı olabiliyor: CA/CN6 ile CL-CA/CN6 ve CL/CN1 ile CA-CL/CN1 aynı geçiş sayılıyor. Mesajlarda çizimin kendi kullandığı ad yazıyor.
- "Akü tarafı" yazan T noktaları K15 röle devresinde olsa da "12V akü" gösteriliyor.
- Kütüphane: ikinci motor ailesinde kontak rölesinin giriş ve çıkış adları yeni çizime göre, ECU ve DCU pin adları üretici şemasına göre düzeltildi.

## v1.11.6 — 2026-12-28
- Düzeltme: CAN_HIGH hattında TWS kodu yazılmamış sarı kablo artık "12V akü" sayılmıyor; aynı hatta twisted sarı kablo varsa hat CAN kabul ediliyor.
- Pin izlemede twisted çift adı bir kez yazılıyor (TWS-3).
- Kütüphane: yan konsol start/stop pinleri (kontak, aksesuar, marş çıkışı).

## v1.11.5 — 2026-12-28
- Düzeltme: kontak rölesi kontrolü (M/T103 ile M/T104) ikinci motor ailesinde yalnız MAIN ve CABIN'e bakıyordu; artık yan konsol, kabin aydınlatma, çalışma lambası ve bom tesisatları da izleniyor. Farklı motor ailesinin MAIN ve CABIN'i birbirine bağlanmıyor.

## v1.11.4 — 2026-12-28
- Kütüphane güncellendi: yan konsol start/stop konnektöründe marş sinyal çıkışı pini.

## v1.11.3 — 2026-12-28
- Kütüphane güncellendi: yan konsol konnektör adları eklendi (kabin geçişi, start/stop, ataşman joystick).

## v1.11.2 — 2026-12-28
- Röle pinleri de çizimdeki adres biçimiyle: RA1/30 yerine RA/1/30, adı "Röle RA/1 · 30 ortak (COM)", kartlarda RA/1.

## v1.11.1 — 2026-12-28
- Pin izlemede sigorta pinleri çizimdeki adres biçimiyle yazılıyor: FB5A yerine FB/5a, adı "Sigorta FB/5 · giriş (a)". Bütün sigorta kutularında aynı.

## v1.11.0 — 2026-12-27
- 6 mm² ve üstü kablolarda renk kuralı: bu kablolar ANV tipi ve yalnız kırmızı ya da siyah. Kırmızı artı hat demek, akü mü kontak mı olduğu renginden çıkarılmıyor; siyah şase. Sarı akü / kırmızı kontak kuralı 6 mm² altında ve kesiti okunamayan kablolarda sürüyor.
- 6 mm² ve üstünde başka renk ya da FLRY tipi varsa her tesisat için tek satır bilgi notu.
- Yeni hata: kontak rölesinin iki tarafı (M/T103 ile M/T104) aynı hatta birleşirse birleştiren yol gösteriliyor. Kablo, splice, kapalı sigorta ve açık olan diğer tesisatlara geçişler izleniyor; röle kontakları açık sayılıyor.

## v1.10.16 — 2026-12-27
- Kütüphane güncellendi: ikinci motor ailesinin MAIN'inde bir T noktasının adı düzeltildi (alternatör çıkışı, şase değil).

## v1.10.15 — 2026-12-25
- T noktası kuralı: bir T noktası yalnız adında ya da çizimdeki etiketinde "şase" (ŞASE, GND, ground) yazıyorsa şase sayılıyor. "SIGORTA K15", "ROLE GIRIS K15" gibi etiketli ya da etiketsiz T noktaları besleme noktası; voltajları adlarından (K15 → kontak, K30 → akü) ya da kablo renginden okunuyor.
- Etiket kaynağı: önce kütüphane adı, yoksa çizimde T noktasının yanındaki yazı.
- Pin izlemede şase olmayan T noktaları ŞASE etiketi yerine kendi adlarıyla görünüyor.
- Kütüphane: ikinci motor ailesinin MAIN T noktaları çizimdeki etiketleriyle eklendi.

## v1.10.14 — 2026-12-25
- Kütüphane güncellendi: ikinci motor ailesinin MAIN sigortaları yeni numaralarıyla (FA/1–8) eşleşiyor; sigorta amperleri ve kesit kontrolü yeniden çalışıyor.

## v1.10.13 — 2026-12-25
- Yeni geçiş eşleri: CABIN CA-C/CN6 ↔ KABİN AYDINLATMA C-CA/CN1 (21 pin), CABIN SC-C/CN7 ↔ yan konsol C-SC/CN1, KABİN AYDINLATMA CA/CN6 ↔ ÇALIŞMA LAMBASI CL/CN1.
- Numarası farklı geçişler artık tahminle eşleştirilmiyor ("kalan tek eş" kaldırıldı); eşi tanımlı değilse "eşi bulunamadı" görünür.
- Geçiş mesajlarında her çizimin kendi konnektör adı yazıyor.

## v1.10.12 — 2026-12-25
- Geçiş eşleri: düz adlı bir konnektör başka bir tesisata geçiş olabilir. MAIN'deki M/CN19, BOM tesisatındaki M-BC/CN1 geçişinin karşılığı sayılıyor; pinler 1:1 eşleşiyor, "eşi bulunamadı" hatası kalkıyor, Hatalar ve Pin izleme geçişin öbür tarafını gösteriyor.
- Yeni geçiş eşleri kütüphaneye "Konnektör; Geçiş adı" sütunlu bir sayfa ile eklenebiliyor.

## v1.10.11 — 2026-12-25
- "Sütunları eşle" penceresi artık kaydırılabilir ve taşınabilir: gövde kayıyor (başlık, Vazgeç/Uygula sabit), pencere başlığından tutulup sürüklenebiliyor, arkadaki çizim açıkken de kaydırılıp yakınlaştırılabiliyor. Esc kapatıyor; başka çizime geçince kapanıyor.

## v1.10.10 — 2026-12-25
- Pin işlevi kontrolü: "Besleme 12V / T30 / Kontak" adlı pinler artık "12V akü" ve "12V kontak" hatlarında yanlış uyarı vermiyor (12V türü ayrı kontrolde).

## 1.10.9 (2026-12-25)
- T noktaları: kütüphanede şase dışı bir ad taşıyan T noktası artık şase sayılmıyor; adı K15 diyorsa kontak 12V sayılıyor. Adı olmayan ya da "Şase" diyenler eskisi gibi GND.
- Sigorta voltajı karşı uca yalnız "12V" olarak geçiyor (kontak/akü türü geçmiyor); kırmızı ya da sarı kablo kontak veya akü hattında renk uyarısı vermiyor.

## 1.10.8 (2026-12-25)
- 12V iki türe ayrıldı: sarı kablo sürekli akü 12V (T30), kırmızı kablo kontaktan sonra gelen 12V (T15). Twisted kablolardaki sarı (CAN_HIGH) bu kurala girmiyor.
- Voltaj rozetleri "12V akü" (sarı) ve "12V kontak" (kırmızı) diye ayrı; lejant güncellendi.
- Yeni uyarı: aynı 12V hatta hem sarı hem kırmızı kablo, iki ucu farklı türde olan sigorta, T15/kontak pini sarı hatta ya da T30/akü pini kırmızı hatta.

## 1.10.7 (2026-12-25)
- Çizimde ara: sonuçlar metne göre doğal sayı sırasında (F001, F002 … F010, F023); aynı metinler yan yana, sonra konum etiketine göre.

## 1.10.6 (2026-12-24)
- Yatay kaydırma payı: çizimin her iki kenarından bir pin listesi tablosu genişliği kadar dışarı kaydırılabiliyor (tablo yoksa çizim genişliğinin dörtte biri).

## 1.10.5 (2026-12-24)
- Çizim önizlemesi sağa ve sola daha serbest kaydırılıyor: çizimin kenarı görünümün ortasını epey geçebiliyor.

## 1.10.4 (2026-12-23)
- Kütüphane (şifreli) güncellendi: ikinci motor ailesi için konnektör, röle, sigorta, splice ve kontrol ünitesi pin bilgileri.
- Sigorta amperi kütüphane notundan okunuyor; kablo kesiti kontrolü bunu kullanıyor.

## 1.10.3 (2026-12-23)
- Çizimde fare tekeriyle yakınlaştırma 2 kat hızlı.

## 1.10.2 (2026-12-23)
- Hatalar tablosu: geçiş konnektörü pininin (ör. M-C/CN1/46) altında "geçiş sonrası" satırı: diğer açık tesisattaki kablo, splice'lar üzerinden varış adresi, konnektör açıklaması ve görev. Diğer tesisat açık değilse ya da pin orada boşsa bu yazıyor.

## 1.10.1 (2026-12-22)
- Sigortalar kutu harfiyle yazılıyor: FA1, FA3, FB1… (kartlar, tablonun No sütunu, pin listesi FA3a, Pin izleme etiketleri). Röle etiketleri de RA1 biçiminde.

## 1.10.0 (2026-12-21)
- CAN: her hatta 120 Ω sonlandırma sayısı (tam 2 olmalı); hat geçiş konnektöründen diğer tesisata geçiyorsa açık olan diğer tesisatla birlikte sayılıyor, tek tesisatta bilgi olarak gösteriliyor.
- CAN: CAN_HIGH ile CAN_LOW aynı hatta birleşmişse kısa devre hatası, bir cihazda yer değiştirmişse ters bağlantı hatası.
- Kütüphane: Deutz ECU (M/CN101, DK2) CAN pinleri: K54 CAN1 H, K76 CAN1 L, K75 CAN2 H, K53 CAN2 L.

## 1.9.9 (2026-12-21)
- Kütüphane: INPUT_OUTPUT_REV4'te boş kalan FA/12–16 ve FB/1–4, 6, 9–11 sigorta görevleri CABIN çiziminden dolduruldu ("çizimden" notuyla).

## 1.9.8 (2026-12-21)
- Hatalar satırı açılır tablo (1.9.7'deki alt satırların yerine): satıra ya da ▸ okuna tıklayınca Adres, Kablo (kod, renk, kesit), Konnektör, Pin tipi ve Görev sütunlu tablo açılıyor. Hatalı pin kırmızımsı, splice'ın diğer uçları "ayrıca" ile. Grup başlığında "Tümünü aç / daralt".

## 1.9.7 (2026-12-21)
- Hatalar satırı: başlıkta hatalı pinin konnektör açıklaması ve görevi; altında her adres için ikinci satır (konnektör açıklaması, pin tipi, I/O listesindeki görev). Splice'ta diğer uçlar ve görevleri. Bilgisi olmayan adres satır almıyor.

## 1.9.6 (2026-12-21)
- İleri-geri gezinme: Alt+← geri, Alt+→ ileri (yeni "İleri ›" düğmesi). Pin izlemedeki her konnektör adımı da geçmişte. Her adım konumunu hatırlıyor: liste ve tablo kaydırması, çizimin yakınlaştırması ve ortası. Tarayıcının kendi Geri tuşu da sayfa içinde geri gidiyor.

## 1.9.5 (2026-12-21)
- CAN kablo kontrolü: CAN_HIGH sarı (Y), CAN_LOW yeşil (G), ikisi twisted çift. CAN hatları pin adından (CAN_1 H…), kütüphanedeki CAN splice'larından ve twisted çift eşinden bulunuyor. Renkler ters, yanlış ya da kablo twisted değilse uyarı. Ana renk sayılıyor (YBl sarı).

## 1.9.4 (2026-12-21)
- Sigorta yönü: kural a giriş (ortak bara), b çıkış (yük). Ortak barası b ucunda olan kutu tek uyarı alıyor ("sigorta yönü ters"); bu kutularda pin pin yön notları yok, kablo kesiti yükün bağlı olduğu uca göre kontrol ediliyor.

## v1.9.3 – 21.12.2026
- Firma kütüphanesine INPUT_OUTPUT_REV4 eklendi (Deutz): MCU ve TCU pinlerinin görevleri (ör. "HS çıkış 4A · BOOM LIFT UP VALVE"), röle görevleri (RA/1–RF/4) ve sigorta görevleri (FA, FB).
- Röle kartında ve tablosunda rölenin görevi yazıyor; kütüphanede "diyotsuz/diyotlu" notu olan rölenin diyot bilgisi kendiliğinden geliyor (elle seçilen geçerli).
- Sigorta kartında ve tablosunda bağlı cihaz kütüphaneden geliyor; elle yazılan geçerli.

## v1.9.2 – 21.12.2026
- Deutz / Yanmar ayrımı: firma kütüphanesi motor ailesine göre ayrıldı (hangi tesisat numarasının hangi aileye ait olduğu şifreli kütüphanede; tesisat numarası olmayan satırlar Deutz). Açık dosyanın ailesi dosya adından bulunuyor, bulunamazsa üst çubuktan seçiliyor. Açıklamalar, pin işlevleri, röle sürüşü, pin işlevi kontrolü ve pin renkleri yalnız o ailenin bilgisini kullanıyor; Yanmar için bilgi yoksa bu yazıyor.
- Röle modüllerinde röleler modül adıyla: RA1, RA2… ve pinler RA1/30, RA1/85…. Röle kartları daraldı, yan yana 4 tane sığıyor.
- Pin tablolarında isteğe bağlı "Tesisat" sütunu okunuyor (Yanmar pinout'ları için).

## v1.9.1 – 21.12.2026
- Excel/CSV pin listesinde geniş bir "Açıklama" sütunu artık tabloyu ikiye bölmüyor; açıklama metni kablo koduna karışmıyor (rolü olmayan sütunlar okunmadan atlanıyor).
- Karşılaştırmada Excel'den gelen "269.0" kablo kodu "269" ile aynı sayılıyor.

## v1.9.0 – 21.12.2026
- Çizim önizlemesi DWG'nin kendi renkleriyle: çizgiler, dolgular ve yazılar (orijinal pin tabloları dahil). Katman rengi (ByLayer) ve blok rengi (ByBlock) çözülüyor; DXF'te de katman tablosu okunuyor.
- Açık zeminde okunmayan renkler (beyaz, sarı, açık tonlar) aynı tonda koyulaştırılıyor; beyaz/siyah (7) eskisi gibi koyu gri.
- Hata, seçim ve odak halkaları beyaz haleli ve daha kalın; çizimdeki kırmızı çizgilerle karışmıyor.

## v1.8.4 – 21.12.2026
- Röle modülünde her röle kendi soluk renginde: R1, R2… tablo satırları, pin listesindeki 1/30…1/87A, 2/30… satırları ve röle kartları. Her rölenin pinleri ince bir çizgiyle ayrılıyor.

## v1.8.3 – 21.12.2026
- Konnektörler: rölelerde "Boş pinler" artık yalnız 30, 85, 86, 87, 87a içinden; "En büyük" röle ve sigorta kutusunda boş. Önceden 87 bir sayı gibi okunup 1–86 boş listeleniyordu.
- Sigorta kutularında boş pinler a/b düzeninden hesaplanıyor (ör. çıkışı olup girişi olmayan sigorta: 16a).

## v1.8.2 – 20.12.2026
- Pencereler düzenlendi: başlık ve alt çubuk sabit, içerik kaydırılabilir, yükseklik ekrana göre; tüm pencerelerde aynı iç boşluk.
- Yardım penceresi bölümlere ayrıldı (Dosyalar, Klavye kısayolları, Çizim ve gezinme); kısayol tablosu hizalı.

## v1.8.1 – 20.12.2026
- MCU/TCU pinlerinde işleve göre renk: 12V besleme/kontak kırmızı, güç GND siyah, sinyal GND gri, sensör besleme 5V/10V sarı, giriş mavi, HS çıkış turuncu, LS çıkış mor, PWM/analog çıkış kahverengi, CAN/LIN/Ethernet yeşil, kullanılmıyor kesikli gri.
- Renkler pin işlevi etiketlerinde (sol çizgi), Konnektörler pin kutucuklarında (üst çizgi) ve Pin izleme pin satırlarında (kare) görünüyor; ilgili sekmelerin lejantında listeleniyor.

## v1.8.0 – 20.12.2026
- Röle sürüş kontrolü: MCU/TCU HS ve LS çıkışları splice'lar üzerinden röleye kadar izleniyor. HS karşısı GND, LS karşısı +12V; bobinin iki ucu da artı ya da eksiyse hata. Diyotlu rölede 86 artı, 85 eksi; ters bağlıysa hata, diyot bilgisi yoksa uyarı, diyotsuzsa bilgi. Çıkış kontak pinine (30, 87, 87a) giderse hata.
- Sonuçlar Hatalar'da "Röle sürüş kontrolü" grubunda, röle kartında rozet olarak ve Pin izlemede çıkış ya da röle pini açılınca görünüyor.

## v1.7.7 – 20.12.2026
- Pin izleme listesi Konnektörler'le aynı sırada: geçişler, sigorta kutuları, röleler, CN'ler (numara sırası), C-C kamera geçişleri, en altta splice'lar. İki liste tek ortak sıralama işlevini kullanıyor.

## v1.7.6 – 20.12.2026
- Splice işareti ◆ yerine ters T (⊥): listelerde, Pin izlemede, lejantlarda ve çizimdeki rota noktalarında (mor).

## v1.7.5 – 20.12.2026
- Açılış kutusu sadeleşti: başlık, tek satır, iki düğme, en altta küçük önbellek notu.
- DWG sürümleri, R2000 önerisi ve birden fazla tesisat bilgisi "?" yardımına taşındı.
- Sağdaki boş durum kutuları aynı dilde; Pin izlemeye de "Örnek veriyle dene" düğmesi eklendi.

## v1.7.4 – 20.12.2026
- Revizyon karşılaştırmasında eski ve yeni için aynı dosya seçilemiyor: bir tarafta seçili dosya diğer listede soluk ve "(eski)/(yeni)" etiketli.
- Tek dosya açıkken "Karşılaştırmak için ikinci dosyayı açın" mesajı.

## v1.7.3 – 20.12.2026
- Sayfa ikonu (favicon) eklendi; konsoldaki favicon 404 kalktı.
- Sitede yedek yokken yedek.enc.json için 404 isteği kalktı (sitede boş bir yer tutucu var).
- Kütüphane dosyaları (anahtar, şifreli liste) açılışta bir kez indiriliyor; önceden ikişer kez iniyordu.
- DWG okuyucunun "error code" uyarısı çözüldü: kritik olmayan kodlar konsolda bilgi olarak Türkçe açıklanıyor, kritik olanlar sayfada uyarı olarak çıkıyor.

## v1.7.2 – 20.12.2026
- Her tesisatın açılma bilgisi (süre, önbellekten mi, saat) kendisiyle saklanıyor; tesisat değişince onunki görünüyor.

## v1.7.1 – 20.12.2026
- Pin işlevi her yerde: pin listesinde adresin yanında, Hatalar'da, Konnektörler pin kutucuğunda, çizimde adresin üzerine gelince ve Excel'de (iki yeni sütun).

## v1.7.0 – 20.12.2026
- MCU ve TCU (Bosch Rexroth BODAS RC27-18/40) A ve K konnektörlerinin pin işlevleri firma kütüphanesinde (12V, GND, kontak, sensör beslemeleri, girişler, çıkışlar, CAN).
- Yeni kontrol: pinin işlevi (GND, 12V, kontak, 5V/10V sensör beslemesi) kablosunun voltajıyla uyuşmuyorsa uyarı.

## v1.6.7 – 20.12.2026
- Aramalar Türkçe harflerden bağımsız: "sile" SILECEK'i, "şase" SASE'yi, "konnektör" KONNEKTOR'u buluyor (ı/i, ş/s, ğ/g, ç/c, ö/o, ü/u aynı).

## v1.6.6 – 20.12.2026
- C/CN19 Cam Fıskiye Motoru (Yan) de opsiyon olarak işaretlendi.

## v1.6.5 – 20.12.2026
- Opsiyon bilgisi firma konnektör listesinden geliyor (Smartlink, ÇST anahtarı); Konnektörler'deki "opsiyon" düğmesi kaldırıldı.

## v1.6.4 – 20.12.2026
- Konnektörler'de voltaj rozetinin üzerine gelince o voltajdaki pinler ve kesin/tahmin bilgisi görünüyor; tıklayınca Pin izlemede açılıyor.

## v1.6.3 – 20.12.2026
- "Bükümlü" yerine "twisted kablo", "gerilim" yerine "voltaj" yazılıyor (başlıklar, Hatalar, lejant, Excel).
- Kırmızı-beyaz (WR / RW) kablolar renkten 5V tahmini alıyor.
- Tablolarda çok hafif dikey sütun çizgileri.

## v1.6.2 – 20.12.2026
- Konnektör listesine M/FA (Sigorta Kutusu FA) eklendi; eski TC/ adresleri artık M/ ile yazılıyor.

## v1.6.1 – 20.12.2026
- Konnektör listesinden TC önekli satır kaldırıldı (yeni revizyonlarda TC yok).

## v1.6.0 – 20.12.2026
- Her sekmenin altında o sekmede kullanılan renk, ton ve ikonların lejantı (yalnız görünenler).
- Çizim lejantı gösterilene göre değişiyor: tablo çerçeveleri, halka renkleri (hata, uyarı, bilgi, karşılaştırma, arama, iz), Pin izleme noktaları, gösterilen yer.
- Konnektörler sırası: geçişler, sigorta kutuları, röleler, konnektörler (numara sırasıyla), C-C kamera geçişleri, splice'lar.
- Röle ve sigorta tanıma genişledi: C/RA/1, C/RE/5, M/RE gibi adlar, 85/86/30/87 ya da 1a/1b pinleri ve açıklamadaki "röle"/"sigorta".

## v1.5.0 – 20.12.2026
- Kütüphane parolası sayfa açılınca değil, ilk dosya açıldıktan sonra soruluyor.
- Klavye kısayolları: 1–5 sekmeler, / arama, ? yardım (başlıkta ? düğmesi).
- Boş sekmelerde ne yapılacağını söyleyen mesaj ve "Örnek veriyle dene" düğmesi.
- Konnektörler listesinde adın yanında "izle ›" ile Pin izlemeye geçiş.
- Pin izlemede sorunu olan pinin yanında renkli nokta (üzerine gelince sorun yazıyor).
- Dosya okunurken ilerleme çubuğu ve sayfanın üstünde yükleme şeridi.

## v1.4.2 – 20.12.2026
- Tireli pin adresleri (CN12-3 = pin 3) Pin izlemede ve konnektör sayfasında kablosuyla görünüyor.

## v1.4.1 – 20.12.2026
- Programın ve sayfanın adı "Harness Explorer" oldu (adres aynı).

## v1.4.0 – 20.12.2026
- Adresler her yerde tıklanabilir: Pin listesi, Hatalar mesajları ve sorun ayrıntısı; tıklayınca Pin izlemede açılıyor.
- Hatalar kurala göre gruplu (hatalar açık, uyarılar kapalı başlıyor); her satırda "Çizimde / Satırlar / Pin izleme" düğmeleri. Bir kural tek tabloda yoğunlaşıyorsa "sütunlar karışmış olabilir" notu ve "Sütunları eşle" düğmesi çıkıyor.
- Sekme çubuğunda "‹ Geri" düğmesi ve Alt+←: bir önceki görünüme (sekme, konnektör, pin, seçili sorun) dönüyor.
- Pin listesi sütun sırası: adresler, renk, kesit, kod, gerilim ve sorun önde; konnektör açıklaması adresin yanında.
- Ortak tasarım ölçüleri: boşluklar, yazı boyları (10 px yazılar 11 px oldu), 26 px satır yüksekliği, açık zebra çizgili tablolar.

## v1.3.12 – 20.12.2026
- Bütün tabloların sütun başlıkları ortalandı.

## v1.3.11 – 20.12.2026
- Konnektörler listesinde "düzenle / pinler / opsiyon" düğmeleri her satırda açıklamanın altında, yan yana duruyor.

## v1.3.10 – 20.12.2026
- Splice (◆), sigorta kutusu (▬) ve röle modülü (▣) de listelerde ve Pin izleme başlığında kendi renginde ikonla gösteriliyor.

## v1.3.9 – 20.12.2026
- Çizim notlarındaki "ÖRN: C/CN1" gibi örnek etiketler artık konnektör sayılmıyor (C/CN1, C-C/CN1, C-H/CN1 listelerden çıktı).
- Tesisat geçiş konnektörleri (C-M/CN1, SC-C/CN7 gibi) listelerde ve Pin izleme başlığında ⇄ işaretiyle gösteriliyor.

## v1.3.8 – 20.12.2026
- "Sütunları eşle" penceresinde "Başlık satırı sayısı" her zaman görünüyor. Bulunan bir tabloda değiştirilirse tablo bu sayıya göre yeniden okunuyor; dokunulmazsa sonuç aynı kalıyor.

## v1.3.7 – 20.12.2026
- Röle kartlarında her pin (86, 85, 30, 87, 87a) kendi satırında; bağlı olmayan pin "boş" yazıyor.
- 30 ile 87 (ya da 87a) aynı yere gidiyorsa röle kartı turuncu olup uyarı gösteriyor.

## v1.3.6 – 20.12.2026
- "Çizimde göster" düğmeleri artık çizimde o yere yakınlaşıp ortalıyor ve işaretliyor. Pin izlemedeki rota görünümü pin listesi tablosunu katmadan yalnız rotaya sığıyor.
- "Kontroller" sekmesinin adı "Hatalar" oldu (Excel sayfası da).
- "Tablolar" sekmesi en başa alındı.

## v1.3.5 – 20.12.2026
- Konnektör listelerinde (Konnektörler ve Pin izleme) splice, sigorta kutusu ve röle modülü satırları ayrı renk tonuyla gösteriliyor.
- Firma listesinde C/CN4 ve C/CN5 adı MCU oldu.

## v1.3.4 – 20.12.2026
- Tesisat değişince sayfa başlığı, dosya seçicinin yanındaki satır ve Pin izleme yeni tesisata göre güncelleniyor.

## v1.3.3 – 20.12.2026
- Firma konnektör listesine "Not" sütunu eklendi; "-" yazılan konnektörde çizimden okunan not gösterilmiyor.
- C/CN9 ve C/CN10'daki "120 Ω direnç" notu kaldırıldı.

## v1.3.2 – 20.12.2026
- Çizimdeki notlar ve etiket örnekleri ("HER DALIN KONNEKTÖR…", "X / XX / X ÖRN") artık konnektör açıklaması sayılmıyor.
- Splice yanındaki renk kodları (YBL, GBL…) açıklama sayılmıyor; açıklaması olmayan splice'lar "Splice" yazıyor.
- Şase (T) noktaları "Şase" yazıyor; çizimdeki "BATTERY GROUND" gibi yazı not olarak kalıyor. Başka bir şeyi anlatan T noktaları kendi açıklamasını koruyor.
- "120OHM" gibi direnç yazıları parça no değil, not olarak gösteriliyor.
- Firma listesinde ön eki farklı yazılmış konnektörler eşleşiyor (C/CN38 ↔ C-C/CN38), tek aday varsa.
- Adres sütunundaki "KOAKSIYEL" gibi yazılar Pin izleme listesinde konnektör olarak görünmüyor.
- Çizim, kullanıcı yakınlaştırana ya da kaydırana kadar pencere boyutu değişince ekrana sığıyor.
- Firma konnektör listesine MAIN ve CABIN'deki bütün splice, şase noktası, sigorta kutusu ve röle modülü adları elle eklendi (şifreli liste yenilendi).

## v1.3.1 – 20.12.2026
- Pin izleme ağacında kesit artık "0,75mm mm²" gibi iki kez birim yazmıyor.

## v1.3.0 – 20.12.2026
- Pin izleme yenilendi: tek arama kutusu (konnektör, pin, kablo kodu, açıklama; gruplu sonuç), konnektör başlığında açıklama görünür, pin tablosunda kablo (renk karesi, kesit, tip, kod, TWS) ve gittiği yerin açıklaması.
- Pine tıklayınca iz satırın altında açılır: uçtan uca ağaç; splice, şase, sigorta, röle ve tesisat geçişleri etiketli, her noktada açıklama.
- Gezinme: Liste › konnektör › pin, geri (Alt+←), / ile arama, ↑/↓ ile pin, Esc ile liste. Araçlar tek menüde.
- Çizimde metin arama (🔍 düğmesi ya da Ctrl+F): sonuç sayısı ve liste (hangi tabloda ya da hangi konnektörün yanında), tıklayınca o yazıya gider; Aa, tam eşleşme, * ? joker; Enter ile sonraki.
- Yeni kontrol: çizimdeki konnektör/splice/şase etiketi pin listesinde yoksa uyarı; yalnız ön eki farklı olanlar (ör. H/CN4 → M/CN4) tek uyarıda toplanır, tıklayınca çizimde o etikete gider.
- Türkçe yazılar dil bilgisi açısından düzeltildi; konnektör listesindeki adlar da (ör. "Valf" → "Valfi", "Müşir" → "Müşürü").
- Türkçe/English düğmesi şimdilik gizlendi; sayfa Türkçe.
- Arama kutularında × (temizle). Sol önizlemede Sığdır/+/− düğmeleri kaldırıldı. Renk açıklamasındaki çizgiler kalınlaştı.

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
