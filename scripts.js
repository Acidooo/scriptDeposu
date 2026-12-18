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
    "telehandler_plr": {
        title: "Telehandler Güvenlik Gereksinimleri (PLr)",
        description: "Kontrol yazılımı güvenlik gereksinimleri: koşul/tepki kuralları, öncelik sırası ve parametreler (İngilizce)",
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
    },
    "motor_devir_analizi": {
        title: "Motor Devir Analizi",
        description: "Prototip CAN kayıtlarında rölanti, kısmi yük, transient ve tam yük süreleri, devir/tork/yakıt istatistikleri",
        category: "engineering"
    },
    "pl_calculator": {
        title: "PL Hesaplayıcı (ISO 13849-1)",
        description: "Safety Function / Subsystem / Channel yapısıyla PLr ve ulaşılan PL hesabı; Table K.1, CCF, DCavg, rapor (telehandler örnekli)",
        category: "engineering"
    },
    "telehandler_load_limit": {
        title: "Telehandler Yük Limiti ve Çatal Kompanzasyonu",
        description: "Bom/teleskop kinematiği, devrilme yükü, silindir kuvvet ve basınçları, çatal açısı; Excel ile düzeltilmiş hesap karşılaştırması (TR/EN)",
        category: "engineering"
    },
    "tesisat_analizi": {
        title: "Tesisat Analizi (Pin Listesi)",
        description: "DWG, DXF, PDF veya Excel/CSV tesisat dosyasını sürükleyin: kablo tablolarını bulur, pin listesini çıkarır; çift pin, eksik adres ve kod hatalarını gösterir, Excel'e aktarır",
        category: "engineering"
    }
};


const list = document.getElementById("site-list");
const loader = document.getElementById("loader");

// Simplified function to get tool directories - no API calls
async function detectDirectories() {
    // Simply return the predefined list of tools
    return Object.keys(toolDescriptions);
}

// Function to create a card for each directory
function createCard(folder) {
    const tool = toolDescriptions[folder] || { 
        title: folder.charAt(0).toUpperCase() + folder.slice(1).replace(/_/g, ' '),
        description: "Tool directory",
        category: "utility"
    };
    
    const a = document.createElement("a");
    a.href = `./${folder}/`;
    a.className = "card";
    a.dataset.category = tool.category || "utility";
    a.innerHTML = `
        ${tool.title}
        <span class="tool-description">${tool.description}</span>
    `;
    list.appendChild(a);
}

// Initialize search and filters
function initializeFilters() {
    const searchInput = document.getElementById('toolSearch');
    const categoryButtons = document.querySelectorAll('.category-btn');
    const cards = document.querySelectorAll('.card');
    
    // Search functionality
    searchInput.addEventListener('input', function() {
        const searchTerm = this.value.toLowerCase();
        
        cards.forEach(card => {
            const title = card.textContent.toLowerCase();
            const isVisible = title.includes(searchTerm);
            card.style.display = isVisible ? 'flex' : 'none';
        });
    });
    
    // Category filter functionality
    categoryButtons.forEach(button => {
        button.addEventListener('click', function() {
            const category = this.dataset.category;
            
            // Toggle active class
            categoryButtons.forEach(btn => btn.classList.remove('active'));
            this.classList.add('active');
            
            // Filter cards
            cards.forEach(card => {
                if (category === 'all' || card.dataset.category === category) {
                    card.style.display = 'flex';
                } else {
                    card.style.display = 'none';
                }
            });
        });
    });
}

// Theme toggle functionality
function initializeThemeToggle() {
    const themeToggle = document.getElementById('themeToggle');
    const body = document.body;
    
    // Check for saved theme preference
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'light') {
        body.classList.add('light-mode');
        themeToggle.classList.add('light-mode');
    }
    
    // Toggle theme on click
    themeToggle.addEventListener('click', function() {
        body.classList.toggle('light-mode');
        themeToggle.classList.toggle('light-mode');
        
        // Save preference
        const currentTheme = body.classList.contains('light-mode') ? 'light' : 'dark';
        localStorage.setItem('theme', currentTheme);
    });
}

// Load directories and generate cards
async function loadDirectories() {
    try {
        const directories = await detectDirectories();
        
        if (directories.length === 0) {
            throw new Error("No directories found");
        }
        
        // Create cards for each directory
        directories.forEach(folder => createCard(folder));
        
        // Initialize search and filters after cards are created
        initializeFilters();
        initializeThemeToggle();
        
    } catch (error) {
        const errorDiv = document.createElement("div");
        errorDiv.className = "error";
        errorDiv.textContent = `Error loading directories: ${error.message}`;
        list.appendChild(errorDiv);
    } finally {
        // Hide the loader
        loader.style.display = "none";
    }
}

// Start loading when page is ready
document.addEventListener('DOMContentLoaded', loadDirectories);
