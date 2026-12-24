// Hejia's personal site: front end.
// All content comes from the server (/api/state). In admin mode every module
// can be edited in place; see EDITORS below for the editable fields.
const $ = (selector, el = document) => el.querySelector(selector);
let state;
let music;
// Player icons are drawn as SVG: on iPhones the text characters ▶ and ◀ turn into emoji.
const ICON_PLAY = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
const ICON_PAUSE = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
const wave = $('#wave');

const isAdmin = () => document.body.classList.contains('admin');
// Only allow links and media that are site-relative or http(s).
const safeUrl = (u) => (/^(https?:\/\/|\/(?!\/))/.test(u || '') ? u : '');
// Shows an image, or hides the element when there is none yet.
function setImage(img, url) {
  const src = safeUrl(url);
  src ? (img.src = src) : img.removeAttribute('src');
  img.hidden = !src;
}

async function api(method, url, body) {
  const isFile = body instanceof Blob;
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': isFile ? body.type : 'application/json' },
    body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ').');
  return data;
}

// Audio the server stores as it is. Anything else (for example a .qta voice memo
// from a Mac) is decoded in the browser and uploaded as WAV, which plays everywhere.
const AUDIO_TYPES = [
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/flac',
];
async function playableAudio(file) {
  if (AUDIO_TYPES.includes(file.type)) return file;
  let audio;
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    audio = await context.decodeAudioData(await file.arrayBuffer());
    context.close();
  } catch {
    throw new Error('This browser cannot read “' + file.name + '”. Export it as M4A or MP3 and try again.');
  }
  const channels = Math.min(audio.numberOfChannels, 2),
    frames = audio.length,
    bytes = frames * channels * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const ascii = (at, text) => [...text].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, bytes, true);
  const data = Array.from({ length: channels }, (_, c) => audio.getChannelData(c));
  for (let i = 0, at = 44; i < frames; i++) {
    for (let c = 0; c < channels; c++, at += 2) {
      const sample = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(at, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
  }
  return new File([view], file.name.replace(/\.[^.]+$/, '') + '.wav', { type: 'audio/wav' });
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}
// Runs an action and shows its error, if any, instead of failing silently.
const attemptSave =
  (fn) =>
  async (...args) => {
    try {
      await fn(...args);
    } catch (error) {
      toast(error.message);
    }
  };

/* ---------- modules that only display settings ---------- */
let voiceLoaded; // the voice clip the player was set up with
function renderProfile() {
  const p = state.settings.profile;
  // The voice player reads its clip once, at start: reload when the clip changes.
  if (voiceLoaded !== undefined && (p.voice || '') !== voiceLoaded) return location.reload();
  setImage($('.avatar img'), p.avatar);
  // Visitors see no avatar until one is set; the admin sees a box to click.
  $('.avatar').hidden = !safeUrl(p.avatar) && !isAdmin();
  $('.avatar').classList.toggle('empty', !safeUrl(p.avatar));
  $('h1 b').textContent = p.headline || '';
  $('h1 span').textContent = p.tagline || '';
  $('.bio').replaceChildren(
    ...(p.bio || []).map((line) => {
      const row = document.createElement('p'),
        icon = document.createElement('span'),
        text = document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = line.icon || '';
      text.textContent = line.text || '';
      row.append(icon, text);
      return row;
    }),
  );
  $('.status').textContent = p.status || '';
  $('.status').hidden = !p.status;
  $('.voice').hidden = !safeUrl(p.voice);
  document.title = (p.headline || '').replace(/^Hi,?\s+I[’']m\s+/i, '').split(/\s[—-]\s/)[0] || 'Home';
}
function renderWatching() {
  const w = state.settings.watching,
    card = $('.book');
  $('strong', card).textContent = w.title || '';
  $('p', card).textContent = w.subtitle || '';
  setImage($('.poster img'), w.poster);
  $('.poster').hidden = !safeUrl(w.poster);
  safeUrl(w.link) ? (card.href = w.link) : card.removeAttribute('href');
}
function renderMap() {
  const m = state.settings.map,
    card = $('a.map');
  $('strong', card).textContent = m.city || '';
  $('small', card).textContent = m.country || '';
  $('small', card).hidden = !m.country;
  safeUrl(m.link) ? (card.href = m.link) : card.removeAttribute('href');
}
function renderPicture(name) {
  // One of the uploaded pictures is picked at random each time the page is opened.
  const pictures = (state.settings[name] || []).filter((p) => safeUrl(p.image)),
    data = pictures[Math.floor(Math.random() * pictures.length)] || {},
    card = $('[data-module="' + name + '"]');
  setImage($('img', card), data.image);
  $('img', card).alt = data.caption || '';
  $('span', card).textContent = data.caption || '';
  $('span', card).hidden = !data.caption;
}
// Friend links: one is picked at random each time the page is opened.
function renderFriends() {
  const card = $('a.friend'),
    links = (state.settings.friends || []).filter((f) => f.name && safeUrl(f.url));
  card.classList.toggle('none', !links.length);
  if (!links.length) return card.removeAttribute('href');
  const friend = links[Math.floor(Math.random() * links.length)];
  card.href = friend.url;
  setImage($('img', card), friend.avatar);
  $('strong', card).textContent = friend.name;
  $('.about', card).textContent = friend.description || '';
  let host = friend.url;
  try {
    host = new URL(friend.url, location.href).host.replace(/^www\./, '');
  } catch {}
  $('small', card).textContent = host + ' ↗\uFE0E'; // \uFE0E keeps the arrow from turning into an emoji
}
// The illustration card is a slideshow: it starts on a random picture and
// cross-fades to the next one every few seconds.
const SLIDE_SECONDS = 9;
let slideFrame;
function renderSlideshow() {
  const card = $('[data-module="illustration"]'),
    layers = [...card.querySelectorAll('img')],
    caption = $('span', card),
    bar = $('.progress', card),
    fill = $('.progress i', card),
    pictures = (state.settings.illustration || []).filter((p) => safeUrl(p.image));
  let at = Math.floor(Math.random() * pictures.length),
    front = 0,
    elapsed = 0,
    last = 0,
    loading = false;
  cancelAnimationFrame(slideFrame);
  card.classList.toggle('none', !pictures.length);
  layers.forEach((img) => img.classList.remove('on'));
  bar.hidden = pictures.length < 2;
  fill.style.transform = 'scaleX(0)';
  function show() {
    const picture = pictures[at],
      next = layers[1 - front];
    // Load the next picture on the hidden layer first, then fade it in.
    loading = true;
    next.onload = next.onerror = () => {
      next.hidden = false;
      next.classList.add('on');
      layers[front].classList.remove('on');
      front = 1 - front;
      caption.textContent = picture.caption || '';
      caption.hidden = !picture.caption;
      elapsed = 0;
      loading = false;
    };
    next.alt = picture.caption || '';
    next.src = picture.image;
  }
  if (!pictures.length) {
    layers.forEach((img) => setImage(img, ''));
    caption.hidden = true;
    return;
  }
  show();
  if (pictures.length < 2) return;
  // The bar under the picture fills up until the next change. It is driven by
  // animation frames, so it pauses by itself while the tab is in the background.
  function tick(now) {
    if (!loading) elapsed += Math.min(now - (last || now), 100);
    last = now;
    fill.style.transform = 'scaleX(' + Math.min(elapsed / (SLIDE_SECONDS * 1000), 1) + ')';
    if (elapsed >= SLIDE_SECONDS * 1000 && !loading) {
      at = (at + 1) % pictures.length;
      show();
    }
    slideFrame = requestAnimationFrame(tick);
  }
  slideFrame = requestAnimationFrame(tick);
}
const RENDER = {
  profile: renderProfile,
  watching: renderWatching,
  map: renderMap,
  photo: () => renderPicture('photo'),
  illustration: renderSlideshow,
  friends: renderFriends,
  playlist: () => location.reload(), // the player reads the playlist once, at start
};

/* ---------- task board ---------- */
function initTasks() {
  const list = $('.tasks ul'),
    input = $('#task-new');
  let tasks = state.tasks;
  function draw() {
    list.replaceChildren(
      ...tasks.map((t) => {
        const li = document.createElement('li'),
          check = document.createElement('button'),
          text = document.createElement('span'),
          del = document.createElement('button');
        li.className = t.done ? 'done' : '';
        check.className = 'check';
        check.textContent = t.done ? '✓' : '';
        check.setAttribute('aria-label', (t.done ? 'Mark as not done: ' : 'Mark as done: ') + t.text);
        check.onclick = attemptSave(async () => {
          if (!isAdmin()) return;
          Object.assign(t, await api('PATCH', '/api/tasks/' + t.id, { done: !t.done }));
          draw();
        });
        text.textContent = t.text;
        del.className = 'del';
        del.textContent = '×';
        del.setAttribute('aria-label', 'Delete task: ' + t.text);
        del.onclick = attemptSave(async () => {
          await api('DELETE', '/api/tasks/' + t.id);
          tasks = tasks.filter((x) => x !== t);
          draw();
        });
        li.append(check, text, del);
        return li;
      }),
    );
  }
  $('.tasks form').onsubmit = attemptSave(async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    tasks.push(await api('POST', '/api/tasks', { text }));
    draw();
    list.scrollTop = list.scrollHeight;
  });
  draw();
}

/* ---------- excerpts: one at a time, click the text for the next ---------- */
function initQuotes() {
  const card = $('.quotes'),
    body = $('.quotes blockquote'),
    cite = $('.quotes cite');
  let items = [],
    at = 0;
  function draw() {
    card.classList.toggle('none', !items.length);
    if (!items.length) return;
    at = (at + items.length) % items.length;
    const x = items[at];
    body.textContent = x.text;
    body.scrollTop = 0;
    cite.textContent = x.source ? '— ' + x.source + ' —' : '';
    body.style.cursor = items.length > 1 ? 'pointer' : '';
    body.title = items.length > 1 ? 'Next excerpt' : '';
  }
  body.onclick = () => {
    if (items.length > 1) {
      at++;
      draw();
    }
  };
  body.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      body.onclick();
    }
  };
  // Called at start and again whenever the list is edited: starts on a random excerpt.
  RENDER.excerpts = () => {
    items = (state.settings.excerpts || []).filter((x) => x.text);
    at = Math.floor(Math.random() * items.length);
    draw();
  };
  RENDER.excerpts();
}

