// Session activity notes and photos (attendance screen, parent portal) and students' birthdays
// (date of birth field, "Birthdays today" on Home). Every key here must also exist in ../id/kegiatan.ts.
export const kegiatan = {
  absen: {
    judul: 'Class activity',
    ket: 'A short note and up to 3 photos. Parents of students marked present see them on their parent page.',
    catatan: 'What did the class do today?',
    catatanPetunjuk: 'E.g. practised fractions with paper cut-outs. Optional.',
    simpan: 'Save note',
    tersimpan: 'Activity note saved.',
    foto: 'Photos',
    fotoN: (n: number, maks: number) => `${n} of ${maks}`,
    tambahFoto: 'Add photo',
    fotoDitambah: 'Photo added.',
    hapusFoto: 'Delete photo',
    hapusJudul: 'Delete this photo?',
    hapusPesan: 'Parents will no longer see it.',
    yaHapus: 'Delete',
    fotoDihapus: 'Photo deleted.',
    fotoKe: (n: number) => `Activity photo ${n}`,
    belumBisa: 'Notes and photos can be added once the session has started.',
    galatGambar: {
      bukanGambar: 'Choose a photo (JPG, PNG or WebP).',
      gagalBaca: 'This photo could not be read. Try another one.',
      terlaluBesar: 'This photo is too large even after shrinking. Try another one.',
    },
  },
  portal: {
    judul: 'Activity',
    fotoKe: (n: number) => `Activity photo ${n}`,
  },
  ulangTahun: {
    label: 'Date of birth (optional)',
    petunjuk: 'Used for the birthday greeting.',
    hapus: 'Clear',
    judul: 'Birthdays today',
    umur: (n: number) => `Turns ${n} today`,
  },
};
