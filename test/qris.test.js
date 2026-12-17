const test = require('node:test');
const assert = require('node:assert');
const q = require('../lib/qris');

// QRIS statis buatan untuk tes (bukan milik merchant sungguhan)
const body = q.tlv('00','01') + q.tlv('01','11') +
  q.tlv('26', q.tlv('00','ID.CO.QRIS.WWW') + q.tlv('01','ID1234567890123') + q.tlv('03','UMI')) +
  q.tlv('52','5812') + q.tlv('53','360') + q.tlv('58','ID') + q.tlv('59','TOKO CONTOH') +
  q.tlv('60','JAKARTA') + q.tlv('61','12345') + '6304';
const STATIC = body + q.crc16(body);

test('crc16 sesuai CCITT-FALSE', () => assert.strictEqual(q.crc16('123456789'), '29B1'));
test('validasi QRIS statis', () => assert.ok(q.validate(STATIC)));
test('CRC salah ditolak', () => assert.throws(() => q.validate(STATIC.slice(0, -1) + (STATIC.endsWith('0') ? '1' : '0'))));
test('ubah ke dinamis dengan nominal', () => {
  const d = q.toDynamic(STATIC, 406513);
  const tags = q.validate(d);
  assert.strictEqual(tags.find(t => t.id === '01').value, '12');
  assert.strictEqual(tags.find(t => t.id === '54').value, '406513');
  const ids = tags.map(t => t.id);
  assert.ok(ids.indexOf('54') > ids.indexOf('53') && ids.indexOf('54') < ids.indexOf('58'));
  assert.strictEqual(ids.at(-1), '63');
  assert.strictEqual(q.merchantName(d), 'TOKO CONTOH');
});
test('nominal lama diganti', () => {
  const d = q.toDynamic(q.toDynamic(STATIC, 1000), 2500);
  assert.strictEqual(q.validate(d).filter(t => t.id === '54').length, 1);
  assert.strictEqual(q.parse(d).find(t => t.id === '54').value, '2500');
});
module.exports = { STATIC };