/* ---------- diary: one entry per day, saved as you type ---------- */
function initDiary() {
  const q = (sel) => $('.diary ' + sel),
    box = q('textarea'),
    date = q('input[type=date]'),
    status = q('output'),
    figure = q('figure');
  const stamp = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  let timer,
    dirty = false,
    shown = 0,
    image = ''; // the picture of the day being shown
  function drawImage() {
    setImage(q('figure img'), image);
    figure.hidden = !safeUrl(image);
  }
  async function save() {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const day = date.value,
      text = box.value;
    status.textContent = 'Saving…';
    try {
      await api('PUT', '/api/diary/' + day, { text, image });
      if (!dirty && date.value === day) status.textContent = text.trim() || image ? 'Saved' : '';
    } catch (error) {
      dirty = true;
      status.textContent = 'Unsaved';
      toast(error.message);
    }
  }
  async function show(day) {
    await save();
    const turn = ++shown;
    date.value = day;
    q('.day span').textContent = new Date(day + 'T12:00:00').toLocaleDateString('en-AU', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    box.value = '';
    image = '';
    drawImage();
    status.textContent = '';
    try {
      const entry = await api('GET', '/api/diary/' + day);
      if (turn !== shown) return; // a newer date was picked meanwhile
      box.value = entry.text;
      box.scrollTop = 0;
      image = entry.image || '';
      drawImage();
      status.textContent = entry.text || image ? 'Saved' : '';
    } catch (error) {
      toast(error.message);
    }
  }
  const move = (n) => {
    const d = new Date(date.value + 'T12:00:00');
    d.setDate(d.getDate() + n);
    show(stamp(d));
  };
  q('.prev').onclick = () => move(-1);
  q('.next').onclick = () => move(1);
  q('.today').onclick = () => show(stamp(new Date()));
  date.onchange = () => show(date.value || stamp(new Date()));
  box.oninput = () => {
    dirty = true;
    status.textContent = 'Typing…';
    clearTimeout(timer);
    timer = setTimeout(save, 700);
  };
  box.onblur = save;
  // Admin: one picture per day, picked with the button next to the date arrows.
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = IMAGE_TYPES;
  q('.pick').onclick = () => picker.click();
  picker.onchange = attemptSave(async () => {
    if (!picker.files[0]) return;
    const day = date.value;
    status.textContent = 'Uploading…';
    const { url } = await api('POST', '/api/upload', picker.files[0]);
    picker.value = '';
    if (date.value !== day) return; // the date changed while uploading
    image = url;
    drawImage();
    dirty = true;
    await save();
  });
  q('figure .del').onclick = () => {
    image = '';
    drawImage();
    dirty = true;
    save();
  };
  box.readOnly = !isAdmin();
  box.placeholder = isAdmin() ? 'What would you like to remember?' : '';
  show(stamp(new Date()));
}

/* ---------- admin: hidden login, and an editor for every module ---------- */
const IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';
// What can be edited in each module. Types: text (default), textarea, image, audio, list.
const EDITORS = {
  profile: {
    title: 'Profile',
    fields: [
      { key: 'avatar', label: 'Profile picture', type: 'image' },
      { key: 'headline', label: 'Headline', type: 'textarea' },
      { key: 'tagline', label: 'Tagline (the grey line)' },
      {
        key: 'bio',
        label: 'Bio lines',
        type: 'list',
        item: 'line',
        fields: [
          { key: 'icon', label: 'Emoji' },
          { key: 'text', label: 'Text' },
        ],
      },
      { key: 'status', label: 'Status pill (leave empty to hide)' },
      { key: 'voice', label: 'Voice introduction (leave empty to hide)', type: 'audio' },
    ],
  },
  playlist: {
    title: 'Playlist',
    list: {
      label: 'Tracks',
      item: 'track',
      fromAudio: true,
      bulk: { key: 'src', accept: 'audio/*', label: '+ Add from audio files' },
      fields: [
        { key: 'title', label: 'Title' },
        { key: 'artist', label: 'Artist' },
        { key: 'cover', label: 'Cover', type: 'image' },
        { key: 'src', label: 'Audio', type: 'audio' },
      ],
    },
  },
  watching: {
    title: 'What I’m watching',
    fields: [
      { key: 'title', label: 'Title (a new line breaks the title)', type: 'textarea' },
      { key: 'subtitle', label: 'Subtitle' },
      { key: 'poster', label: 'Poster', type: 'image' },
      { key: 'link', label: 'Link when the card is clicked' },
    ],
  },
  map: {
    title: 'Map',
    fields: [
      { key: 'city', label: 'City' },
      { key: 'country', label: 'Country' },
      { key: 'link', label: 'Link when the card is clicked' },
    ],
  },
  excerpts: {
    title: 'Excerpts',
    list: {
      label: 'Excerpts (click the text on the card to see the next one)',
      item: 'excerpt',
      fields: [
        { key: 'text', label: 'Sentence', type: 'textarea' },
        { key: 'source', label: 'Author and source' },
      ],
    },
  },
  friends: {
    title: 'Friend links',
    list: {
      label: 'Links (one is shown at random)',
      item: 'link',
      fields: [
        { key: 'name', label: 'Name' },
        { key: 'url', label: 'Address (https://…)' },
        { key: 'description', label: 'One-line description' },
        { key: 'avatar', label: 'Picture (optional)', type: 'image' },
      ],
    },
  },
  photo: {
    title: 'Photos',
    list: {
      label: 'Photos (one is shown at random)',
      item: 'photo',
      bulk: { key: 'image', accept: IMAGE_TYPES, label: '+ Add from image files' },
      fields: [
        { key: 'image', label: 'Photo', type: 'image' },
        { key: 'caption', label: 'Caption (optional)' },
      ],
    },
  },
  illustration: {
    title: 'Illustrations',
    list: {
      label: 'Illustrations (one is shown at random)',
      item: 'illustration',
      bulk: { key: 'image', accept: IMAGE_TYPES, label: '+ Add from image files' },
      fields: [
        { key: 'image', label: 'Illustration', type: 'image' },
        { key: 'caption', label: 'Caption (optional)' },
      ],
    },
  },
};

let fieldCount = 0;
// Builds the form control for one field and returns { el, get }.
function buildField(f, value, compact) {
  const wrap = document.createElement('div'),
    id = 'field-' + ++fieldCount;
  if (f.type === 'list') {
    const legend = document.createElement('label'),
      rows = document.createElement('div'),
      add = document.createElement('button');
    legend.textContent = f.label;
    const getters = [];
    const addRow = (item) => {
      const set = document.createElement('fieldset'),
        remove = document.createElement('button');
      // Rows of one or two short text fields sit on a single line.
      const compact = f.fields.length <= 2 && f.fields.every((sub) => !sub.type);
      const parts = f.fields.map((sub) => ({ sub, built: buildField(sub, item[sub.key], compact) }));
      const entry = () => Object.fromEntries(parts.map((p) => [p.sub.key, p.built.get()]));
      getters.push(entry);
      const part = (key) => parts.find((p) => p.sub.key === key)?.built;
      if (f.fromAudio) {
        // After a track's audio is uploaded, fill its empty fields from the file's tags.
        part('src').afterUpload = async (file, note) => {
          const tags = await readAudioTags(file);
          if (!part('title').get()) part('title').set(tags.title);
          if (!part('artist').get()) part('artist').set(tags.artist);
          if (tags.cover && !part('cover').get()) {
            note('Uploading the cover found in the file…');
            part('cover').set((await api('POST', '/api/upload', tags.cover)).url);
          }
          note(tags.cover ? 'Uploaded. Title, artist and cover were read from the file.' : 'Uploaded. No cover was found in the file.');
        };
      }
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = compact ? '×' : 'Remove this ' + f.item;
      remove.setAttribute('aria-label', 'Remove this ' + f.item);
      set.classList.toggle('compact', compact);
      remove.onclick = () => {
        getters.splice(getters.indexOf(entry), 1);
        set.remove();
      };
      set.append(...parts.map((p) => p.built.el), remove);
      rows.append(set);
      return part;
    };
    (Array.isArray(value) ? value : []).forEach(addRow);
    add.type = 'button';
    add.className = 'add';
    add.textContent = '+ Add ' + (/^[aeiou]/.test(f.item) ? 'an ' : 'a ') + f.item;
    add.onclick = () => addRow({});
    wrap.append(legend, rows, add);
    if (f.bulk) {
      // Pick several files at once: each is uploaded and becomes its own row.
      const many = document.createElement('button'),
        picker = document.createElement('input');
      many.type = 'button';
      many.className = 'add';
      many.textContent = f.bulk.label;
      picker.type = 'file';
      picker.accept = f.bulk.accept;
      picker.multiple = true;
      many.onclick = () => picker.click();
      picker.onchange = async () => {
        many.disabled = true;
        for (const file of [...picker.files]) await addRow({})(f.bulk.key).upload(file);
        many.disabled = false;
        picker.value = '';
      };
      add.after(' ', many);
    }
    return { el: wrap, get: () => getters.map((g) => g()) };
  }
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = f.label;
  const input = document.createElement(f.type === 'textarea' ? 'textarea' : 'input');
  input.id = id;
  input.value = value ?? '';
  if (compact) {
    input.placeholder = f.label;
    input.setAttribute('aria-label', f.label);
    return { el: input, get: () => input.value.trim() };
  }
  if (f.type !== 'image' && f.type !== 'audio') {
    wrap.append(label, input);
    return { el: wrap, get: () => input.value.trim(), set: (v) => (input.value = v) };
  }
  // Image or audio: paste a URL (for example from object storage) or upload a file.
  const row = document.createElement('div'),
    upload = document.createElement('button'),
    file = document.createElement('input'),
    hint = document.createElement('p');
  row.className = 'pick';
  hint.className = 'hint';
  input.placeholder = 'https://… or upload';
  upload.type = 'button';
  upload.textContent = 'Upload';
  file.type = 'file';
  file.accept = f.type === 'image' ? IMAGE_TYPES : 'audio/*,.qta,.mov,.m4a,.flac';
  // Image fields show a thumbnail of the current picture next to its address.
  const thumb = document.createElement('img');
  const preview = () => f.type === 'image' && setImage(thumb, input.value.trim());
  thumb.className = 'thumb';
  thumb.alt = '';
  input.oninput = preview;
  const built = {
    el: wrap,
    get: () => input.value.trim(),
    set: (v) => {
      input.value = v;
      preview();
    },
  };
  built.upload = async (chosen) => {
    hint.textContent = 'Uploading ' + chosen.name + '…';
    upload.disabled = true;
    try {
      const ready = f.type === 'audio' ? await playableAudio(chosen) : chosen;
      built.set((await api('POST', '/api/upload', ready)).url);
      hint.textContent = 'Uploaded. Press Save to use it.';
      if (built.afterUpload) await built.afterUpload(chosen, (message) => (hint.textContent = message));
    } catch (error) {
      hint.textContent = error.message;
    }
    upload.disabled = false;
  };
  upload.onclick = () => file.click();
  file.onchange = async () => {
    if (file.files[0]) await built.upload(file.files[0]);
    file.value = '';
  };
  if (f.type === 'image') row.append(thumb);
  preview();
  row.append(input, upload);
  wrap.append(label, row, hint);
  return built;
}

function openEditor(section) {
  const spec = EDITORS[section],
    dlg = $('#editor'),
    fields = $('#editor .fields'),
    err = $('#editor .err');
  const current = state.settings[section];
  $('#editor h2').textContent = spec.title;
  err.textContent = '';
  let read;
  if (spec.list) {
    const built = buildField({ ...spec.list, type: 'list' }, current);
    fields.replaceChildren(built.el);
    read = built.get;
  } else {
    const parts = spec.fields.map((f) => ({ f, built: buildField(f, current[f.key]) }));
    fields.replaceChildren(...parts.map((p) => p.built.el));
    read = () => Object.fromEntries(parts.map((p) => [p.f.key, p.built.get()]));
  }
  $('#editor form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      state.settings[section] = (await api('PUT', '/api/settings/' + section, { value: read() })).value;
      dlg.close();
      RENDER[section]();
    } catch (error) {
      err.textContent = error.message;
    }
  };
  dlg.showModal();
}

