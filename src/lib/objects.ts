// Which of our drawn objects a word names, for Smart AI edit graphics: "emails" is the email, "AI" the robot.
// Only our work words: anything else keeps its line icon. Pure.
import { hasDrawn } from './drawn.ts';

const LIST: Record<string, string> = {
  robot: 'ai chatgpt bot chatbot robot automation agent', video: 'video videos reel reels youtube film clip', 'video-camera': 'shoot recording', camera: 'camera', picture: 'photo image thumbnail picture',
  email: 'email mail inbox newsletter', chat: 'message chat comment dm reply', phone: 'phone app mobile smartphone', laptop: 'laptop', computer: 'computer desktop', globe: 'website internet online web',
  chart: 'data chart graph stats analytics', growth: 'growth sales revenue profit grow', money: 'money income cash dollar', card: 'payment price card', wallet: 'wallet budget savings',
  idea: 'idea', clipboard: 'plan checklist task todo', target: 'goal target', rocket: 'launch startup', calendar: 'calendar schedule', hourglass: 'deadline', clock: 'clock hour minute',
  mic: 'podcast microphone mic', headphones: 'audio headphones', music: 'music song', tv: 'tv television', chip: 'chip processor gpu', cloud: 'cloud upload storage server',
  code: 'code coding developer programming software', link: 'link url', gear: 'settings setting', tools: 'tool tools', search: 'search google',
  books: 'course books library', book: 'book ebook', 'grad-cap': 'lesson school student degree', trophy: 'award win winner trophy prize', gem: 'brand premium luxury',
  document: 'document doc pdf file report', folder: 'folder', notes: 'note notes notebook', script: 'script', contract: 'contract agreement signature',
  office: 'office company agency', cart: 'cart shopping ecommerce', package: 'order delivery parcel package shipping', person: 'customer client user founder creator', team: 'team employee staff audience follower community',
  brain: 'brain', megaphone: 'ads marketing announcement promotion', bell: 'notification alert reminder', briefcase: 'job career hire', handshake: 'deal partner partnership collab',
  lock: 'password security privacy lock', key: 'key access', shield: 'protection shield',
};
/** Our own work first: the words of AI, tech, business and content videos, each as the drawn object that shows it best. */
export const WORK: Record<string, string> = Object.fromEntries(Object.entries(LIST).flatMap(([o, ws]) => ws.split(' ').map((w) => [w, o])));
const forms = (w: string) => [w, w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, '')];

/** The drawn object for a word, or null. */
export function objectFor(word: string): string | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  for (const f of forms(w)) if (WORK[f] && hasDrawn(WORK[f])) return WORK[f];
  return null;
}
