/**
 * TEKA-V2-P03 child player public surface. Server code that needs the reference transition table
 * imports "@/components/v2/pilot/transitions" directly (it is not re-exported here, so the client
 * bundle of a page that only renders the player does not carry the answer checker).
 */
export { PilotPlayer, type PilotPlayerProps } from "./PilotPlayer";
export { PilotPlayerProvider, usePilotPlayer, usePilotAudioState } from "./PilotContext";
export { PilotIntro, type PilotIntroProps } from "./PilotIntro";
export { PilotPractice, type PilotPracticeProps } from "./PilotPractice";
export { PilotFeedback, type PilotFeedbackProps } from "./PilotFeedback";
export { PilotCompletion, type PilotCompletionProps } from "./PilotCompletion";
export { PilotAudioButton, type PilotAudioButtonProps } from "./PilotAudioButton";
export { ListenAndChoose } from "./ListenAndChoose";
export { SortByGroup } from "./SortByGroup";
export { CompareQuantities } from "./CompareQuantities";
export { OrderSequence } from "./OrderSequence";
export { BuildCollection } from "./BuildCollection";
export { MatchEqualSets } from "./MatchEqualSets";
export { GuidedPractice } from "./GuidedPractice";
export type { PilotMechanicProps } from "./mechanics";
export { createPilotAudioController, type PilotAudioController, type PilotAudioState, type PilotAudioStatus } from "./audio";
export { quantityLayout, QUANTITY_CANVAS, QUANTITY_ITEM_SIZE } from "./layout";
export { isNewerSnapshot, isSnapshotCoherent, isSnapshotForLesson } from "./snapshot";
export { PILOT_BRAND_FR } from "./copy";
export type * from "./types";
