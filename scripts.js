// Tool name mapping with categories added
const toolDescriptions = {
    // This is a json construction for tool descriptions
    
    "bifi_web": {// this one is actual folder name
        title: "Bifi_Reading Tarih Filtreli",
        description: "Bifi dosyaları için tarih filtreleme aracı",
        category: "file"
    },
    "extract_zip_web": {
        title: "Çoklu ZIP Çıkartma",
        description: "ZIP dosyalarını ayıklama aracı",
        category: "file"
    },
    "csv_sort": {
        title: "CSV Sıralama",
        description: "CSV dosyalarını düzenleme ve sıralama aracı",
        category: "data"
    },
    "okuma_web": {
        title: "Okuma Raporu Birleştir", 
        description: "Okuma raporlarını tek dosyada birleştirir",
        category: "data"
    },
    "gift_code": {
        title: "Oyun Hediye Kodu",
        description: "Birden fazla oyun hesabında hediye kodu etkinleştirme aracı",
        category: "utility"
    },
    "image_text_extractor": {
        title: "Görselden Metne (OCR)",
        description: "Görsellerden metin çıkarın ve Excel/Word formatına dönüştürün.",
        category: "utility"
    },
    "telehandler_battery": {
        title: "Telehandler Batarya–Motor Uyumu",
        description: "Elektrikli telehandler için batarya, motor ve görev çevrimi hesaplayıcısı (v11)",
        category: "engineering"
    },
    "telehandler_traction": {
        title: "Telehandler Çekiş Motoru Hesabı",
        description: "Elektrikli telehandler: çekiş/pompa motoru tork-güç, senaryolar, iş döngüsü ve batarya kontrolü",
        category: "engineering"
    },
    "cooling_circuit": {
        title: "Soğutma Devresi Editörü",
        description: "Sıvı soğutma devresini çizip debi, basınç kaybı ve ısı yükünü hesaplayan editör",
        category: "engineering"
    },
    "cycle_average": {
        title: "Çevrim Ortalaması Soğutma Devresi",
        description: "Görev çevrimi ortalama ısı yükleriyle hazır yüklenmiş soğutma devresi",
        category: "engineering"
    },
    "can_wiper": {
        title: "CAN Kontrollü Silecek",
        description: "Silecek motorunun CAN üzerinden kontrolörle sürülmesi: bağlantı ve mantık",
        category: "engineering"
    },
    "wiper_interval": {
        title: "Silecek ve Fasıla Şeması",
        description: "Silecek, fasıla modülü ve yıkama pompası için bağlantı şeması",
        category: "engineering"
    },
    "signal_hazard": {
        title: "Sinyal ve İkaz Şeması",
        description: "Sinyal kolu, ikaz anahtarı ve LED flaşör bağlantı şeması",
        category: "engineering"
    },
    "starter_release": {
        title: "Marş İzin Koşulları",
        description: "Dizel motor marşına izin veren koşullar ve sinyal akışı (İngilizce)",
        category: "engineering"
    },
    "wmbus_modes": {
        title: "Okuma Modları Tablosu",
        description: "Kablosuz M-Bus sayaç okumada T1, C1, S1 modları ve hız karşılaştırması",
        category: "data"
    },
    "can_trace_viewer": {
        title: "CAN Trace Viewer",
        description: "J1939 CAN kaydını çözüp vites, motor ve sinyal grafikleriyle gösteren görüntüleyici (örnek kayıt içerir)",
        category: "engineering"
    }
};


const CATEGORIES = [
    { id: "all", label: "Tümü" },
    { id: "engineering", label: "Mühendislik" },
    { id: "data", label: "Veri İşleme" },
    { id: "file", label: "Dosya İşleme" },
    { id: "utility", label: "Diğer" }
];

const list = document.getElementById("site-list");
const catBox = document.getElementById("categories");
const searchInput = document.getElementById("toolSearch");
const countEl = document.getElementById("resultCount");
const emptyEl = document.getElementById("emptyState");
let activeCat = "all";

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = s => String(s).toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
const catLabel = id => (CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 1]).label;

function toolList() {
    return Object.keys(toolDescriptions).map(folder => {
        const t = toolDescriptions[folder];
        return {
            folder,
            title: t.title || folder.replace(/_/g, " "),
            description: t.description || "",
            category: CATEGORIES.some(c => c.id === t.category) ? t.category : "utility"
        };
    });
}

function highlight(text, q) {
    if (!q) return escapeHtml(text);
    const n = norm(text), i = n.indexOf(q);
    if (i < 0) return escapeHtml(text);
    return escapeHtml(text.slice(0, i)) + "<mark>" + escapeHtml(text.slice(i, i + q.length)) + "</mark>" + escapeHtml(text.slice(i + q.length));
}

function render() {
    const q = norm(searchInput.value.trim());
    const tools = toolList();
    const matchesQ = t => !q || norm(t.title + " " + t.description + " " + t.folder).includes(q);

    // kategori düğmeleri (sayılar aramaya göre)
    catBox.innerHTML = CATEGORIES.map(c => {
        const n = tools.filter(t => (c.id === "all" || t.category === c.id) && matchesQ(t)).length;
        const dot = c.id === "all" ? "" : `<span class="dot" style="background:var(--c-${c.id})"></span>`;
        return `<button class="cat" type="button" role="tab" data-cat="${c.id}" aria-selected="${c.id === activeCat}">${dot}${c.label}<span class="n">${n}</span></button>`;
    }).join("");

    const shown = tools.filter(t => (activeCat === "all" || t.category === activeCat) && matchesQ(t));
    list.innerHTML = shown.map(t => `
        <a class="tool" href="./${encodeURIComponent(t.folder)}/" style="--cat:var(--c-${t.category})">
            <span class="tool-cat">${catLabel(t.category)}</span>
            <h2 class="tool-title">${highlight(t.title, q)}</h2>
            <p class="tool-desc">${highlight(t.description, q)}</p>
            <span class="tool-foot"><span class="tool-path">/${escapeHtml(t.folder)}</span><span class="tool-go">Aç →</span></span>
        </a>`).join("");
    emptyEl.hidden = shown.length > 0;
    countEl.textContent = `${shown.length} / ${tools.length} araç`;
}

function setCategory(id) {
    activeCat = id;
    try { sessionStorage.setItem("sd-cat", id); } catch (e) {}
    render();
}

function initTheme() {
    document.getElementById("themeToggle").addEventListener("click", () => {
        const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = t;
        try { localStorage.setItem("theme", t); } catch (e) {}
    });
}

document.addEventListener("DOMContentLoaded", () => {
    try { const c = sessionStorage.getItem("sd-cat"); if (CATEGORIES.some(x => x.id === c)) activeCat = c; } catch (e) {}
    catBox.addEventListener("click", e => { const b = e.target.closest(".cat"); if (b) setCategory(b.dataset.cat); });
    searchInput.addEventListener("input", render);
    searchInput.addEventListener("keydown", e => {
        if (e.key === "Escape") { searchInput.value = ""; render(); searchInput.blur(); }
        if (e.key === "Enter") { const first = list.querySelector(".tool"); if (first) location.href = first.href; }
    });
    document.addEventListener("keydown", e => {
        if (e.key === "/" && document.activeElement !== searchInput) { e.preventDefault(); searchInput.focus(); }
    });
    initTheme();
    render();
});
