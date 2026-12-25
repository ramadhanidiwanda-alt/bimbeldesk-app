// API keys and webhooks in Settings, and the public documentation page at /docs/api.
const galatKirim = {
  STATUS_HTTP: 'Your server answered with an error', PENGALIHAN: 'Your server redirected; use the final address', WAKTU_HABIS: 'No answer within 10 seconds', TLS_GAGAL: 'The certificate is not valid',
  TIDAK_TERSAMBUNG: 'Could not connect', DNS_GAGAL: 'The host name was not found', ALAMAT_DITOLAK: 'The address is not on the public internet', DIMATIKAN: 'The webhook was switched off',
  DIJEDA: 'The webhook was paused', PEMILIK_BERGANTI: 'The owner changed; save the webhook again', PAKET_BERAKHIR: 'The Pro plan ended',
  RAHASIA_TIDAK_TERBACA: 'The signing secret can no longer be read; make a new one', GALAT_DALAM: 'Something went wrong on our side',
} as Record<string, string>;
const peristiwa = {
  'student.created': 'Student added', 'attendance.recorded': 'Attendance recorded or corrected', 'invoice.created': 'Invoice issued', 'invoice.cancelled': 'Invoice cancelled', 'payment.recorded': 'Payment recorded',
  'payment.cancelled': 'Payment cancelled', 'report.approved': 'Monthly report approved', 'report_card.published': 'Report card published', 'report_card.withdrawn': 'Report card withdrawn', 'webhook.test': 'Test',
} as Record<string, string>;

