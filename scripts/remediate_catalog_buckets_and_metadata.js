process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
require('dotenv').config({ path: '.env.local' });
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { createClient } = require('@supabase/supabase-js');
const JSZip = require('jszip');

const s3 = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});
const BUCKET = process.env.R2_BUCKET_NAME || 'trophy-room';
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

// Canonical Series Name Merges & Cleanups
const SERIES_RENAMES = {
  'complete peanuts': 'The Complete Peanuts',
  'the complete peanuts': 'The Complete Peanuts',
  'the complete elfquest': 'The Complete Elfquest',
  'ec comics': 'EC Comics Library',
  'ec comics library': 'EC Comics Library',
  'copra master collection': 'Copra',
  'whatdidyoueatyesterday': 'What Did You Eat Yesterday?',
  'what did you eat yesterday?': 'What Did You Eat Yesterday?',
  'thequintessentialquintuplets': 'The Quintessential Quintuplets',
  'quintessentialquintuplets': 'The Quintessential Quintuplets',
  'shangri lafrontier': 'Shangri-La Frontier',
  'shangri la frontier': 'Shangri-La Frontier',
  'yourlieinapril': 'Your Lie in April',
  'matchingouranswers': 'Matching Our Answers',
  'samuraiexecutioner': 'Samurai Executioner',
  'ninathestarrybride': 'Nina the Starry Bride',
  'princessjellyfish': 'Princess Jellyfish',
  'myboyinblue': 'My Boy in Blue',
  'knightsofsidonia': 'Knights of Sidonia',
  'asignofaffection': 'A Sign of Affection',
  'asilentvoice': 'A Silent Voice',
  'ourpreciousconversation': 'Our Precious Conversation',
  'youhaventseenthebestofme': "You Haven't Seen the Best of Me",
  'bluelock': 'Blue Lock',
  'honeysword': 'Honey Sword',
  'ihatethatiloveyou': 'I Hate That I Love You',
  'yourrhythmmyrhyme': 'Your Rhythm, My Rhyme',
  'slainebookofinvasions1': 'Sláine',
  'slainewarriorsdawn': 'Sláine',
  'becandkawl': 'Bec & Kawl',
  'brasssun': 'Brass Sun',
  'defoe1666': 'Defoe: 1666',
  'scarlettraces': 'Scarlet Traces',
  'ghostfleet': 'The Ghost Fleet',
  'superstarvoltpdigital': 'Superstar',
  'freeagentstpvol01digital': 'Free Agents',
  'a rrowsmith vol. 1tpdigital': 'Arrowsmith',
  'dontmesswithme': "Don't Mess With Me",
  'piecesofthepast': 'Pieces of the Past',
  'agouandhiscurse': 'Agou and His Curse',
  'anotherlovestorybetweenmytraineeandi': 'Another Love Story Between My Trainee and I',
  'beforemyheartsbroken': "Before My Heart's Broken",
  'atouchofthelovebug': 'A Touch of the Love Bug',
  'babymaybe': 'Baby, Maybe',
  'canonofyouth': 'Canon of Youth',
  'desertflower': 'Desert Flower',
  'casesandthensome': 'Cases and Then Some',
  'bottomlesspit': 'Bottomless Pit',
  'fruitofsin': 'Fruit of Sin',
  'fallinginloveunderthebluesky': 'Falling in Love Under the Blue Sky',
  'ginzaneonparadise': 'Ginza Neon Paradise',
  'everymorningat8': 'Every Morning at 8',
  'allhallowseven': 'All Hallows Even',
  'atunnelofspringrain': 'A Tunnel of Spring Rain',
  'carrotandstick': 'Carrot and Stick',
  'ataleoftwometeors': 'A Tale of Two Meteors',
  'finalimpression': 'Final Impression',
  'ilove': 'I Love...',
  'colorofrage': 'Color of Rage',
  'loveonlyyou': 'Love Only You',
  'myluckystar': 'My Lucky Star',
  'servicelife': 'Service Life',
  'pirkalove': 'Pirka Love',
  'survivorguilt aplayerslove': "Survivor Guilt: A Player's Love",
  'thisboyisabottom': 'This Boy Is a Bottom',
  'wherethatlovewent': 'Where That Love Went',
  'inviolabledolce': 'Inviolable Dolce',
  'loveandvirginityturnadeafear': 'Love and Virginity Turn a Deaf Ear',
  'roseandtheblackcat': 'Rose and the Black Cat',
  'sincethedayimetyou': 'Since the Day I Met You',
  'the10oclockrule': "The 10 O'Clock Rule",
  'attheclasspresidentsbeckandcall': "At the Class President's Beck and Call",
  'youmydearestcryinginmyapartment': 'You, My Dearest, Crying in My Apartment',
  'wherenightsblackbirdinhissadinfamysings': "Where Night's Black Bird in His Sad Infamy Sings",
};