function initAdmin() {
  const dlg = $('#admin'),
    pass = $('#admin-pass'),
    err = $('#admin .err');
  document.body.classList.toggle('admin', state.admin);
  function open() {
    const out = isAdmin();
    dlg.dataset.mode = out ? 'out' : 'in';
    $('#admin h2').textContent = out ? 'Admin mode' : 'Admin login';
    $('#admin p').textContent = out ? 'You are logged in. Use the ✎ buttons to edit each card.' : 'Enter the password to edit this page.';
    $('#admin .go').textContent = out ? 'Log out' : 'Log in';
    pass.hidden = out;
    pass.value = '';
    err.textContent = '';
    dlg.showModal();
    if (!out) pass.focus();
  }
  $('#admin form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      if (dlg.dataset.mode === 'out') await api('POST', '/api/logout');
      else await api('POST', '/api/login', { password: pass.value });
      location.reload();
    } catch (error) {
      err.textContent = error.message;
      pass.select();
    }
  };
  for (const button of document.querySelectorAll('dialog .cancel')) button.onclick = () => button.closest('dialog').close();
  for (const button of document.querySelectorAll('.edit')) {
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        openEditor(button.dataset.edit);
      } catch (error) {
        toast('This editor could not open. Reload the page and try again. (' + error.message + ')');
      }
    };
  }
  // Admin shortcut: click the avatar to pick a new picture and save it right away.
  const avatar = $('.avatar'),
    picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'image/png,image/jpeg,image/webp,image/gif';
  avatar.title = 'Change profile picture';
  avatar.onclick = () => isAdmin() && picker.click();
  picker.onchange = attemptSave(async () => {
    if (!picker.files[0]) return;
    toast('Uploading…');
    const { url } = await api('POST', '/api/upload', picker.files[0]);
    picker.value = '';
    const value = { ...state.settings.profile, avatar: url };
    state.settings.profile = (await api('PUT', '/api/settings/profile', { value })).value;
    renderProfile();
    toast('Profile picture updated.');
  });
  // Hidden entrance: click the status pill three times quickly, or press Ctrl/Cmd + Shift + L.
  let taps = 0,
    timer;
  $('.row').addEventListener('click', (e) => {
    if (!e.target.closest('.status')) return;
    taps++;
    clearTimeout(timer);
    timer = setTimeout(() => (taps = 0), 900);
    if (taps >= 3) {
      taps = 0;
      open();
    }
  });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      open();
    }
  });
}

