// Turkish / English switch. The page is written in Turkish; with English chosen, text that exactly matches an entry
// below (static page text, buttons, column titles, labels) is shown in English, also when it is added later.
// Messages built from data (check results, statuses) stay Turkish for now. "Splice" is the same in both.
const KEY = 'tesisat.lang';
// The switch is hidden for now (user's wish): the page always shows Turkish. Set ENABLED = true to bring it back.
const ENABLED = false;
export const LANG = (() => { if (!ENABLED) return 'tr'; try { return globalThis.localStorage?.getItem(KEY) === 'en' ? 'en' : 'tr'; } catch (e) { return 'tr'; } })();
export const isEn = LANG === 'en';
/** pick the text for the current language */
export const L = (tr, en) => (isEn && en ? en : tr);
export function setLang(l) { try { globalThis.localStorage?.setItem(KEY, l === 'en' ? 'en' : 'tr'); } catch (e) { /* ignore */ } location.reload(); }

export const EN = {
  'Tesisat Analizi': 'Harness Analysis', 'Sürüm': 'Version', 'Dosya aç…': 'Open file…', 'Tesisat:': 'Harness:', 'Dosya yok': 'No file', 'Kapat': 'Close',
  'Seçili tesisatı listeden kaldır': 'Remove the selected harness from the list', 'Excel indir': 'Download Excel', 'Yedek': 'Backup',
  'Düzenlemelerin şifreli yedeği': 'Encrypted backup of your edits', 'Sığdır': 'Fit', 'Yakınlaştır': 'Zoom in', 'Uzaklaştır': 'Zoom out', 'Tüm çizimi göster': 'Show the whole drawing',
  'Tesisat dosyasını buraya sürükleyin': 'Drag a harness file here',
  'DWG (R13–R2018, en iyisi R2000), DXF, vektör PDF ya da pin listesi olarak Excel (.xlsx) veya CSV.': 'DWG (R13–R2018, best R2000), DXF, vector PDF, or a pin list as Excel (.xlsx) or CSV.',
  'Dosya bilgisayarınızdan çıkmaz; tüm okuma tarayıcıda yapılır. Birden fazla tesisat açabilirsiniz.': 'Files never leave your computer; everything is read in the browser. You can open several harnesses.',
  'Dosya seç…': 'Choose file…', 'Örnek veriyle dene': 'Try sample data', 'Okunan DWG/DXF dosyaları bu tarayıcıda saklanır; aynı dosya ikinci kez hemen açılır.': 'DWG/DXF files read are cached in this browser, so the same file opens instantly next time.',
  'Önbelleği temizle': 'Clear cache', 'Bırakın, dosya okunacak': 'Drop to read the file', 'Sürükleyerek genişliği değiştirin': 'Drag to resize',
  'Pin listesi': 'Pin list', 'Tablolar': 'Tables', 'Kontroller': 'Checks', 'Konnektörler': 'Connectors', 'Revizyon': 'Revision', 'Tesisat karşılaştırma': 'Harness compare', 'İki tesisatı ya da revizyonu karşılaştır': 'Compare two harnesses or revisions', 'Pin izleme': 'Pin trace',
  'Ara (adres, renk, kod, gerilim, konnektör açıklaması…)': 'Search (address, colour, code, voltage, connector description…)', 'Tüm tablolar': 'All tables',
  'Sadece sorunlu': 'Only with issues', 'Gerilim kuralları': 'Voltage rules', '12V / 5V / GND kurallarını ve renk ipuçlarını düzenle': 'Edit 12V / 5V / GND rules and colour hints',
  'Tablo': 'Table', '1. Adres': 'From', '2. Adres': 'To', 'Renk': 'Colour', 'Kesit': 'Size', 'Kablo tipi': 'Wire type', 'Kablo kodu': 'Wire code', 'Gerilim': 'Voltage',
  'Not': 'Note', 'Sorun': 'Issue', 'Hatalar': 'Errors', 'Uyarılar': 'Warnings', 'Bilgi': 'Info', 'Opsiyonlar': 'Options', 'Tüm kurallar': 'All rules',
  'Kodsuz kablo, gerilimi bilinmeyen pin gibi bilgi notları': 'Notes such as a wire without code or a pin with unknown voltage',
  'Kablo kodu gerekmeyen kablo tipleri': 'Wire types that need no wire code', 'Bu tiplerde kablo kodu boşsa uyarı verilmez. Her satıra bir desen.': 'No warning when these types have no wire code. One pattern per line.',
  'Splice ya da şase (T) noktasına giden kablolarda kablo kodu arama': 'Do not require a code on wires to a splice or a ground (T) point', 'Varsayılan listeye dön': 'Back to the default list',
  'Boş pini olanlar': 'With empty pins', 'Açıklaması olmayanlar': 'Without description', 'CN no veya açıklama ara (Enter: çizimde göster)': 'Search CN no or description (Enter: show in drawing)',
  'Çizimde göster': 'Show in drawing', 'İki revizyonu karşılaştır': 'Compare two revisions', 'Eski': 'Old', 'Yeni': 'New', 'Eski ile yeniyi değiştir': 'Swap old and new',
  'Çizimde eski ve yeni revizyon arasında geç': 'Switch the drawing between old and new revision', "Farkı Excel'e indir": 'Download the difference as Excel',
  'Farkı ayrı bir Excel dosyası olarak indir': 'Download the difference as a separate Excel file', 'Eklenen': 'Added', 'Silinen': 'Removed', 'Değişen': 'Changed', 'Aynı': 'Same',
  'Ara (adres, kod, renk…)': 'Search (address, code, colour…)', 'Konnektör, açıklama, parça no veya pin (örn. M/CN17/3)': 'Connector, description, part no or pin (e.g. M/CN17/3)',
  'Şase (T) noktasından geçip aynı şaseye bağlı diğer kabloları da göster': 'Also follow other wires on the same ground (T) point', 'Şaseden geç': 'Through ground',
  'Pinout içe aktar': 'Import pinout', 'CSV veya Excel: Konnektör, Pin, İsim/Fonksiyon sütunları': 'CSV or Excel with Connector, Pin, Name/Function columns',
  'Kütüphane': 'Library', 'Şifreli firma pinout kütüphanesi': 'Encrypted company pinout library', 'Geçişler': 'Transitions',
  'Tesisatlar arası konnektör eşleri (tesisat koduna göre)': 'Mating connectors between harnesses (by harness code)',
  'FLRY-B kesit başına en büyük sigorta (düzenlenebilir)': 'Largest fuse per FLRY-B wire size (editable)', "Konnektör pinout'u ve pinin gittiği yer": 'Connector pinout and where each pin goes',
  'Sütunları eşle': 'Map columns', 'Tablodaki her metin sütunu için ne olduğunu seçin. Satırın üzerine gelince sütun çizimde gösterilir.': 'Choose what each text column of the table is. Hover a row to see the column in the drawing.',
  'Başlık satırı sayısı': 'Header rows', 'Uygula': 'Apply', 'Vazgeç': 'Cancel', 'Alan seçerek tablo ekle': 'Add a table by selecting an area',
  'Okuyucunun bulamadığı bir tabloyu çizimde dikdörtgen çizerek ekleyin': 'Add a table the reader missed by drawing a rectangle on the drawing',
  'Turuncu kesikli tablolarda sütunları kontrol edin.': 'Check the columns of tables with an orange dashed frame.', 'Tablolar:': 'Tables:', 'bulundu': 'found', 'seçili': 'selected', 'kontrol et': 'check',
  'Kural ekle': 'Add rule', 'Varsayılana dön': 'Back to defaults', 'Kuralları silip varsayılan renk ipuçlarına döner': 'Removes the rules and returns to the default colour hints',
  'Değişiklikler hemen uygulanır ve bu tarayıcıda saklanır.': 'Changes apply at once and are kept in this browser.',
  'Sil': 'Delete', 'Satır ekle': 'Add row', 'Aç': 'Open', 'Ekle': 'Add', 'Kaydet': 'Save', 'Düzenle': 'Edit', 'opsiyon': 'option', 'Opsiyon': 'Option',
  'Konnektör': 'Connector', 'Terminal': 'Terminal', 'Nokta': 'Point', 'Sigorta kutusu': 'Fuse box', 'Röle modülü': 'Relay module', 'Tür': 'Type', 'Açıklama': 'Description',
  'Pin': 'Pin', 'Pinler': 'Pins', 'Kablolar': 'Wires', 'Hata': 'Error', 'Uyarı': 'Warning', 'Kural': 'Rule', 'Adres': 'Address', 'Pin sayısı': 'Pin count',
  'FLRY-B kesit / sigorta tablosu': 'FLRY-B wire size / fuse table', 'Kesit (mm²)': 'Size (mm²)', 'En büyük sigorta (A)': 'Largest fuse (A)',
  'Tesisatlar arası geçişler': 'Transitions between harnesses', 'Düzenlemelerin yedeği': 'Backup of your edits', 'Yedek al': 'Make a backup', 'Yedeği aç': 'Open a backup',
  'Şifreli yedeği indir': 'Download encrypted backup', 'Dosyadan aç…': 'Open from file…', 'Sitedeki yedeği aç': 'Open the site backup', 'Seçilenleri al': 'Take selected',
  'Anahtarı oluştur': 'Create key', 'İlk kurulum (bir kez)': 'First setup (once)', 'Parola': 'Password', 'Parola (tekrar)': 'Password (again)', 'Bu cihazda hatırla': 'Remember on this device',
  'Araçlar ▾': 'Tools ▾', 'Pinler': 'Pins', 'Kablo kodları': 'Wire codes', 'Liste': 'List', 'Pinout adı': 'Pin name', 'Kablo': 'Wire', 'Gittiği yer': 'Goes to',
  'Ad': 'Name', 'Parça no': 'Part no', 'Açıklama ekle': 'Add description', 'kablo yok': 'no wire', 'Başka uç yok.': 'No other end.', 'SPLICE': 'SPLICE', 'ŞASE': 'GROUND', 'GEÇİŞ': 'TRANSITION',
  'Konnektör, pin, kablo kodu ya da açıklama ara (/)': 'Search connector, pin, wire code or description (/)', 'Çizimde göster': 'Show in drawing',
  '🔍 Çizimde ara': '🔍 Find in drawing', 'Çizimdeki yazılarda ara (Ctrl+F)': 'Search the texts in the drawing (Ctrl+F)', 'Çizimde metin ara': 'Find text in drawing',
  'Tam eşleşme': 'Whole text', '* ? joker': '* ? wildcards', 'Kapat (Esc)': 'Close (Esc)', 'Büyük/küçük harfe dikkat et': 'Match case',
  'Sitede yedek yok.': 'No backup on the site.', '1. pinouts.pub.json indir': '1. Download pinouts.pub.json', '2. pinouts.key.json indir': '2. Download pinouts.key.json', 'Sitede bir yedek var.': 'There is a backup on the site.', 'Sitede yeni bir yedek var.': 'There is a newer backup on the site.',
};
const ATTRS = ['title', 'placeholder', 'aria-label'];
function tr(text) { const t = text.trim(); const e = t && EN[t]; return e ? text.replace(t, e) : null; }
function walk(root) {
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = it.nextNode(); n; n = it.nextNode()) { const v = tr(n.nodeValue); if (v != null) n.nodeValue = v; }
  const els = root.nodeType === 1 ? [root, ...root.querySelectorAll('[title],[placeholder],[aria-label]')] : [];
  for (const el of els) for (const a of ATTRS) { const v = el.getAttribute?.(a); if (v) { const x = tr(v); if (x != null) el.setAttribute(a, x); } }
}
/** translate the page now and whatever is added later (English only) */
export function translatePage() {
  if (!isEn || typeof document === 'undefined') return;
  document.documentElement.lang = 'en';
  walk(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'characterData') { const v = tr(m.target.nodeValue); if (v != null) m.target.nodeValue = v; continue; }
      for (const n of m.addedNodes) { if (n.nodeType === 3) { const v = tr(n.nodeValue); if (v != null) n.nodeValue = v; } else if (n.nodeType === 1) walk(n); }
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