// Western comics that were mistakenly placed in Manga Sanctuary
const WESTERN_COMICS_IN_MANGA = new Set([
  'aquila',
  'brass sun',
  'brasssun',
  'defoe: 1666',
  'defoe1666',
  'scarlet traces',
  'scarlettraces',
  'sláine',
  'slainebookofinvasions1',
  'slainewarriorsdawn',
  'mazeworld',
  'bec & kawl',
  'becandkawl',
  'the ghost fleet',
  'ghostfleet',
  'kingdom', // 2000 AD Dan Abnett 4-vol CBZ series
]);

// Fake folder series names that should be dissolved into 'Standalone' (unless matched to a real series)
const FAKE_FOLDER_SERIES = new Set([
  'trivia',
  'skills',
  'novels',
  'wellness',
  'cook books',
  'manga',
  'perl one',
]);

// Dictionary words for un-squishing concatenated filenames
const WORD_DICT = [
  'mediterranean', 'housekeeping', 'good', 'diet', 'made', 'easy', 'chocolate', 'lovers', 'cookbook',
  'food', 'network', 'magazine', 'strangers', 'paradise', 'collected', 'clojure', 'for', 'the', 'brave',
  'and', 'true', 'any', 'last', 'words', 'deathbed', 'quotes', 'famous', 'farewells', 'meditation',
  'tips', 'tricks', 'ideas', 'when', 'youre', 'feeling', 'anxious', 'stressed', 'out', 'overwhelmed',
  'spiritual', 'poems', 'love', 'rumi', 'translated', 'by', 'nader', 'khalili', 'deep', 'learning',
  'from', 'scratch', 'data', 'science', 'edition', 'how', 'to', 'be', 'accountable', 'hellboy', 'bprd',
  'beast', 'of', 'vargu', 'one', 'shot', 'volume', 'right', 'hand', 'doom', 'academia', 'waltz',
  'other', 'transgressions', 'art', 'mindful', 'reading', 'embracing', 'wisdom', 'valiant', 'deluxe',
  'best', 'thargs', 'future', 'shock', 'underwater', 'welder', 'counterfeit', 'girl', 'outland',
  'complete', 'digital', 'collection', 'god', 'country', 'little', 'bird', 'eat', 'your', 'definitive',
  'dictionary', 'discerning', 'diner', 'all', 'about', 'burger', 'history', 'americas', 'favorite',
  'sandwich', 'crazy', 'sexy', 'kitchen', 'plant', 'empowered', 'recipes', 'ignite', 'mouthwatering',
  'juice', 'plus', 'simple', 'smoothie', 'nut', 'milk', 'supercharge', 'gluten', 'free', 'vegan',
  'whole', 'family', 'nutritious', 'based', 'meals', 'theo', 'sweet', 'secrets', 'seattles', 'feeding',
  'cooking', 'with', 'foods', 'more', 'than', 'ever', 'cookie', 'book', 'pasta', 'hand', 'italys',
  'regional', 'shaped', 'grow', 'cook', 'lovers', 'guide', 'vegetable', 'gardening', 'including',
  'new', 'thinking', 'einstein', 'artificial', 'intelligence', 'technology', 'that', 'transformed',
  'our', 'world', 'building', 'fires', 'build', 'this', 'bong', 'practical', 'happy', 'houseplants',
  'make', 'drawn', 'maps', 'rule', 'at', 'photography', 'humane', 'gardener', 'joy', 'forest',
  'bathing', 'reconnect', 'wild', 'places', 'rejuvenate', 'life', 'what', 'talk', 'learn', 'you',
  'some', 'erlang', 'great', 'haskell', 'secret', 'programs', 'fsharp', 'courage', 'party', 'letters',
  'occasions', 'streaming', 'systems', 'rising', 'journey', 'past', 'edge', 'tomorrow', 'progress',
  'over', 'perfection', 'mindful', 'productivity', 'random', 'kinds', 'factness', 'absolutely',
  'tidbits', 'mostly', 'everything', 'thoughts', 'stargazers', 'find', 'inner', 'universe', 'relax',
  'reference', 'go', 'mindfulness', 'music', 'notes', 'on', 'finding', 'lifes', 'rhythm', 'unplugged',
  'detox', 'workbook', 'sound', 'tune', 'into', 'around', 'us', 'travelling', 'journeying',
  'discovering', 'yourself', 'minute', 'writer', 'call', 'writers', 'craft', 'cup', 'comfort',
  'space', 'only', 'grammar', 'youll', 'need', 'script', 'tease', 'creative', 'writing', 'improve',
  'tao', 'pep', 'talks', 'comedy', 'sucks', 'ultimate', 'trivia', 'movie', 'special', 'toasts',
  'tributes', 'weddings', 'graduations', 'birthdays', 'answers', 'questions', 'youve', 'never',
  'asked', 'back', 'celebration', 'greatest', 'time', 'travel', 'story', 'told', 'flip', 'side',
  'fascinating', 'stories', 'has', 'long', 'forgotten', 'greek', 'mythology', 'explained', 'why',
  'we', 'pirates', 'hunt', 'captain', 'kidd', 'changed', 'piracy', 'forever', 'brain', 'facts',
  'things', 'didnt', 'know', 'thought', 'knew', 'unforgettable', 'lines', 'biggest', 'moments',
  'origin', 'names', 'between', 'star', 'wars', 'built', 'galaxy', 'far', 'away', 'dont', 'either',
  'night', 'done', 'cats', 'always', 'land', 'their', 'feet', 'hundreds', 'cat', 'did', 'human',
  'bloopers', 'histories', 'medical', 'mysteries', 'strange', 'superstitions', 'curiosities',
  'freaking', 'read', 'fuck', 'happiness', 'great', 'powerful', 'wizard', 'department', 'truth',
  'something', 'killing', 'children', 'woods', 'yearbook', 'book', 'two', 'three', 'four', 'five',
  'six', 'seven', 'eight', 'nine', 'ten', 'seed', 'destruction', 'wake', 'devil', 'chained', 'coffin',
  'right', 'hand', 'doom', 'conqueror', 'worm', 'strange', 'places', 'troll', 'witch', 'darkness',
  'calls', 'wild', 'storm', 'fury', 'bride', 'hell', 'crooked', 'man', 'plague', 'frogs', 'black',
  'flame', 'goddess', 'killing', 'ground', 'king', 'fear', 'hell', 'earth', 'gods', 'monsters',
  'new', 'world', 'russia', 'devil', 'engine', 'long', 'death', 'pickens', 'county', 'horror',
  'return', 'master', 'wasteland', 'reign', 'black', 'flame', 'end', 'days', 'cometh', 'hour',
  'astro', 'city', 'peanuts', 'usagi', 'yojimbo', 'rachel', 'rising', 'motor', 'girl', 'terry',
  'moore', 'sketchbook', 'five', 'years', 'fire', 'sky', 'serial', 'cat', 'mouse', 'echo', 'moon',
  'lake', 'Charlie', 'browns', 'christmas', 'stocking', 'my', 'gun', 'is', 'jury', 'girl', 'hoppers',
  'latter', 'days', 'aardvark', 'vanaheim', 'rogue', 'sun', 'bloom', 'county', 'episode', 'hope',
  'lost', 'light', 'more', 'meets', 'eye', 'robots', 'disguise', 'books', 'slaughter', 'final',
  'quest', 'shadow', 'death', 'for', 'all', 'mankind', 'stray', 'bullets', 'sunshine', 'roses',
  'pretty', 'deadly', 'halo', 'jones', 'winter', 'special', 'last', 'stand', 'wreckers', 'big',
  'hard', 'sex', 'criminals', 'aces', 'high', 'ice', 'cream', 'man', 'kill', 'or', 'be', 'killed',
  'oblivion', 'song', 'royal', 'theyre', 'not', 'like', 'till', 'are', 'autocracy', 'trilogy',
  'windblade', 'judge', 'anderson', 'psi', 'files', 'drops', 'god', 'space', 'brothers', 'absolute',
  'obedience', 'if', 'obey', 'me', 'lone', 'wolf', 'cub', 'dr', 'stork', 'path', 'assassin',
  'vinland', 'saga', 'to', 'eternity', 'your', 'lie', 'april', 'matching', 'samurai', 'executioner',
  'nina', 'starry', 'bride', 'princess', 'jellyfish', 'boy', 'blue', 'knights', 'sidonia', 'sign',
  'affection', 'silent', 'voice', 'quintessential', 'quintuplets', 'crying', 'freeman', 'precious',
  'conversation', 'havent', 'seen', 'lady', 'snowblood', 'honey', 'sword', 'hate', 'rhythm', 'rhyme'
].sort((a, b) => b.length - a.length);

