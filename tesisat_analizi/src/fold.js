// Search matching that ignores Turkish letter forms: drawings are mostly written in plain ASCII capitals
// ("SILECEK", "SASE", "KONNEKTOR"), people type Turkish ("sile", "şase", "konnektör").
// fold(): no case, ı/i/I/İ the same, ş=s ğ=g ç=c ö=o ü=u (and other accents dropped).
// foldKeepCase(): the same letter folding but upper and lower case stay apart (for the "Aa" switch).
const DOTLESS = /[ıİ]/g;
const strip = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function foldKeepCase(v) {
  return strip(String(v ?? '').replace(DOTLESS, (c) => (c === 'ı' ? 'i' : 'I')));
}
export function fold(v) {
  return foldKeepCase(v).toLowerCase();
}