export const apiPublik = {
  bagian: { api: { label: 'API & webhooks', ket: 'Build your own dashboard or website on your institution\'s data.' } },
  /** One label per area of AREA_API (packages/modules/src/kunci-api.ts). */
  area: {
    students: 'Students', guardians: 'Guardians and their phone numbers', programs: 'Programs', packages: 'Packages', classes: 'Weekly classes', sessions: 'Sessions', attendance: 'Attendance and notes',
    invoices: 'Invoices', payments: 'Payments', tutor_fees: 'Tutor fees', reports: 'Monthly reports', tryouts: 'Tryouts', finance: 'Finance summary', grades: 'School grades and report cards',
  } as Record<string, string>,
  /** What "Change" of an area also does, beyond its name. Shown under the area in the key form and in the documentation. */
  areaTulis: {
    students: 'Change also adds guardians, or links to one with the same phone number.', guardians: 'Change also decides which phone number gets bills and reports.',
    packages: 'Change also issues invoices, which can be sent to the guardian on WhatsApp.', invoices: 'New invoices can be sent to the guardian on WhatsApp.', payments: 'Receipts can be sent to the guardian on WhatsApp.',
    attendance: "Change also uses up sessions of the student's package.", reports: 'Approving shows the report to the guardian and can send it on WhatsApp.',
    grades: 'Change also moves the final grades that the next report card will show. Published report cards stay as they are.',
  } as Record<string, string>,
  peristiwa,
  galatKirim,
  peringatan: 'Keep keys on your own server. Never put one in a web page or a phone app: anyone who opens it can copy the key and see your students\' data. Requests from a browser are refused.',
  bacaDocs: 'Read the documentation',
  pro: 'The API and webhooks are part of Pro.', lihatPro: 'See Pro', demo: 'Not available in the demo. Sign up to make a key.', hanyaPemilik: 'Only the owner can manage the API.',
  salin: 'Copy', tersalin: 'Copied.', gagalSalin: 'Could not copy. Select the text and copy it yourself.', sekali: 'You see this only once. Store it somewhere safe now.', sudahSimpan: 'I have stored it',
  batal: 'Cancel', simpan: 'Save',
  kunci: {
    judul: 'API keys', ket: 'Each key can do only what you tick, and works as long as you own this institution.', baru: 'New key', kosong: 'No keys yet', kosongKet: 'Make one for each program that uses your data, so you can stop them one by one.',
    nama: 'Name', namaKet: 'Where will you use it? For example: Website dashboard.', berlaku: 'Works for', selamanya: 'No end date', hari: (n: number) => `${n} days`,
    akses: 'Access', aksesKet: 'Give only what the program needs. Change includes Read, because every change answers with the row.', bacaSemua: 'Read everything', kosongkan: 'Clear', baca: 'Read', tulis: 'Change',
    bacaDari: (a: string) => `Read: ${a}`, tulisDari: (a: string) => `Change: ${a}`, pilihDulu: 'Tick at least one.', buat: 'Make key', jadiJudul: 'Your new key', label: 'API key',
    status: { aktif: 'Works', dicabut: 'Revoked', kedaluwarsa: 'Expired', pemilik_berganti: 'Owner changed' } as Record<string, string>,
    dibuat: (t: string) => `Made ${t}`, dipakai: (t: string) => `Last used ${t}`, belumDipakai: 'Never used', sampai: (t: string) => `Until ${t}`, izin: (n: number) => `${n} ${n === 1 ? 'permission' : 'permissions'}`,
    cabut: 'Revoke', cabutLabel: (n: string) => `Revoke ${n}`, cabutPesan: (n: string) => `Revoke "${n}"? Every program that uses it stops working at once. This cannot be undone.`, cabutYa: 'Revoke key', dicabutToast: 'Key revoked.',
    lama: (n: number) => `${n} that no longer ${n === 1 ? 'works' : 'work'}`,
  },
  webhook: {
    judul: 'Webhooks', ket: 'We call your server when something happens, so it does not have to keep asking.', baru: 'New webhook', kosong: 'No webhooks yet', kosongKet: 'You need an address on your own server that starts with https.',
    mati: 'Webhooks are not switched on for this server yet.', url: 'Address', urlKet: 'Starts with https:// and is reachable from the internet.', pilih: 'Tell me about', pilihDulu: 'Tick at least one.', buat: 'Make webhook',
    ubah: 'Edit', ubahJudul: 'Edit webhook', jadiJudul: 'Signing secret', jadiKet: 'Your server uses it to check that a call really comes from us.', label: 'Signing secret', tersimpan: 'Webhook saved.',
    status: { aktif: 'On', mati: 'Off', dijeda: 'Paused after failures', pemilik_berganti: 'Owner changed' } as Record<string, string>,
    dijedaKet: 'It failed for three days, so we stopped calling. Fix your server, send a test, then switch it on.', pemilikKet: 'Someone else made this webhook. Switch it on to take it over.',
    uji: 'Send a test', ujiBerhasil: 'Your server answered. The webhook works.', ujiGagal: (g: string) => `The test failed: ${g}.`, nyalakan: 'Switch on', matikan: 'Switch off', dinyalakan: 'Webhook switched on.', dimatikan: 'Webhook switched off.',
    rahasia: 'New secret', rahasiaPesan: 'Make a new signing secret? The old one stops at once, so change it on your server right after this.', rahasiaYa: 'Make a new secret',
    hapus: 'Delete', hapusPesan: 'Delete this webhook and its delivery log? This cannot be undone.', hapusYa: 'Delete webhook', dihapus: 'Webhook deleted.',
    log: 'Deliveries', logJudul: 'Deliveries', logKet: 'The latest 100, kept for 30 days.', logKosong: 'Nothing sent yet', logKosongKet: 'Send a test to see the first line here.',
    statusKirim: { antre: 'Waiting', terkirim: 'Delivered', gagal: 'Failed', batal: 'Cancelled' } as Record<string, string>,
    percobaan: (n: number) => `${n} ${n === 1 ? 'attempt' : 'attempts'}`, berikutnya: (t: string) => `Next try ${t}`, kode: (n: number) => `Answer ${n}`, ulangi: 'Send again', ulangiLabel: (j: string, t: string) => `Send again: ${j}, ${t}`,
    ulangan: 'Sent again by hand', ulangBerhasil: 'Delivered.', aksiUntuk: (u: string) => `Webhook ${u}`,
  },
  docs: {
    judul: 'API documentation', ket: 'Read and record your institution\'s data from your own server.', isi: 'On this page', kembali: 'Back to the app', salinKode: 'Copy code',
    bagian: { mulai: 'Quick start', auth: 'Authentication', daftar: 'Lists and changes', galat: 'Errors', batas: 'Limits', webhook: 'Webhooks', rujukan: 'All requests' },
    mulai: {
      satu: 'In the app, open Settings, then API & webhooks, and make a key. The owner does this; with billing on it needs Pro.', dua: 'Put the key in an environment variable on your server, never in the page itself.', tiga: 'Ask for your students:',
      lalu: 'The same in JavaScript, on Node 20 or newer:', spek: 'For tools and code generators: the OpenAPI 3.1 document',
    },
    auth: {
      p1: 'Send the key with every request in the Authorization header. A key belongs to one institution, so you never send an institution id.',
      p2: 'Each key has scopes such as students:read or payments:write. A request outside them gets the code missing_scope, and the answer names the scope it needs. A write scope only works together with the read scope of the same area, because a change answers with the row it changed.',
      p3: 'A key stops working when you revoke it, when its end date passes, when the person who made it no longer owns the institution, or while the institution has no Pro plan.',
      tulisKet: 'What it also does',
      tulisJudul: 'Write scopes that do more than their name says',
      browserJudul: 'Not from a browser', browser: 'Requests from a web page are refused, even with a good key. A key in a page can be read by every visitor, and it opens the data of children and their parents. Let your page ask your own server, and let that server ask us.',
    },
    daftar: {
      p1: 'Every list gives data and next_cursor. Send next_cursor back as cursor to get the next page, until it is null. A page holds 50 rows, or up to 100 with limit. Rows you change so that they no longer match your filter do not disturb the next page. Past sessions are only the ones that already exist; weekly classes appear from today on.',
      p2: 'Money is in whole rupiah. Dates are YYYY-MM-DD in your institution\'s time zone; moments are in UTC. New fields may be added at any time, so ignore the ones you do not know.',
      p3: 'To keep a copy in step, ask students, guardians, attendance and payments with updated_since. A student also counts as changed when the guardian is renamed, and a guardian when a student is added. Attendance and payments do not count as changed when only a name or class title shown in them changes: take names from the student. Deleting is not possible through the API; cancel instead.',
      nilaiJudul: 'Grades and report cards',
      nilai1: 'These are the school results of children. Give grades:read only to a program that needs them, show them only to people who may see them, and keep no copy longer than you need.',
      nilai2: 'A school class has its own students, each with a roster_id; student_id is null when the student is not linked to one under /students. A final grade is null until every score that counts is there. Report cards are the published ones, as they were on that day; drafts are not in the API. A card the school withdraws disappears here too: if you keep copies, listen to report_card.withdrawn and delete the one with that report_card_id. A new revision replaces every earlier card with the same class_id and roster_id; when it is for another student, you also get report_card.withdrawn for the earlier one.',
      nilai3: 'To save scores, send each one with the version you last read. If a teacher changed it in the meantime, it is not overwritten: it comes back in conflicts with its present value, also when the answer is 200. Students who left the class in the meantime are listed in skipped, and the others are saved. Classes, subjects and publishing are managed in the app.',
      p4: 'When you record something, send an Idempotency-Key with a new value for each action. If the connection drops, send the same request again with the same value: you get the first answer, and nothing is recorded twice. We remember it for 24 hours.',
    },
    galat: {
      p1: 'Every error has the same shape. Decide on code, not on message, and quote request_id when you ask us for help.', kode: 'Code', arti: 'What to do',
      daftar: [
        ['400', 'invalid_request', 'Look at details.fields: it names each field that is wrong.'], ['401', 'missing_key, invalid_key', 'Check the Authorization header and that the whole key was copied.'],
        ['401', 'key_revoked, key_expired, key_owner_changed', 'Make a new key in Settings.'], ['403', 'browser_not_allowed', 'Move the request to your server.'], ['403', 'missing_scope', 'Make a key with the scope in details.required.'],
        ['403', 'plan_required', 'The institution has no Pro plan at the moment.'], ['404', 'not_found', 'Nothing with this id in your institution.'], ['409', 'conflict, and others', 'The data does not allow this now, for example an invoice that is already paid.'],
        ['422', 'idempotency_key_reused', 'Use a new Idempotency-Key for a different request.'], ['429', 'rate_limited, too_many_bad_keys', 'Wait the number of seconds in Retry-After.'], ['500', 'internal_error', 'Try again later with the same Idempotency-Key.'],
      ] as [string, string, string][],
    },
    batas: { p1: 'Each key may send 120 requests per minute. Every answer says where you are in RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset (seconds). Past the limit you get 429 with Retry-After.', p2: 'A list gives at most 100 rows, sessions at most 31 days at a time, and a body may be up to 1 MB. An institution can have 20 working keys.' },
    webhook: {
      p1: 'Make a webhook in Settings and choose the events. We send a POST with a small JSON body: ids and key facts, no names or phone numbers. Ask the API for the rest.', peristiwa: 'Event', kapan: 'When',
      p2: 'Answer with any 2xx status within 10 seconds, and do slow work afterwards. Otherwise we try again after 1 minute, 5 minutes, 30 minutes, 2, 6, 12 and 24 hours. An endpoint that only fails for three days is paused.',
      p3: 'The same event can arrive more than once, and events can arrive out of order. Remember the id of each event you handled and skip repeats.',
      cekJudul: 'Check the signature', p4: 'Anyone can send a request to your address. The header BimbelDesk-Signature proves it is ours: it holds the time and an HMAC-SHA256 of the time, a dot and the raw body, made with your signing secret. Refuse calls older than five minutes.',
      p5: 'The address must use https on the normal port with a valid certificate, and be reachable from the internet. We do not follow redirects.',
    },
    rujukan: { lembaga: 'Institution', dasar: 'Every path below comes after', ket: 'Made from the same definitions the server uses, so it is always up to date.', memuat: 'Loading the list of requests', cakupan: 'Scope', tanpaCakupan: 'any key', saring: 'Filters', isian: 'Body', wajib: 'required', kode: 'Error codes', ketNama: 'Descriptions in the document itself are in English.' },
    /** Title per request (operationId) in this language; empty = the English one from the OpenAPI document. */
    rute: {} as Record<string, string>,
  },
};