function unSquishToken(token) {
  if (token.length < 13 || /[\s_-]/.test(token)) return token;
  // Insert spaces before CamelCase or numbers
  let s = token
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d+)/g, '$1 $2')
    .replace(/(\d+)([a-zA-Z])/g, '$1 $2');

  if (s.includes(' ') && s.split(' ').every((w) => w.length < 15)) {
    return s;
  }

  // Greedy dictionary segmentation for lowercase squished tokens
  let lower = s.toLowerCase();
  for (const word of WORD_DICT) {
    if (word.length >= 4 && lower.includes(word)) {
      const re = new RegExp(`(${word})`, 'gi');
      s = s.replace(re, ' $1 ');
      lower = s.toLowerCase();
    }
  }
  return s.replace(/\s+/g, ' ').trim();
}

function cleanHumanTitle(rawTitle) {
  if (!rawTitle) return '';
  let t = rawTitle
    .replace(/__1_/g, '')
    .replace(/\b(tpdigital|voltpdigital|digital)\b/gi, '')
    .replace(/_/g, ' ')
    .trim();

  const words = t.split(/\s+/).map(unSquishToken);
  t = words.join(' ').replace(/\s+/g, ' ').trim();

  // Title-case nicely
  const smallWords = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'on', 'at', 'to', 'from', 'by', 'of', 'in', 'with']);
  return t
    .split(' ')
    .map((w, idx) => {
      if (!w) return '';
      const lw = w.toLowerCase();
      if (idx > 0 && smallWords.has(lw)) return lw;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

// Extract real OPF metadata from an EPUB in R2
async function extractOpfMetadataFromR2(fileKey) {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: fileKey }));
    const chunks = [];
    for await (const c of res.Body) chunks.push(c);
    const buf = Buffer.concat(chunks);
    const zip = await JSZip.loadAsync(buf);

    let opfPath = '';
    const container = zip.file('META-INF/container.xml');
    if (container) {
      const cXml = await container.async('text');
      const m = cXml.match(/full-path\s*=\s*["']([^"']+)["']/i);
      if (m) opfPath = m[1].trim();
    }
    if (!opfPath) {
      const opfs = zip.file(/\.opf$/i);
      if (opfs.length > 0) opfPath = opfs[0].name;
    }
    if (!opfPath || !zip.file(opfPath)) return null;

    const opfXml = await zip.file(opfPath).async('text');
    const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    const creatorMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    const pubMatch = opfXml.match(/<dc:publisher[^>]*>([\s\S]*?)<\/dc:publisher>/i);
    const descMatch = opfXml.match(/<dc:description[^>]*>([\s\S]*?)<\/dc:description>/i);

    const decodeEntities = (str) =>
      (str || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();

    return {
      title: titleMatch ? decodeEntities(titleMatch[1]) : null,
      author: creatorMatch ? decodeEntities(creatorMatch[1]) : null,
      publisher: pubMatch ? decodeEntities(pubMatch[1]) : null,
      description: descMatch ? decodeEntities(descMatch[1]).slice(0, 600) : null,
    };
  } catch {
    return null;
  }
}

