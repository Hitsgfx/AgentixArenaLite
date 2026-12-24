// The form Claude's plan must have. On its own, with no imports, because the server reads it too.
export const MOCKS = ['mindmap', 'notes', 'sheet', 'doc', 'dash', 'calendar', 'image', 'video', 'audio', 'code', 'chat', 'mail', 'web', 'room', 'qr', 'palette', 'progress', 'files', 'game', 'post', 'slides', 'cube', 'plant', 'robot'] as const;
/** Icons that mean something in a video; the rest of icons.ts are the editor's own buttons. */
export const PLAIN = 'cpu briefcase dollar flame sliders mic dumbbell utensils home book rocket megaphone plane pulse code shirt up down clock users bulb alert check target lock zap globe calendar mail star chart play phone bell heart link message cart camera captions image palette wand sparkline brain badge school eye film upload clap layers music wave trophy gamepad car bitcoin newspaper landmark flask mountain laugh paw bot droplet sun truck scissors baby sparkles leaf listChecks scale gem moon handshake'.split(' ');
const KINDS = ['none', 'count', 'tiles', 'steps', 'checks', 'flow', 'versus', 'trend', 'notify', 'chat', 'mock', 'idea'] as const;

export interface ClaudeItem { text: string; icon: string; word: number }
export interface ClaudeScene {
  phrase: number; show: 'words' | 'speaker' | 'graphic' | 'clip'; key: number; tone: 'none' | 'bad' | 'good'; clip: string; why: string;
  graphic: { kind: (typeof KINDS)[number]; text: string; value: number; pre: string; post: string; word: number; items: ClaudeItem[]; what: (typeof MOCKS)[number] | ''; icon: string; up: boolean; strike: boolean };
}
export interface ClaudeOut { scenes: ClaudeScene[]; missing: string }

const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const S = { type: 'string' }, I = { type: 'integer' }, B = { type: 'boolean' }, one = (e: readonly string[]) => ({ type: 'string', enum: e });
export const SCHEMA = obj({
  scenes: { type: 'array', items: obj({
    phrase: I, show: one(['words', 'speaker', 'graphic', 'clip']), key: I, tone: one(['none', 'bad', 'good']),
    graphic: obj({ kind: one(KINDS), text: S, value: { type: 'number' }, pre: S, post: S, word: I, items: { type: 'array', items: obj({ text: S, icon: one(['', ...PLAIN]), word: I }) }, what: one(['', ...MOCKS]), icon: one(['', ...PLAIN]), up: B, strike: B }),
    clip: S, why: S,
  }) },
  missing: S,
});