/* ---------- audio: the voice clip and the music player ---------- */
function drawWave() {
  wave.replaceChildren();
  for (let i = 0; i < 69; i++) {
    let bar = document.createElement('i');
    bar.style.height =
      ([4, 4, 4, 4, 4, 7, 24, 32, 14, 8, 12, 17, 21, 25, 32, 25, 15, 10, 4, 4, 4, 12, 6][i] ||
        Math.max(3 + Math.abs(Math.sin(i)) * 2, 25 - 9 * Math.abs(i - 38))) + 'px';
    wave.append(bar);
  }
}
function player(voice) {
  const audio = new Audio(),
    file = document.createElement('input'),
    root = $(voice ? '.voice' : '.track'),
    buttons = root.querySelectorAll('button'),
    play = buttons[voice ? 0 : 1],
    time = root.querySelector('time'),
    range = $('input[type=range]');
  file.type = 'file';
  file.accept = 'audio/*';
  if (voice && safeUrl(state.settings.profile.voice)) {
    audio.preload = 'metadata';
    audio.src = safeUrl(state.settings.profile.voice);
    audio.onloadedmetadata = () => {
      const t = Math.round(audio.duration);
      if (isFinite(t)) time.textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
    };
  }
  file.onchange = () => {
    const f = file.files[0];
    if (!f) return;
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.src = URL.createObjectURL(f);
    if (!voice) {
      $('.track strong').textContent = f.name.replace(/\.[^.]+$/, '');
      $('.track p').textContent = 'Local audio';
    }
    audio.play().catch(() => (time.textContent = 'Error'));
  };
  play.onclick = () => (!audio.src ? file.click() : audio.paused ? audio.play() : audio.pause());
  audio.onplay = () => {
    play.innerHTML = ICON_PAUSE;
    play.title = 'Pause';
  };
  audio.onpause = () => {
    play.innerHTML = ICON_PLAY;
    play.title = 'Play';
  };
  audio.ontimeupdate = () => {
    const t = Math.floor(audio.currentTime),
      pct = (100 * audio.currentTime) / audio.duration || 0;
    time.textContent = String(Math.floor(t / 60)).padStart(voice ? 1 : 2, '0') + ':' + String(t % 60).padStart(2, '0');
    if (voice) Array.from(wave.children).forEach((el, i) => (el.style.background = (i * 100) / 69 < pct ? '#ee8b22' : ''));
    else {
      range.value = pct;
      range.style.setProperty('--pct', pct + '%');
    }
  };
  if (voice) {
    wave.title = 'Seek';
    wave.onclick = (e) => {
      if (audio.duration) audio.currentTime = (audio.duration * (e.clientX - wave.getBoundingClientRect().left)) / wave.clientWidth;
      else audio.play().catch(() => {});
    };
  } else {
    $('.cover').onclick = () => play.click();
    range.oninput = () => {
      range.style.setProperty('--pct', range.value + '%');
      if (audio.duration) audio.currentTime = (audio.duration * range.value) / 100;
    };

    buttons[3].onclick = () => {
      audio.muted = !audio.muted;
      buttons[3].style.opacity = audio.muted ? 0.35 : 1;
      buttons[3].setAttribute('aria-pressed', audio.muted);
    };
  }
  if (!voice) {
    const card = $('.music'),
      label = $('.track p');
    let waiting = true;
    const stopWaiting = () => {
      waiting = false;
      document.removeEventListener('click', resume);
      document.removeEventListener('keydown', resume);
    };
    function resume(e) {
      if (!waiting || e.target.closest('button,a,input,.voice') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.type === 'keydown' && !['Enter', ' '].includes(e.key)) return;
      attempt();
    }
    function attempt() {
      audio.play().catch((error) => {
        if (error.name === 'NotAllowedError' && waiting) {
          document.addEventListener('click', resume);
          document.addEventListener('keydown', resume);
          play.title = 'Click to play';
        } else if (error.name !== 'AbortError') play.title = 'Try playing again';
      });
    }
    audio.addEventListener('playing', stopWaiting);
    const tracks = state.settings.playlist || [];
    if (!tracks.length) {
      $('.track strong').textContent = 'No tracks yet';
      setImage($('.cover img'), '');
      label.textContent = '';
      return audio;
    }
    let index = 0;
    function select(i) {
      index = (i + tracks.length) % tracks.length;
      const track = tracks[index];
      $('.track strong').textContent = track.title;
      label.textContent = track.artist;
      setImage($('.cover img'), track.cover);
      range.value = 0;
      range.style.setProperty('--pct', '0%');
      time.textContent = '00:00';
      audio.src = safeUrl(track.src);
      attempt();
    }
    buttons[0].onclick = () => select(index - 1);
    buttons[2].onclick = () => select(index + 1);
    audio.addEventListener('ended', () => select(index + 1));
    card.addEventListener('click', stopWaiting, { once: true });
    play.onclick = () => {
      stopWaiting();
      if (audio.paused) attempt();
      else audio.pause();
    };
    audio.preload = 'auto';
    select(Math.floor(Math.random() * tracks.length)); // start on a random track
  } else {
    audio.addEventListener('play', () => {
      if (music) music.pause();
    });
  }
  return audio;
}