function classifyCleanBucket(book, title, series) {
  const t = `${title} ${series} ${book.file_key}`.toLowerCase();

  // 1. Periodicals
  if (book.medium === 'periodical' || book.medium === 'magazine' || /panelxpanel/i.test(t)) {
    return 'periodical';
  }

  // 2. Hellboy Prose EPUBs -> novel
  if (book.format === 'epub' && /hellboy/i.test(t)) {
    return 'novel';
  }

  // 3. Tech, Programming, Computer Science & Data Science
  if (
    /\b(clojure|erlang|haskell|fsharp|f#|c\+\+|perl|python|javascript|deep\s*learning|data\s*science|streaming\s*systems|secret\s*life\s*of\s*programs|artificial\s*intelligence|programming|software|coding|algorithms|sql|sap)\b/i.test(
      t
    )
  ) {
    return 'tech';
  }

  // 4. Trivia, Factbooks, Curiosities & Quote Collections
  if (
    book.series === 'Trivia' ||
    /\b(trivia|factness|your\s*brain\s*on\s*facts|deathbed\s*quotes|any\s*last\s*words|movie\s*quotes|questions\s*you.*never\s*asked|flip\s*side\s*of\s*history|why\s*we\s*love\s*pirates|why\s*we\s*love\s*star\s*wars|origin\s*of\s*names|cats\s*dont\s*always|we\s*did\s*that\s*human|what\s*to\s*talk\s*about|urawaza|1001\s*letters)\b/i.test(
      t
    )
  ) {
    return 'trivia';
  }

  // 5. Writing & Craft
  if (
    book.medium === 'writing' ||
    /\b(writer|writers\s*craft|creative\s*writing|grammar|script\s*tease|tao\s*of\s*writing|comedy\s*writing|improve\s*your\s*writing)\b/i.test(
      t
    )
  ) {
    return 'writing';
  }

  // 6. Cookbooks & Food
  if (
    book.medium === 'cookbook' ||
    book.series === 'Cook Books' ||
    /\b(cookbook|recipes|cooking|williams[\s-]*sonoma|kitchen|baking|pasta|chocolate|burger|vegan|gluten[\s-]*free|mediterranean\s*diet|smoothie|diner|grill\s*master)\b/i.test(
      t
    )
  ) {
    return 'cookbook';
  }

  // 7. Poetry & Literature mistakenly in Wellness (Rumi poetry)
  if (/\b(poems\s*of\s*rumi|all\s*the\s*birds\s*in\s*the\s*sky|courage\s*party|americans.*foglino)\b/i.test(t)) {
    return 'novel';
  }

  // 8. Wellness & Mindfulness
  if (
    book.medium === 'wellness' ||
    book.series === 'Wellness' ||
    /\b(5-minute\s*therapy|meditation|mindful|mindfulness|digital\s*detox|relax|freaking\s*out|fuck\s*happiness|accountable|forest\s*bathing)\b/i.test(
      t
    )
  ) {
    return 'wellness';
  }

  // 9. Reference & 101 Guides (including Anime Impact, Photography, Gardening, Maps, Fires)
  if (
    book.medium === 'reference' ||
    /\b(101\b|for\s*dummies|anime\s*impact|houseplants|gardener|hand\s*drawn\s*maps|photography|building\s*fires|build\s*this\s*bong|greek\s*mythology\s*explained|back\s*from\s*the\s*future|future\s*rising)\b/i.test(
      t
    )
  ) {
    return 'reference';
  }

  // 10. Western comics that were in Manga
  const sLower = (series || '').toLowerCase().trim();
  const origSeriesLower = (book.series || '').toLowerCase().trim();
  if (WESTERN_COMICS_IN_MANGA.has(sLower) || WESTERN_COMICS_IN_MANGA.has(origSeriesLower)) {
    return 'comic';
  }

  // 11. Wizard book in Manga folder
  if (/great\s*and\s*powerful\s*wizard/i.test(t)) {
    return 'wellness';
  }

  // 12. Manga vs Comic vs Novel
  if (book.medium === 'manga') return 'manga';
  if (book.medium === 'comic' || book.format === 'cbz') return 'comic';
  if (book.medium === 'novel') return 'novel';

  return book.medium || 'reference';
}

