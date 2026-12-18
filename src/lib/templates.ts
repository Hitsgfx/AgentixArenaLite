// Templates (Step 3, Part 4). Task 4.1 needs only the look shape; Task 4.2 adds the Template model, gallery and applyTemplate here.
import type { GroupId, HookStyle, MotifId } from './looks';
import type { CaptionStyleId, LayoutKind } from './packs';
import type { MotionQuality } from './motion';

/** What a template sets on a project. Unset fields keep the pack's own; layouts is a weight map, written to Project.layoutMix. */
export interface TemplateLook { packId: string; group?: GroupId; motif?: MotifId; capStyle?: CaptionStyleId; hook?: HookStyle; layouts?: Partial<Record<LayoutKind, number>>; motion?: MotionQuality }
