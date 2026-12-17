// Ubah QRIS statis (dari aplikasi merchant Anda) menjadi QRIS dinamis
// yang sudah berisi nominal. Format QRIS = EMVCo TLV: [id 2 digit][panjang 2 digit][nilai].

function crc16(str) {
  // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parse(str) {
  const out = [];
  let i = 0;
  while (i < str.length) {
    const id = str.slice(i, i + 2);
    const len = Number(str.slice(i + 2, i + 4));
    if (!/^\d\d$/.test(id) || Number.isNaN(len)) throw new Error('QRIS tidak valid di posisi ' + i);
    const value = str.slice(i + 4, i + 4 + len);
    if (value.length !== len) throw new Error('QRIS terpotong pada tag ' + id);
    out.push({ id, value });
    i += 4 + len;
  }
  return out;
}

const tlv = (id, value) => id + String(value.length).padStart(2, '0') + value;

function validate(str) {
  const s = String(str).trim();
  const tags = parse(s);
  const crc = tags.find(t => t.id === '63');
  if (!crc) throw new Error('QRIS tidak punya CRC (tag 63)');
  if (crc16(s.slice(0, -4)) !== crc.value.toUpperCase()) throw new Error('CRC QRIS tidak cocok, salin ulang string QRIS Anda');
  return tags;
}

function merchantName(str) {
  return parse(String(str).trim()).find(t => t.id === '59')?.value || '';
}

function toDynamic(staticQris, amount) {
  const amt = Math.round(Number(amount));
  if (!(amt > 0)) throw new Error('Nominal harus lebih dari 0');
  let tags = validate(staticQris)
    .filter(t => !['54', '55', '56', '57', '63'].includes(t.id)) // buang nominal/tip lama & CRC
    .map(t => (t.id === '01' ? { id: '01', value: '12' } : t)); // 11 = statis, 12 = dinamis
  tags.push({ id: '54', value: String(amt) });
  tags.sort((a, b) => Number(a.id) - Number(b.id));
  const body = tags.map(t => tlv(t.id, t.value)).join('') + '6304';
  return body + crc16(body);
}

module.exports = { crc16, parse, validate, toDynamic, merchantName, tlv };
