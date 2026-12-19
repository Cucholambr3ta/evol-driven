import { t } from "./i18n.ts";
import type { Phase } from "./phases.ts";
import type { Scale } from "./scale.ts";
import type { WorkState } from "./work-state.ts";

/**
 * Localized names for what people read. The identifiers (`build`, `EN_EJECUCION`, `feature`) are persistent and never
 * change with the language (plan §5.1); only these labels do.
 */
export const phaseLabel = (phase: Phase): string => t(`label.phase.${phase}`);
export const workStateLabel = (state: WorkState): string => t(`label.work_state.${state.toLowerCase()}`);
export const scaleLabel = (scale: Scale): string => t(`label.scale.${scale}`);
