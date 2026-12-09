/**
 * The custom-test UI kit: presentational pieces every custom-test screen is
 * assembled from. None fetches, none reads global state; they take values and
 * callbacks. Shapes come from src/lib/customTests/types.ts.
 */
export { default as AnswerInput, type AnswerInputProps } from "./AnswerInput";
export { default as ChoiceMark, type ChoiceMarkProps } from "./ChoiceMark";
export { CtDialogContent } from "./CtDialogContent";
export { default as ExamPickerList, type ExamPickerListProps } from "./ExamPickerList";
export { default as LibraryTabs, type LibraryTab, type LibraryTabsProps } from "./LibraryTabs";
export { default as ModeCards, type ModeCardsProps } from "./ModeCards";
export { NotFoundCard, type NotFoundCardProps } from "./NotFoundCard";
export { default as Notice, type NoticeAction, type NoticeProps, type NoticeTone } from "./Notice";
export { default as NumberField, type NumberFieldProps } from "./NumberField";
export { default as OptionContent, type OptionContentProps } from "./OptionContent";
export { default as Pager, type PagerProps } from "./Pager";
export { default as QuestionBody, type QuestionBodyProps } from "./QuestionBody";
export { default as ResultTiles, type ResultTilesProps } from "./ResultTiles";
export { default as ShareButton, type ShareButtonProps, type ShareChannel } from "./ShareButton";
export { HubSkeleton, ListSkeleton, ResultSkeleton, RunnerSkeleton, TreeSkeleton } from "./Skeletons";
export { default as SlowHint, type SlowHintProps } from "./SlowHint";
export { default as StudentOnly, type StudentOnlyProps } from "./StudentOnly";
export { SwitchRow, type SwitchRowProps } from "./SwitchRow";
export { CLOSE_TARGET_44, DRAWER_STILL } from "./targets";
export { default as TestCard, type TestCardAction, type TestCardProps } from "./TestCard";
export { default as TimeControl, type CtTimeChoice, type TimeControlProps } from "./TimeControl";
export { default as UndoStub, type UndoStubProps } from "./UndoStub";
export { SETTLE_MS, useTapGuard, type TapGuard } from "./useTapGuard";
export { default as VerdictOptions, type VerdictOptionsProps } from "./VerdictOptions";
