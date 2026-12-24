// Guestbook page: lists messages, posts new ones, and lets the admin delete.
const $ = (selector) => document.querySelector(selector);
const list = $('#guest-list'),
  status = $('#guest-status'),
  count = $('#guest-count');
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

function draw() {
  count.textContent = messages.length
    ? messages.length + (messages.length === 1 ? ' message' : ' messages')
    : 'No messages yet. Be the first.';
  list.replaceChildren(
    ...messages.map((m) => {
      const note = document.createElement('div'),
        head = document.createElement('div'),
        name = document.createElement('strong'),
        time = document.createElement('time'),
        text = document.createElement('p');
      note.className = 'note';
      head.className = 'who';
      name.textContent = m.name;
      time.textContent = when(m.at);
      text.textContent = m.text;
      head.append(name, time);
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
        head.append(del);
      }
      note.append(head, text);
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

api('GET', '/api/guestbook')
  .then((data) => {
    admin = data.admin;
    messages = data.messages;
    draw();
  })
  .catch((error) => (count.textContent = 'Could not load the messages. ' + error.message));
