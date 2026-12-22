// Named timeline under the player: one block per shot, its layout name and its spoken keyword.

export const LAYOUT_COLORS: Record<string, string> = {
  full: '#6b655c', punch: '#a39a8c', behind: '#c9a227', split: '#4f7df3', card: '#d97757', circle: '#7fbf8e', broll: '#b08bd8',
  arch: '#e2b07a', polaroid: '#ece6da', band: '#5bb3b0', duotone: '#e0607e', frame: '#9aa7ff', sticker: '#f2d14b',
  float: '#8fc7e8', gallery: '#e89a6f', stacked: '#a8c66c', poster: '#d98fe0', page: '#8fd9c8', phone: '#b7b9f0', compare: '#e0c08f',
  site: '#7fb4d6', laptop: '#8f9bb0', markup: '#e07a6a', film: '#a58f7a', triptych: '#c7b86a', ticket: '#c4e05a', rivals: '#9fb87a', climb: '#f0a050', relay: '#e0a070',
  spotlight: '#b8b098', orbit: '#a8d84a', halo: '#d8505a', headlines: '#e8d48a', chart: '#5a9ad8', checklist: '#98965f', glass: '#9ac0c8', takeover: '#d08a5a', select: '#7ac050',
};
export const LAYOUT_NAMES: Record<string, string> = {
  full: 'Talking head', punch: 'Punch-in', behind: 'Text behind', split: 'Split', card: 'Full graphic', circle: 'Circle', broll: 'B-roll',
  arch: 'Arch window', polaroid: 'Polaroid', band: 'Cinema band', duotone: 'Duotone poster', frame: 'Frame break', sticker: 'Sticker',
  float: 'Floating card', gallery: 'Gallery cards', stacked: 'Stacked cards', poster: 'Poster scene', page: 'Card on page', phone: 'Phone frame', compare: 'Before / after',
  site: 'Website window', laptop: 'Laptop zoom', markup: 'Red marker', film: 'Filmstrip', triptych: 'Three scenes', ticket: 'Ticket card', rivals: 'This, not that', climb: 'Rising bars', relay: 'Hand-off',
  spotlight: 'Spotlight', orbit: 'Icon orbit', halo: 'Ring behind', headlines: 'Headline cards', chart: 'Growth line', checklist: 'Checklist', glass: 'Glass panel', takeover: 'Screen takeover', select: 'Selection box',
};

export interface TlShot { key: string; outS: number; outE: number; layout: string; kw: string; scene?: { on: string } }
export interface TlBlock { key: string; leftPct: number; widthPct: number; name: string; kw: string; color: string; showLabel: boolean }

/** What the shot really draws: a Smart AI edit scene on the page or a library clip keeps layout 'full', so it would say "Talking head". */
const drawn = (s: TlShot): string => (s.scene?.on === 'clip' ? 'broll' : s.scene?.on === 'page' && s.layout === 'full' ? 'card' : s.layout);

export function timelineBlocks(shots: TlShot[], duration: number, trackPx: number, minLabelPx = 36): TlBlock[] {
  const pct = (s: number) => (duration > 0 ? (s * 100) / duration : 0);
  return shots.map((s) => {
    const widthPct = pct(s.outE - s.outS), lay = drawn(s);
    return {
      key: s.key, leftPct: pct(s.outS), widthPct, kw: s.kw,
      name: lay === 'card' && lay !== s.layout ? 'Graphic' : LAYOUT_NAMES[lay] ?? lay, color: LAYOUT_COLORS[lay] ?? '#6b655c',
      showLabel: (widthPct / 100) * trackPx >= minLabelPx,
    };
  });
}

export const CLICK_SLOP = 4;
export const movedPast = (downX: number, x: number): boolean => Math.abs(x - downX) > CLICK_SLOP;
export const blockLabel = (b: TlBlock): string => (b.kw ? `${b.name} · ${b.kw}` : b.name);

export function shotAt(shots: TlShot[], t: number): number {
  if (!shots.length) return -1;
  const i = shots.findIndex((s) => t < s.outE);
  return i < 0 ? shots.length - 1 : i;
}
