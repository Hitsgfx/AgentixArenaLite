// Which real object a word names, for Smart AI edit graphics: "strawberries" is the strawberry, "lettuce" the leafy green.
// Only things: ideas (light, time, work…) keep their line icons. Pure.
import { OBJECTS } from './objects.data.ts';

/** Words that are ideas more than things, even where an emoji has them as a keyword. */
const IDEA = new Set(('light time work system love home place way thing year day week month power energy idea people person man woman boy girl hand eye face head heart mind life world space point part kind '
  + 'end start top side line step job safe skill result results future past today night morning business market fire water air ground land field game play run fast slow big small new old '
  + 'good bad best free open close up down left right high low hot cold full empty sale store stores shop order orders weather clock season round half whole top grid bin bins square cube').split(' '));
const name = new Map<string, string>(), key = new Map<string, string[]>();
for (const [slug, n, kws, grp] of OBJECTS) {
  if (!n.includes(' ')) name.set(n, slug); // people words (man, hand, face…) are ideas, kept out above
  if (grp === 'Peop' || grp === 'Smil') continue;
  for (const k of kws) if (!k.includes(' ')) key.set(k, [...(key.get(k) ?? []), slug]);
}
/** Our own work first: the words of AI, tech, business and content videos, each as the thing that shows it best. Checked before anything else. */
export const WORK: Record<string, string> = {
  ai: 'robot', chatgpt: 'robot', bot: 'robot', chatbot: 'robot', robot: 'robot', automation: 'robot',
  video: 'movie-camera', reel: 'movie-camera', youtube: 'movie-camera', film: 'clapper-board', shoot: 'video-camera', camera: 'camera', photo: 'framed-picture', image: 'framed-picture', thumbnail: 'framed-picture',
  email: 'e-mail', mail: 'envelope', inbox: 'incoming-envelope', message: 'speech-balloon', chat: 'speech-balloon', comment: 'speech-balloon', dm: 'speech-balloon',
  phone: 'mobile-phone', app: 'mobile-phone', laptop: 'laptop', computer: 'desktop-computer', website: 'globe-with-meridians', internet: 'globe-with-meridians', online: 'globe-with-meridians',
  data: 'bar-chart', chart: 'bar-chart', graph: 'bar-chart', stats: 'bar-chart', analytics: 'bar-chart', growth: 'chart-increasing', sales: 'chart-increasing', revenue: 'chart-increasing', profit: 'chart-increasing',
  money: 'money-bag', income: 'money-bag', dollar: 'dollar-banknote', payment: 'credit-card', price: 'credit-card', card: 'credit-card',
  idea: 'light-bulb', plan: 'clipboard', checklist: 'clipboard', goal: 'bullseye', target: 'bullseye', launch: 'rocket', startup: 'rocket',
  calendar: 'spiral-calendar', schedule: 'spiral-calendar', deadline: 'hourglass-done', podcast: 'studio-microphone', microphone: 'studio-microphone', mic: 'microphone', audio: 'headphone', music: 'musical-notes',
  course: 'books', book: 'open-book', lesson: 'graduation-cap', school: 'graduation-cap', award: 'trophy', win: 'trophy', brand: 'gem-stone', premium: 'gem-stone',
  search: 'magnifying-glass-tilted-left', google: 'magnifying-glass-tilted-left', tool: 'hammer-and-wrench', tools: 'hammer-and-wrench', settings: 'gear', password: 'locked', security: 'locked', key: 'key',
  document: 'page-facing-up', doc: 'page-facing-up', pdf: 'page-facing-up', file: 'page-facing-up', folder: 'file-folder', note: 'spiral-notepad', notes: 'spiral-notepad', script: 'memo', contract: 'page-with-curl',
  office: 'office-building', company: 'office-building', cart: 'shopping-cart', order: 'package', delivery: 'package', customer: 'bust-in-silhouette', client: 'bust-in-silhouette', team: 'busts-in-silhouette',
  brain: 'brain', ads: 'megaphone', marketing: 'megaphone', announcement: 'loudspeaker', notification: 'bell', job: 'briefcase', career: 'briefcase', deal: 'handshake', partner: 'handshake', link: 'link', tv: 'television',
};
/** Plain words for things whose emoji has a longer name. */
const ALSO: Record<string, string> = { plant: 'seedling', seed: 'seedling', crop: 'sheaf-of-rice', greens: 'leafy-green', lettuce: 'leafy-green', phone: 'mobile-phone', smartphone: 'mobile-phone', car: 'automobile', book: 'open-book', doctor: 'health-worker', nurse: 'health-worker', coffee: 'hot-beverage', money: 'money-bag', cash: 'dollar-banknote', truck: 'delivery-truck', parcel: 'package', corn: 'ear-of-corn' };
const forms = (w: string) => [w, w.replace(/ies$/, 'y'), w.replace(/oes$/, 'o'), w.replace(/ves$/, 'f'), w.replace(/ves$/, 'fe'), w.replace(/es$/, ''), w.replace(/s$/, '')];

/** The object's file name for a word, or null. Its own name first, then a keyword only one or two objects share. */
export function objectFor(word: string): string | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  for (const f of forms(w)) if (WORK[f]) return WORK[f]; // our work first
  if (w.length < 3 || IDEA.has(w)) return null;
  for (const f of forms(w)) if (ALSO[f]) return ALSO[f];
  for (const f of forms(w)) if (!IDEA.has(f) && name.has(f)) return name.get(f)!;
  if (/ing$/.test(w)) return null; // "farming" is the work, not a basket
  for (const f of forms(w)) { const k = key.get(f); if (!IDEA.has(f) && f.length >= 4 && k?.length === 1) return k[0]; } // a keyword only one object has
  return null;
}
