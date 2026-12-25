// The institution's own AI key (BYOK): the Settings section, and the notices where AI is used.
export const kunciAi = {
  bagian: { label: 'Own AI key', ket: 'Optional. Let the AI features run on your own account with an AI company.' },
  apa: {
    judul: 'What is this?',
    p: 'AI in BimbelDesk normally runs on our account and may use AI credit. If you have your own account with an AI company, you can store its key here. The AI features then use your account instead.',
    li: [
      'No AI credit and no free monthly uses are taken in BimbelDesk.',
      'The AI company bills you directly, at its own prices. Set a spending limit in your account there.',
      'The company receives the text we send: question text and topics, and for monthly reports the student\'s first name, attendance, topics, scores and session notes. Phone numbers and emails in the notes are removed.',
      'If your key stops working, we tell you. We never switch to AI credit without asking.',
    ],
    kunci: 'A key is a long secret code, like a password for apps. You make it on the website of the AI company, then paste it here. We store it encrypted and only ever show the last four characters.',
  },
  ambilKunci: (nama: string) => `Get a key at ${nama}`,
  anthropicWorkspace: 'Use a key for one workspace: when you create it, set Scope to a workspace, not to the whole organization. A key for the whole organization is refused.',
  form: {
    judulBaru: 'Add your key', judulGanti: 'Replace or change', penyedia: 'AI company', kunci: 'Key',
    kunciKet: 'Paste the whole key. It is not shown again after you save.', kunciTetap: (empat: string) => `Leave empty to keep the key ending in ${empat}.`,
    model: 'Model', modelKet: 'The name of the AI model, exactly as the company writes it. Type it, or fetch the list with your key.',
    saran: 'Examples', ambilDaftar: 'Fetch model list', daftarAda: (n: number) => `${n} models found. Start typing to choose one.`, daftarKosong: 'No models found for this key. Type the name instead.',
    uji: 'Test connection', simpan: 'Save key', simpanUbah: 'Save changes', batal: 'Cancel',
    kunciSalah: 'Check the key: at least 16 characters, without spaces.', modelSalah: 'Fill in the model name, without spaces.',
  },
  tersimpan: {
    judulMati: 'Your key is stored, but not used', ketMati: 'Own AI keys are switched off on our side at the moment. You can remove your key here.',
    judul: 'Your key is in use', ket: 'All AI features of this institution use this key.', penyedia: 'AI company', model: 'Model', kunci: 'Key', berakhir: (empat: string) => `ends in ${empat}`,
    diubah: 'Saved', bulanIni: 'Uses this month', ganti: 'Replace or change', hapus: 'Remove key',
    hapusJudul: 'Remove your AI key?', hapusPesan: 'We delete the key. AI features then use the AI of BimbelDesk again, with its free uses and credit. The key itself stays active at the AI company until you delete it there.', hapusYa: 'Remove key',
  },
  ujiBerhasil: 'Connected. The key and the model work.', disimpan: 'AI key saved', dihapus: 'AI key removed',
  masalah: 'The last use of this key failed.',
  // Where AI is used
  dipakai: (nama: string) => `Uses your institution's own AI key (${nama}). No AI credit is taken.`,
  spandukPeriksa: 'Your AI company did not accept the last request, so AI wrote nothing that time.',
  spanduk: 'Your own AI key is not working, so AI cannot be used now and new report drafts get the standard text.', perbaiki: 'Check the key',
  laporan: {
    kredit: 'Evaluation paragraphs written by AI use 1 AI credit each. Without credit, the standard text is used.',
    bimbeldesk: 'Evaluation paragraphs are written by the AI of BimbelDesk.',
    gagal: 'Your institution\'s own AI key is not working, so the standard text is used in new drafts.',
    gagalSementara: 'The last use of your institution\'s own AI key failed, so some drafts may have the standard text.',
    ulangSementara: 'This usually passes by itself. Create the drafts again later to have AI write them.',
    ulang: 'When it works again, create the drafts again to have AI write them.', mintaPemilik: 'Ask the owner to check it in Settings.',
  },
};