/* ---------- like button in the footer ---------- */
function initLike() {
  const button = $('.like'),
    count = $('.like span'),
    key = 'hejia.liked';
  let liked = false;
  try {
    liked = localStorage.getItem(key) === '1';
  } catch {}
  const draw = (n) => {
    count.textContent = n;
    button.classList.toggle('on', liked);
    button.setAttribute('aria-pressed', liked);
    button.title = liked ? 'You liked this page' : 'Like this page';
  };
  draw(state.likes);
  button.onclick = attemptSave(async () => {
    if (liked) return; // one like per browser
    liked = true;
    draw(state.likes + 1);
    try {
      localStorage.setItem(key, '1');
    } catch {}
    state.likes = (await api('POST', '/api/like')).likes;
    draw(state.likes);
  });
}

/* ---------- start ---------- */
async function start() {
  try {
    state = await api('GET', '/api/state');
  } catch (error) {
    toast('Could not load the page content. ' + error.message);
    return;
  }
  initAdmin();
  for (const name of ['profile', 'watching', 'map', 'photo', 'illustration', 'friends']) RENDER[name]();
  initTasks();
  initQuotes();
  initLike();
  initDiary();
  drawWave();
  music = player(false);
  player(true);
  voiceLoaded = state.settings.profile.voice || '';
}
start();
