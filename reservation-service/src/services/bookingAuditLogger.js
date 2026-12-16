const records = [];

function accepted(fields) {
  const entry = { outcome: 'accepted', ...fields };
  records.push(entry);
  console.log(JSON.stringify(entry));
}

function rejected(fields) {
  const entry = { outcome: 'rejected', ...fields };
  records.push(entry);
  console.log(JSON.stringify(entry));
}

function _reset() {
  records.length = 0;
}

function _records() {
  return records;
}

module.exports = { accepted, rejected, _reset, _records };