async function main() {
  console.log('Fetching all books from Supabase...');
  let books = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from('trophy_books').select('*').range(from, from + 999);
    if (error || !data || data.length === 0) break;
    books = books.concat(data);
    if (data.length < 1000) break;
    from += 1000;
  }
  console.log(`Loaded ${books.length} books.`);

  // Step 1: For EPUBs with squished titles or missing authors (excluding large >60MB manga EPUBs), extract OPF metadata from R2
  const epubsToInspect = books.filter(
    (b) =>
      b.format === 'epub' &&
      b.file_size < 60 * 1024 * 1024 &&
      (b.title.split(/\s+/).some((w) => w.length >= 16) || !b.author || FAKE_FOLDER_SERIES.has((b.series || '').toLowerCase()))
  );
  console.log(`Extracting embedded .opf metadata from R2 for ${epubsToInspect.length} EPUBs...`);

  const opfMap = new Map();
  for (let i = 0; i < epubsToInspect.length; i += 15) {
    const batch = epubsToInspect.slice(i, i + 15);
    await Promise.all(
      batch.map(async (b) => {
        const meta = await extractOpfMetadataFromR2(b.file_key);
        if (meta) opfMap.set(b.id, meta);
      })
    );
    process.stdout.write(`  Processed ${Math.min(i + 15, epubsToInspect.length)}/${epubsToInspect.length} EPUBs\r`);
  }
  console.log(`\nExtracted OPF metadata for ${opfMap.size} EPUBs.`);

  // Step 2: Compute clean metadata for every book
  const updates = [];
  const bucketCounts = {};

  for (const b of books) {
    const opf = opfMap.get(b.id);
    let newTitle = b.title || '';
    let newSeries = b.series || 'Standalone';
    let newAuthor = b.author || null;
    let newPublisher = b.publisher || null;
    let newDescription = b.description || null;
    let newIssue = b.issue_number || 1;
    let newReadingDir = b.reading_direction || 'ltr';

    // Apply OPF title/author/publisher if clean
    if (opf) {
      if (opf.title && opf.title.length >= 3 && !opf.title.toLowerCase().endsWith('.epub')) {
        newTitle = opf.title;
      }
      if (opf.author && !newAuthor) newAuthor = opf.author;
      if (opf.publisher && !newPublisher) newPublisher = opf.publisher;
      if (opf.description && !newDescription) newDescription = opf.description;
    }

    // Special Split: Tynion [16] folder
    if (newSeries === 'Tynion') {
      newAuthor = 'James Tynion IV';
      const tk = b.file_key.toLowerCase();
      const volMatch = tk.match(/vol(\d+)/i) || tk.match(/book(one|two|three)/i);
      if (volMatch) {
        const vMap = { one: 1, two: 2, three: 3 };
        newIssue = vMap[volMatch[1]?.toLowerCase()] || parseInt(volMatch[1], 10) || 1;
      }
      if (tk.includes('departmentoftruth')) {
        newSeries = 'The Department of Truth';
        newTitle = `The Department of Truth: Vol. ${newIssue}`;
      } else if (tk.includes('somethingiskillingthechildren')) {
        newSeries = 'Something Is Killing the Children';
        newTitle = `Something Is Killing the Children: Vol. ${newIssue}`;
      } else if (tk.includes('thewoods')) {
        newSeries = 'The Woods';
        newTitle = `The Woods: Yearbook Edition Book ${newIssue}`;
      } else if (tk.includes('deviant')) {
        newSeries = 'The Deviant';
        newTitle = `The Deviant: Vol. ${newIssue}`;
      } else if (tk.includes('closet')) {
        newSeries = 'The Closet';
        newTitle = `The Closet: Vol. ${newIssue}`;
      }
    }

    // Dissolve fake folder series names
    if (FAKE_FOLDER_SERIES.has(newSeries.toLowerCase().trim())) {
      newSeries = 'Standalone';
    }

    // Apply canonical series renames
    const sKey = newSeries.toLowerCase().trim();
    if (SERIES_RENAMES[sKey]) {
      newSeries = SERIES_RENAMES[sKey];
    }

    // Hellboy prose EPUBs
    if (b.format === 'epub' && /hellboy/i.test(b.file_key)) {
      newSeries = 'Hellboy Prose Novels';
    }

    // Clean any remaining squished words in title
    if (newTitle.split(/\s+/).some((w) => w.length >= 15) || /__1_|tpdigital/i.test(newTitle)) {
      newTitle = cleanHumanTitle(newTitle);
    }

    // If series is a clean multi-volume manga/comic and title is just the squished series name, format nicely
    if (
      newSeries !== 'Standalone' &&
      (newTitle.toLowerCase().replace(/[^a-z0-9]/g, '') === newSeries.toLowerCase().replace(/[^a-z0-9]/g, '') ||
        newTitle.length < 4)
    ) {
      newTitle = `${newSeries}: Vol. ${newIssue}`;
    }

    // Determine clean bucket / medium
    const newMedium = classifyCleanBucket(b, newTitle, newSeries);
    if (newMedium === 'comic') {
      newReadingDir = 'ltr';
    } else if (newMedium === 'manga') {
      newReadingDir = 'rtl';
    } else {
      newReadingDir = 'ltr';
    }

    bucketCounts[newMedium] = (bucketCounts[newMedium] || 0) + 1;

    // Check if anything changed
    if (
      newTitle !== b.title ||
      newSeries !== b.series ||
      newMedium !== b.medium ||
      newAuthor !== b.author ||
      newPublisher !== b.publisher ||
      newIssue !== b.issue_number ||
      newReadingDir !== b.reading_direction
    ) {
      updates.push({
        id: b.id,
        title: newTitle,
        series: newSeries,
        medium: newMedium,
        author: newAuthor,
        publisher: newPublisher,
        description: newDescription,
        issue_number: newIssue,
        reading_direction: newReadingDir,
      });
    }
  }

  console.log('\nNew Clean Bucket Distribution across all 1,389 books:');
  console.log(bucketCounts);
  console.log(`Total records to update in Supabase: ${updates.length}`);

  // Step 3: Batch update Supabase trophy_books
  let updatedCount = 0;
  for (let i = 0; i < updates.length; i += 25) {
    const batch = updates.slice(i, i + 25);
    await Promise.all(
      batch.map(async (u) => {
        const { id, ...payload } = u;
        const { error } = await supabase.from('trophy_books').update(payload).eq('id', id);
        if (error) {
          console.warn('Update error for', id, error.message);
        } else {
          updatedCount++;
        }
      })
    );
    process.stdout.write(`  Updated ${Math.min(i + 25, updates.length)}/${updates.length} records in Supabase\r`);
  }
  console.log(`\nSuccessfully updated ${updatedCount} records in Supabase!`);
}

main().catch(console.error);
