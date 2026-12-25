import { useT } from '../../i18n';
import { Dokumen, Isi, Tautan } from './Dokumen';

export default function Privasi() {
  const kamus = useT();
  const t = kamus.legal;
  const a = t.privasi;
  document.title = kamus.umum.judulHalaman(a.judulHalaman);
  return <Dokumen judul={a.judul} ket={a.ket}>
      <h2>{a.siapa.h}</h2>
      <p>{a.siapa.p[0]}<Isi>{t.placeholder.usaha}</Isi>{a.siapa.p[1]}</p>

      <h2>{a.data.h}</h2>
      <ul>{a.data.li.map(l => <li key={l}>{l}</li>)}</ul>
      <p>{a.data.p}</p>

      <h2>{a.untuk.h}</h2>
      <p>{a.untuk.p}</p>

      <h2>{a.wa.h}</h2>
      <p>{a.wa.p}</p>

      <h2>{a.ai.h}</h2>
      <p>{a.ai.p}</p>

      <h2>{a.bayar.h}</h2>
      <p>{a.bayar.p}</p>

      <h2>{a.portal.h}</h2>
      <p>{a.portal.p}</p>
      <p>{t.bahasaCatatan}</p>

      <h2>{a.simpan.h}</h2>
      <p>{a.simpan.p}</p>

      <h2>{a.hak.h}</h2>
      <p>{a.hak.p[0]}<Isi>{t.placeholder.kontak}</Isi>{a.hak.p[1]}</p>

      <h2>{a.aman.h}</h2>
      <p>{a.aman.p}</p>

      <h2>{a.ubah.h}</h2>
      <p>{a.ubah.p[0]}<Tautan ke="/syarat">{a.ubah.tautan}</Tautan>{a.ubah.p[1]}</p>
  </Dokumen>;
}
