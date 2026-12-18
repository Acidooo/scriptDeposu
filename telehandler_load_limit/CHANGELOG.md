# Telehandler yük limiti – değişiklik günlüğü

Sürüm numarası sayfanın üstünde, başlığın altında görünür. Her yayında küçük sürüm bir artar (v1.0 → v1.1 …).

## v1.7 · 18.12.2026
- Hız: sürgü hareket ederken sayfa her karede bir kez çiziliyor (önceden her harekette birkaç kez). Sürgü hareket ederken yalnızca ekranda görünen bölümler yenileniyor; sürgü durunca tüm sayfa tam olarak yeniden hesaplanıyor.
- Paralellik seçenekleri ve çatal açısı grafiği bom açısı değişince yeniden hesaplanmıyor (sonuçları bom açısına bağlı değil). Sonuçlar değişmedi.

## v1.6 · 17.12.2026
- F noktası artık "çatal ucu" değil, "yük merkezi" olarak anılıyor: makinede ölçülen değerlere göre (D1–uç 1695 mm, topuk–uç 1250 mm) F topuktan yaklaşık 600 mm ileride. Hesaplar değişmedi, yalnızca yazılar (TR/EN) düzeltildi.
- Yük diyagramındaki çatal simgesi gerçek ölçeğe getirildi: kırmızı nokta yük merkezi F, çatal ucu 650 mm ileride, topuk 600 mm geride.

## v1.5 · 16.12.2026
- "Excel'de bulunan hatalar" bölümündeki 13 maddenin başlıkları ve açıklamaları kısa, sade Türkçeyle yeniden yazıldı; İngilizce metinler de aynı içeriğe getirildi.

## v1.4 · 16.12.2026
- Üçüncü sürgü: operatör tilt'i (mm tilt stroke'u, + geri, − öne). Hem üstteki kontrol panelinde hem aşağı inen panelde var; çift tıklayınca sıfırlanır.
- Modelde tilt boyu = kompanzasyon payı + operatör payı. Bom hareket ederken operatör payı sabit kalır, kompanzasyon payı değişir; silindir uç noktalarında durur.
- Sürgünün altında tilt silindiri boyu, iki payı ve çatal açısı gösteriliyor; uç noktaya dayanınca uyarı çıkıyor.
- Çatal açısı bölümüne ikisinin nasıl birlikte çalıştığını anlatan not eklendi (TR/EN).
- Paralellik analizi operatör tilt'inden bağımsız (sıfır tilt ile) hesaplanıyor.

## v1.3 · 15.12.2026
- Yük diyagramı bölümüne "Rakipler" kapalı bölmesi eklendi: iki rakibin yük diyagramları, marka ve model adları kapatılmış.

## v1.2 · 15.12.2026
- Paralellik seçenekleri bağımsız bir kontrolle gözden geçirildi, sayılar doğrulandı.
- Düzeltme: "geri yatırma payı" yazan değer aslında tepede kalan öne yatırma payıydı; etiketler düzeltildi.
- Kaydırıcı tablosuna eklenenler: başta çatal 10° gerideyken kayma, tepeden indirirken kayma, yerde öne ve geri yatırma açıları.
- Yeni notlar: taşıyıcı aralığının ~26° geriye kayması, çatal yatık başlarken kayma, hidrolik (alan farkı ve sızıntı) kayması, saha testi önerisi.
- Tabloya "D1 kaydırma + 80/40 + 140/70" satırı eklendi; en iyi nokta 103 mm.
- D1'i 103 mm kaydırmayı gösteren çizim eklendi (kapalı bölme).

## v1.1 · 15.12.2026
- Yeni bölüm "Paralellik seçenekleri": standart silindir çaplarıyla çatal paralelliğini koruma yolları ve toplam kayma karşılaştırma tablosu.
- D1 pimini E etrafında kaydırmak için kaydırıcı: kayma grafiği, tilt boyu aralığı, stroke payları ve en yüksek tilt basıncı canlı.
- Saha kayması bölümünden yeni bölüme bağlantı.

## v1.0 · 15.12.2026
İlk numaralı sürüm. Bu tarihe kadar eklenenler:
- Excel'in "Kinematic Analysis" sayfasının web sürümü, "Excel'deki gibi" ve "Düzeltilmiş" modları
- Excel'de bulunan 13 hata, her birinin altında küçük Excel / Düzeltilmiş / Fark tablosu
- Hataların doğrulanması, çatal paralelliği, sahadaki kayma, hidrolik şema karşılaştırması
- Yük - stroke, devrilme sınırı ve çift yük diyagramı (tekerler / ayaklar üzerinde)
- Kuvvetler, bom gerilmesi, kalibrasyon (toplam ağırlık ve aks yükleri)
- Karşılaştırma sekmesi, kaydırınca takip eden kontrol paneli, TR/EN
- Düzeltme: Karşılaştırma sekmesinde bölüm butonları artık gerçekten gizleniyor
