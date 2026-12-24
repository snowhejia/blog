// Guestbook page: lists messages, posts new ones, and lets the admin delete.
const $ = (selector) => document.querySelector(selector);
const grid = $('#guest-grid'),
  status = $('#guest-status');
let admin = false,
  messages = [];

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ').');
  return data;
}
const when = (t) =>
  new Date(t).toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

// Each message is a tile in the grid; longer ones take two columns.
function draw() {
  grid.querySelectorAll('.note').forEach((el) => el.remove());
  grid.append(
    ...messages.map((m) => {
      const note = document.createElement('div'),
        text = document.createElement('p'),
        foot = document.createElement('div'),
        name = document.createElement('strong'),
        time = document.createElement('time');
      note.className = 'tile note' + (m.text.length > 140 ? ' wide' : '');
      text.textContent = m.text;
      foot.className = 'who';
      name.textContent = m.name;
      time.textContent = when(m.at);
      foot.append(name, time);
      if (admin) {
        const del = document.createElement('button');
        del.textContent = 'Delete';
        del.onclick = async () => {
          try {
            await api('DELETE', '/api/guestbook/' + m.id);
            messages = messages.filter((x) => x !== m);
            draw();
          } catch (error) {
            status.textContent = error.message;
          }
        };
        foot.append(del);
      }
      note.append(text, foot);
      return note;
    }),
  );
}

$('#guest-form').onsubmit = async (e) => {
  e.preventDefault();
  const button = $('#guest-form button');
  button.disabled = true;
  status.textContent = 'Sending…';
  try {
    const saved = await api('POST', '/api/guestbook', {
      name: $('#guest-name').value,
      text: $('#guest-text').value,
      website: $('#guest-website').value,
    });
    if (saved.id) messages.unshift(saved);
    $('#guest-text').value = '';
    status.textContent = 'Thanks for writing.';
    draw();
  } catch (error) {
    status.textContent = error.message;
  }
  button.disabled = false;
};

// The picture beside the compose box. The admin clicks it to upload or replace it.
function initMascot(picture) {
  const box = $('.mascot'),
    img = $('.mascot img'),
    del = $('.mascot .del'),
    picker = document.createElement('input');
  const show = (url) => {
    const ok = /^(https?:\/\/|\/(?!\/))/.test(url || '');
    ok ? (img.src = url) : img.removeAttribute('src');
    img.hidden = !ok;
    del.hidden = !ok || !admin;
    box.hidden = !ok && !admin; // visitors see nothing until a picture is set
    box.classList.toggle('empty', !ok);
    box.classList.toggle('editable', admin);
  };
  const save = async (url) => {
    try {
      await api('PUT', '/api/settings/message', { value: { picture: url } });
      show(url);
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message;
    }
  };
  show(picture);
  if (!admin) return;
  picker.type = 'file';
  picker.accept = 'image/png,image/jpeg,image/webp,image/gif';
  box.title = 'Change this picture';
  box.onclick = (e) => e.target !== del && picker.click();
  del.onclick = () => save('');
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    status.textContent = 'Uploading the picture…';
    try {
      const res = await fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      await save(data.url);
    } catch (error) {
      status.textContent = error.message;
    }
    picker.value = '';
  };
}

api('GET', '/api/guestbook')
  .then((data) => {
    admin = data.admin;
    messages = data.messages;
    draw();
    initMascot(data.picture);
  })
  .catch((error) => (status.textContent = 'Could not load the messages. ' + error.message));
