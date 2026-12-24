// Reads the title, artist and cover picture embedded in an audio file.
// Understands ID3v2 tags (the usual case for MP3). For anything else it falls
// back to the file name, treating "Artist - Title" as two parts.
async function readAudioTags(file) {
  const tags = { title: '', artist: '', cover: null };
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      const size = ((head[6] & 127) << 21) | ((head[7] & 127) << 14) | ((head[8] & 127) << 7) | (head[9] & 127);
      const body = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
      parseId3(body, head[3], head[5], tags);
    }
  } catch {
    // An unreadable tag is not an error: the file name is used instead.
  }
  if (!tags.title) {
    const name = file.name.replace(/\.[^.]+$/, '');
    const cut = name.indexOf(' - ');
    if (cut > 0 && !tags.artist) {
      tags.artist = name.slice(0, cut).trim();
      tags.title = name.slice(cut + 3).trim();
    } else {
      tags.title = name.trim();
    }
  }
  return tags;
}

function parseId3(data, version, flags, tags) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const old = version === 2; // ID3v2.2 uses three-letter frame names and sizes
  const synchsafe = (at) => ((data[at] & 127) << 21) | ((data[at + 1] & 127) << 14) | ((data[at + 2] & 127) << 7) | (data[at + 3] & 127);
  let at = 0;
  if (!old && flags & 0x40) at += version === 4 ? synchsafe(0) : view.getUint32(0) + 4; // extended header
  const headerSize = old ? 6 : 10;
  while (at + headerSize <= data.length && data[at] !== 0) {
    const id = String.fromCharCode(...data.subarray(at, at + (old ? 3 : 4)));
    const size = old
      ? (data[at + 3] << 16) | (data[at + 4] << 8) | data[at + 5]
      : version === 4
        ? synchsafe(at + 4)
        : view.getUint32(at + 4);
    const start = at + headerSize;
    if (size <= 0 || start + size > data.length) break;
    const frame = data.subarray(start, start + size);
    if (id === 'TIT2' || id === 'TT2') tags.title = tags.title || id3Text(frame);
    else if (id === 'TPE1' || id === 'TP1') tags.artist = tags.artist || id3Text(frame);
    else if ((id === 'APIC' || id === 'PIC') && !tags.cover) tags.cover = id3Picture(frame, old);
    at = start + size;
  }
}

// Text frames start with one byte naming their encoding.
function id3Decode(encoding, bytes) {
  if (encoding === 1) return new TextDecoder('utf-16').decode(bytes);
  if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes);
  if (encoding === 3) return new TextDecoder('utf-8').decode(bytes);
  // "Latin-1" in name only: files tagged in Chinese often hold UTF-8 or GBK here.
  for (const label of ['utf-8', 'gbk']) {
    try {
      return new TextDecoder(label, { fatal: true }).decode(bytes);
    } catch {}
  }
  return new TextDecoder('latin1').decode(bytes);
}
const id3Text = (frame) => id3Decode(frame[0], frame.subarray(1)).replace(/\0+/g, ' ').trim();

function id3Picture(frame, old) {
  const encoding = frame[0];
  let at = 1,
    type;
  if (old) {
    const format = String.fromCharCode(...frame.subarray(1, 4)).toUpperCase();
    type = format === 'PNG' ? 'image/png' : 'image/jpeg';
    at = 4;
  } else {
    const end = frame.indexOf(0, at);
    type = String.fromCharCode(...frame.subarray(at, end)).toLowerCase();
    at = end + 1;
  }
  at += 1; // picture type
  // Skip the description, which ends with a one- or two-byte zero.
  if (encoding === 1 || encoding === 2) {
    while (at + 1 < frame.length && (frame[at] !== 0 || frame[at + 1] !== 0)) at += 2;
    at += 2;
  } else {
    while (at < frame.length && frame[at] !== 0) at++;
    at += 1;
  }
  const bytes = frame.subarray(at);
  // Trust the image's own signature over the declared type.
  if (bytes[0] === 0x89 && bytes[1] === 0x50) type = 'image/png';
  else if (bytes[0] === 0xff && bytes[1] === 0xd8) type = 'image/jpeg';
  else if (bytes[0] === 0x52 && bytes[8] === 0x57) type = 'image/webp';
  else if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type)) return null;
  return bytes.length ? new Blob([bytes], { type }) : null;
}
