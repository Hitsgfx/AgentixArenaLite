// A template's recipe: how its edits are paced and staged, measured on the finished video it was made from. The drawing is in skins.ts.

/** How a recipe's scenes look: glass = him on top, glass cards under his chin; ring = cut out in front of a red shape; paper = in a selection frame under torn paper. */
export type Skin = 'glass' | 'ring' | 'paper';
export interface Pace {
  /** Seconds a shot may last once everything in it has landed. */
  longest: number;
  /** Full-page graphics in a row before he is back in the picture. */
  pages: number;
}
export interface Recipe extends Pace { /** The caption's font, when the look's own is the headline's. */ caption?: string }

/** Every Smart AI edit, also without a recipe. */
export const PACE: Pace = { longest: 4.5, pages: 2 };
export const RECIPES: Record<Skin, Recipe> = {
  glass: { longest: 4.5, pages: 2, caption: 'Archivo' },
  ring: { longest: 4, pages: 1, caption: 'Archivo' },
  paper: { longest: 4.5, pages: 1 },
};
const OF: Record<string, Skin> = { TPL_081: 'glass', TPL_CS003: 'ring', TPL_AI661: 'paper' };
export const recipeFor = (templateId?: string): Skin | undefined => (templateId ? OF[templateId] : undefined);
export const paceOf = (p: { recipe?: Skin }): Pace => (p.recipe ? RECIPES[p.recipe] : PACE);
