/**
 * The prompt templates' type (art.db `prompt_templates`, kept with its rows by ADR-022). The game no
 * longer builds prompts (T16-02 took them off the screens; T22-07 removed the builders).
 * @see docs/11_art_pipeline.md §5.2, docs/adr/ADR-022-no-prompt-tools.md
 */
export type PromptLang = 'en' | 'ja';
export type PromptSlot = 'MAIN' | 'ICON' | 'CARD' | 'STAND';

/** A template (art.db `prompt_templates`); the built-in ones have negative ids. */
export interface PromptTemplate {
  readonly id: number;
  readonly name: string;
  /** null = every slot. */
  readonly slot: PromptSlot | null;
  readonly lang: PromptLang;
  readonly body: string;
  readonly isDefault: boolean;
}
