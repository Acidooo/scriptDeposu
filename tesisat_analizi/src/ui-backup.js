// "Yedek" dialog: download an encrypted backup of all edits, open one (from the site's data/ folder or a file),
// and merge it into this browser after the user picks what to take. Uses the pinout library's key pair:
// sealing needs only the public key; opening needs the password (or the key remembered on this device).
import * as bk from './backup.js?v=v1.3.12';
import * as po from './pinout.js?v=v1.3.12';

const DATA_BASE = 'data/';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initBackup({ button }) {
  let site = null;               // { pub, key } of the site (pinouts.pub.json / pinouts.key.json), if there
  let siteText = null;           // text of data/yedek.enc.json, if the site has one
  let opened = null;             // { made, edits, fileText, diff }

  // runs inside the click itself, so the browser counts it as the user's own download
  function download(text, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function keys() {
    if (site?.key && site?.pub) return { pub: site.pub, key: site.key, onSite: true };
    const l = bk.loadLocalKeys();
    return l ? { ...l, onSite: false } : null;
  }
  const countLine = () => {
    const ks = Object.keys(bk.collectEdits());
    return ks.length ? ks.map((k) => esc(bk.labelOf(k))).join(' · ') : 'Bu tarayıcıda kayıtlı düzenleme yok.';
  };

  async function render() {
    let dlg = document.querySelector('#backupDlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'backupDlg'; document.body.appendChild(dlg); }
    const K = keys();
    const saved = await po.loadSavedKey();
    const fresh = siteText && bk.fp(siteText) !== bk.lastSyncedFile();
    const setupHtml = `<h4 style="margin:12px 0 4px">İlk kurulum (bir kez)</h4>
        <p class="muted">Tarayıcınız bir anahtar çifti üretir; gizli anahtar parolanızla kilitlenir. Aynı anahtar firma pinout kütüphanesini de açar, tek parola yeter. Parola hiçbir yere gönderilmez; unutursanız yedek açılmaz.</p>
        <div class="bkRow"><input type="password" id="bkPw1" placeholder="Parola" autocomplete="new-password"> <input type="password" id="bkPw2" placeholder="Parola (tekrar)" autocomplete="new-password">
          <button class="primary" id="bkSetup">Anahtarı oluştur</button></div>
        <div class="muted" id="bkPwNote"></div>`;
    const makeHtml = K ? `<h4 style="margin:12px 0 4px">Yedek al</h4>
        <div class="bkRow"><button class="primary" id="bkMake">Şifreli yedeği indir</button> <span class="muted">Parola gerekmez; yalnız sizin parolanız açar.</span></div>
        <p class="muted">Siteye koymak için indirilen <b>${bk.BACKUP_FILE}</b> dosyasını sohbette gönderin ya da GitHub'da sitenin <b>data</b> klasörüne yükleyin.${K.onSite ? '' : ` Anahtar dosyaları henüz sitede değil: iki dosyayı da indirip gönderin.`}</p>
        ${K.onSite ? '' : `<div class="bkRow"><button id="bkPub">1. pinouts.pub.json indir</button> <button id="bkKey">2. pinouts.key.json indir</button></div>`}` : '';
    const diffHtml = opened ? `
      <h4 style="margin:12px 0 4px">Yedek (${esc(opened.made.slice(0, 16).replace('T', ' '))}) ile bu tarayıcı arasındaki farklar</h4>
      ${opened.diff.length ? `<table class="grid"><thead><tr><th>Al</th><th>Düzenleme</th><th>Durum</th></tr></thead><tbody>
        ${opened.diff.map((d, i) => `<tr><td>${d.state === 'localOnly' ? '' : `<input type="checkbox" class="bkTake" data-i="${i}"${d.take ? ' checked' : ''}>`}</td><td>${esc(d.label)}</td><td>${
          d.state === 'new' ? 'Yalnız yedekte' : d.state === 'localOnly' ? 'Yalnız bu tarayıcıda (korunur)' : d.localChanged ? '<b>Bu tarayıcıda da değişmiş</b>; işaretlerseniz yedekteki yazılır' : 'Yedekte daha yeni'}</td></tr>`).join('')}</tbody></table>
        <div style="margin-top:6px"><button class="primary" id="bkApply">Seçilenleri al</button> <span class="muted">Sayfa yeniden yüklenir.</span></div>`
        : '<p class="muted">Yedek bu tarayıcıyla aynı.</p>'}` : '';
    const openHtml = `<h4 style="margin:12px 0 4px">Yedeği aç</h4>
        <div class="bkRow">${siteText ? `<span>${fresh ? '<b>Sitede yeni bir yedek var.</b>' : 'Sitede bir yedek var.'}</span>` : '<span class="muted">Sitede yedek yok.</span>'}
          <button id="bkPick">Dosyadan aç…</button><input type="file" id="bkFile" accept=".json" hidden></div>
        ${K ? (saved ? '<div class="bkRow"><span class="muted">Anahtar bu cihazda hatırlanıyor; parola gerekmez.</span> <button class="link" id="bkForget">Unut</button></div>'
          : `<div class="bkRow"><input type="password" id="bkPwOpen" placeholder="Parola" autocomplete="current-password">
            <label><input type="checkbox" id="bkRemember" checked> Bu cihazda hatırla</label></div>`) : '<p class="muted">Yedeği açmak için önce anahtar gerekir.</p>'}
        <div class="bkRow"><button id="bkOpen"${siteText && K ? '' : ' disabled'}>Sitedeki yedeği aç</button> <span class="muted" id="bkMsg"></span></div>`;
    dlg.innerHTML = `<div class="dlgHead"><b>Düzenlemelerin yedeği</b><button class="mini" data-close>Kapat</button></div>
      <div class="dlgBody" style="padding:10px 14px">
        <p class="muted">Konnektör açıklamaları, pinout'lar, gerilim kuralları, sigorta/röle bilgileri, opsiyonlar, geçişler ve FLRY-B tablosu bu tarayıcıda saklanır. Yedek hepsini şifreli tek dosyada toplar.</p>
        <p><b>Bu tarayıcıda:</b> ${countLine()}</p>
        ${K ? makeHtml : setupHtml}${openHtml}${diffHtml}</div>`;
    const $ = (q) => dlg.querySelector(q);
    const msg = (t) => { const m = $('#bkMsg'); if (m) m.textContent = t; };
    $('[data-close]').onclick = () => dlg.close();
    if ($('#bkPw1')) $('#bkPw1').oninput = () => { $('#bkPwNote').textContent = bk.passwordStrength($('#bkPw1').value).text; };
    if ($('#bkSetup')) $('#bkSetup').onclick = async () => {
      const p1 = $('#bkPw1').value, p2 = $('#bkPw2').value, note = $('#bkPwNote');
      if (p1 !== p2) { note.textContent = 'İki parola aynı değil.'; return; }
      $('#bkSetup').disabled = true; note.textContent = 'Anahtar üretiliyor…';
      try { await bk.setupKeys(p1); render(); }   // each key file gets its own button: browsers allow one download per click
      catch (err) { note.textContent = err.message; $('#bkSetup').disabled = false; }
    };
    if ($('#bkPub')) $('#bkPub').onclick = () => { download(K.pub, 'pinouts.pub.json'); $('#bkPub').textContent = '1. pinouts.pub.json indi ✓'; };
    if ($('#bkKey')) $('#bkKey').onclick = () => { download(K.key, 'pinouts.key.json'); $('#bkKey').textContent = '2. pinouts.key.json indi ✓'; };
    if ($('#bkMake')) $('#bkMake').onclick = async () => {
      try { const e = bk.collectEdits(); const text = await bk.encryptEdits(e, K.pub); bk.markSynced(e, text); download(text, bk.BACKUP_FILE); $('#bkMake').textContent = 'İndirildi'; }
      catch (err) { $('#bkMake').textContent = err.message; }
    };
    if ($('#bkForget')) $('#bkForget').onclick = async () => { await po.forgetKey(); render(); };
    const open = async (text) => {
      if (!K) { msg('Önce anahtar gerekir.'); return; }
      msg('Açılıyor…');
      try {
        let k = saved;
        if (!k) {
          const pw = $('#bkPwOpen')?.value || '';
          if (!pw) { msg('Parola girin.'); return; }
          k = await po.unlockKey(K.key, pw);
          if ($('#bkRemember')?.checked) await po.saveKey(k);
        }
        const r = await bk.decryptEdits(text, k);
        opened = { ...r, fileText: text, diff: bk.diffEdits(bk.collectEdits(), r.edits) };
        render();
      } catch (err) { msg(err.message); }
    };
    $('#bkOpen').onclick = () => siteText && open(siteText);
    $('#bkPick').onclick = () => $('#bkFile').click();
    $('#bkFile').onchange = async (e) => { const f = e.target.files[0]; if (f) open(await f.text()); };
    if ($('#bkApply')) $('#bkApply').onclick = () => {
      const ks = [...dlg.querySelectorAll('.bkTake:checked')].map((c) => opened.diff[Number(c.dataset.i)].key);
      bk.applyEdits(opened.edits, ks);
      bk.markSynced(bk.collectEdits(), opened.fileText);
      location.reload();
    };
    if (!dlg.open) dlg.showModal();
  }

  button.onclick = () => render();
  // find the site's keys and backup; offer a newer backup once per session
  Promise.all([po.checkSiteLibrary(DATA_BASE).catch(() => null), bk.fetchSiteBackup(DATA_BASE)]).then(([s, t]) => {
    site = s; siteText = t;
    const l = bk.loadLocalKeys();
    if (site?.pub && l && l.pub !== site.pub) bk.dropLocalKeys();           // the site's key wins
    if (!t || bk.fp(t) === bk.lastSyncedFile()) return;
    button.classList.add('has-new'); button.title = 'Sitede yeni bir yedek var';
    try { if (!sessionStorage.getItem('tesisat.backupAsked')) { sessionStorage.setItem('tesisat.backupAsked', '1'); render(); } } catch (e) { /* ignore */ }
  });
}
