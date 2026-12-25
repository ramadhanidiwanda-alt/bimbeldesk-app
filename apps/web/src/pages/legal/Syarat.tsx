import { useT } from '../../i18n';
import { Dokumen, Isi, Tautan } from './Dokumen';

export default function Syarat() {
  const kamus = useT();
  const t = kamus.legal;
  const a = t.syarat;
  document.title = kamus.umum.judulHalaman(a.judulHalaman);
  return <Dokumen judul={a.judul} ket={a.ket}>
      <h2>{a.penyedia.h}</h2>
      <p>{a.penyedia.p[0]}<Isi>{t.placeholder.usaha}</Isi>{a.penyedia.p[1]}</p>

      <h2>{a.sediakan.h}</h2>
      <p>{a.sediakan.p}</p>

      <h2>{a.tanggungJawab.h}</h2>
      <ul>{a.tanggungJawab.li.map(l => <li key={l}>{l}</li>)}</ul>

      <h2>{a.bayar.h}</h2>
      <p>{a.bayar.p}</p>

      <h2>{a.wa.h}</h2>
      <p>{a.wa.p}</p>

      <h2>{a.tersedia.h}</h2>
      <p>{a.tersedia.p}</p>

      <h2>{a.henti.h}</h2>
      <p>{a.henti.p}</p>

      <h2>{a.batas.h}</h2>
      <p>{a.batas.p}</p>

      <h2>{a.pribadi.h}</h2>
      <p>{a.pribadi.p[0]}<Tautan ke="/privasi">{a.pribadi.tautan}</Tautan>{a.pribadi.p[1]}</p>

      <h2>{a.kontak.h}</h2>
      <p>{a.kontak.p[0]}<Isi>{t.placeholder.kontak}</Isi>{a.kontak.p[1]}</p>
  </Dokumen>;
}
