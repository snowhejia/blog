// Starting content for a fresh database. Images and audio start empty and are
// uploaded from the page in admin mode; text can be edited there too.
export const defaultSettings = {
  profile: {
    avatar: '',
    headline: 'Hi, I’m Hejia Chen — I’m a Product Designer in Sydney.',
    tagline: 'Alis volat propriis.',
    bio: [
      { icon: '🎓', text: 'Master of Computer Science @ University of Sydney, with a Psychology background.' },
      { icon: '💻', text: 'Aiming to be a full-stack developer; also curious about product thinking, modeling & design.' },
      { icon: '🛠️', text: "Currently crafting CardNote — a small but thoughtful tool I'm building with care." },
      { icon: '🎬', text: 'Outside of code, I love anime, video editing, and snowboarding.' },
    ],
    status: 'Available for Work',
    voice: '',
  },
  playlist: [],
  watching: {
    title: 'A Witch in\nMongolia',
    subtitle: 'Tomato Soup · 2026',
    poster: '',
    link: 'https://www.google.com/search?q=%E7%A9%B9%E5%BA%90%E4%B8%8B%E7%9A%84%E9%AD%94%E5%A5%B3',
  },
  map: { city: 'Sydney', country: 'Australia', link: 'https://maps.google.com/?q=Sydney+NSW+Australia' },
  // Photo and illustration cards: [{ image, caption }]. Each shows one at random.
  photo: [],
  illustration: [],
  // Friend links: [{ name, url, description, avatar }]. The page shows one at random.
  friends: [],
  // The message page: a picture shown to the right of the compose box.
  message: { picture: '' },
  // Excerpts: [{ text, source }]. One is shown at a time; clicking the text shows the next.
  excerpts: [{ text: '坏毁了也无所谓。被侵蚀了也无所谓。我就是我。而且今后也将继续以我的形式存在下去。', source: '言叔夏《白马走过天亮》' }],
};
