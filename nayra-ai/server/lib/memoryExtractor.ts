export type ExtractedMemoryCategory = 'person' | 'preference' | 'routine' | 'note' | 'personal' | 'contacts';

export interface ExtractedMemory {
  key: string;
  title: string;
  detail: string;
  category: ExtractedMemoryCategory;
  source: 'auto_regex';
}

export function containsSensitiveSecret(text: string): boolean {
  return /\b(otp|password|passcode|pin|cvv|secret key|atm pin)\b|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/i.test(
    text,
  );
}

function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function extractAutoMemories(rawInput: string): ExtractedMemory[] {
  const clean = rawInput.trim();
  if (!clean || clean.length < 4 || containsSensitiveSecret(clean)) {
    return [];
  }

  const results: ExtractedMemory[] = [];
  const pushUnique = (item: ExtractedMemory) => {
    if (!item.detail || containsSensitiveSecret(`${item.title} ${item.detail}`)) return;
    if (!results.some((r) => r.key === item.key)) {
      results.push({
        ...item,
        title: item.title.slice(0, 80),
        detail: item.detail.slice(0, 400),
        key: item.key.slice(0, 80),
      });
    }
  };

  // 1. User Name
  const nameMatch =
    /\b(?:call\s+me|my\s+name\s+is|mera\s+naam|main\s+hoon)\s+([a-zA-Z]{2,24})\b/i.exec(clean);
  if (nameMatch) {
    const name = capitalize(nameMatch[1]);
    if (!['The', 'And', 'But', 'Sir', 'Boss', 'Jarvis', 'Nayra', 'Maya'].includes(name)) {
      pushUnique({
        key: 'user_name',
        title: 'User Name',
        detail: `User prefers to be called ${name}.`,
        category: 'personal',
        source: 'auto_regex',
      });
    }
  }

  // 2. Age
  const ageMatch =
    /\b(?:i\s+am|i'm|my\s+age\s+is|meri\s+umar)\s+(\d{1,3})\s*(?:years?\s*old|saal)?\b/i.exec(clean);
  if (ageMatch) {
    const age = Number(ageMatch[1]);
    if (age >= 5 && age <= 115) {
      pushUnique({
        key: 'user_age',
        title: 'User Age',
        detail: `User is ${age} years old.`,
        category: 'personal',
        source: 'auto_regex',
      });
    }
  }

  // 3. Birthday
  const bdayMatch =
    /\b(?:my\s+birthday\s+is(?:\s+on)?|i\s+was\s+born\s+on|mera\s+birthday)\s+([a-zA-Z0-9\s,/-]{3,32})(?:[.,!]|$)/i.exec(
      clean,
    );
  if (bdayMatch) {
    const bday = bdayMatch[1].trim();
    if (bday.length >= 3) {
      pushUnique({
        key: 'user_birthday',
        title: 'Birthday',
        detail: `User's birthday is ${bday}.`,
        category: 'personal',
        source: 'auto_regex',
      });
    }
  }

  // 4. Location / City
  const locMatch =
    /\b(?:i\s+live\s+in|i\s+stay\s+in|my\s+hometown\s+is|my\s+city\s+is|main\s+rehta\s+hoon|mera\s+ghar\s+hai)\s+([a-zA-Z\s]{3,32})(?:[.,!]|$|\s+me\b|\s+mein\b)/i.exec(
      clean,
    );
  if (locMatch) {
    const loc = capitalize(locMatch[1]);
    if (loc.length > 2 && !['here', 'there', 'home', 'house'].includes(loc.toLowerCase())) {
      pushUnique({
        key: 'user_location',
        title: 'Location',
        detail: `User lives in ${loc}.`,
        category: 'personal',
        source: 'auto_regex',
      });
    }
  }

  // 5. Profession / Job
  const jobMatch =
    /\b(?:i\s+work\s+as\s+(?:a\s+)?|i\s+am\s+a\s+|my\s+job\s+is\s+(?:a\s+)?|mera\s+kaam\s+hai\s+)([a-zA-Z\s]{3,40})(?:[.,!]|$)/i.exec(
      clean,
    );
  if (jobMatch) {
    const job = jobMatch[1].trim();
    if (job.length > 2 && !['human', 'person', 'user', 'good', 'bad'].includes(job.toLowerCase())) {
      pushUnique({
        key: 'user_profession',
        title: 'Profession',
        detail: `User's profession is ${job}.`,
        category: 'personal',
        source: 'auto_regex',
      });
    }
  }

  // 6. Favorite Song
  const songMatch =
    /\b(?:my\s+favou?rite\s+song\s+is|i\s+love\s+the\s+song|mera\s+favou?rite\s+gana\s+hai|mera\s+pasandida\s+gana)\s+([a-zA-Z0-9\s'-]{2,48})(?:[.,!]|$|\s+by\b|\s+hai\b)/i.exec(
      clean,
    );
  if (songMatch) {
    const song = songMatch[1].trim();
    if (song.length > 2) {
      pushUnique({
        key: 'favorite_song',
        title: 'Favorite Song',
        detail: `User's favorite song is ${song}.`,
        category: 'preference',
        source: 'auto_regex',
      });
    }
  }

  // 7. Personal Relationships
  const relMatch =
    /\b([a-zA-Z0-9]{2,24})\s+is\s+my\s+(brother|sister|friend|best\s+friend|mom|dad|father|mother|cousin|boss|wife|husband)\b/i.exec(
      clean,
    ) ||
    /\b([a-zA-Z0-9]{2,24})\s+mera\s+(bhai|dost|yaar|papa|mummy)\b/i.exec(clean);
  if (relMatch) {
    const name = capitalize(relMatch[1]);
    const relation = relMatch[2].trim().toLowerCase();
    if (!['who', 'he', 'she', 'this', 'that', 'it'].includes(name.toLowerCase())) {
      pushUnique({
        key: `relation_${name.toLowerCase()}`,
        title: `${name} (${relation})`,
        detail: `${name} is user's ${relation}.`,
        category: 'contacts',
        source: 'auto_regex',
      });
    }
  }

  // 8. General Preferences
  const prefMatch =
    /\b(?:my\s+favou?rite\s+)([a-zA-Z0-9\s]{2,24})\s+(?:is|are)\s+([a-zA-Z0-9\s'-]{2,40})(?:[.,!]|$)/i.exec(
      clean,
    );
  if (prefMatch) {
    const topic = prefMatch[1].trim().toLowerCase();
    const val = prefMatch[2].trim();
    if (topic !== 'song' && val.length >= 2) {
      pushUnique({
        key: `pref_${topic.replace(/\s+/g, '_').slice(0, 24)}`,
        title: `Favorite ${capitalize(topic)}`,
        detail: `User's favorite ${topic} is ${val}.`,
        category: 'preference',
        source: 'auto_regex',
      });
    }
  }

  return results;
}
