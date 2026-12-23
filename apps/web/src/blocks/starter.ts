import { gridHasSound, type Block, type BlockKind } from '@damdipedia/shared';
import { blocksText } from '@/texts/blocks';

/** A block added by hand (spec 10.4): a few starting settings, changed in its window. */
export function starterBlock(kind: BlockKind): Block {
  switch (kind) {
    case 'table':
      return {
        kind,
        config: {
          title: '',
          columns: [
            { id: 'colonne-1', label: `${blocksText.newColumn} 1`, kind: 'text', unit: null },
            { id: 'colonne-2', label: `${blocksText.newColumn} 2`, kind: 'text', unit: null },
          ],
        },
        data: { rows: [{}] },
      };
    case 'sections':
      return {
        kind,
        config: { title: '', line_label: null, text_label: 'Texte', repeats: false },
        data: { sections: [{ name: `${blocksText.newSection} 1`, line: '', text: '', repeat: 1 }] },
      };
    case 'steps':
      return {
        kind,
        config: { title: '', durations: false },
        data: { steps: [{ text: '', minutes: null, done: false }] },
      };
    case 'grid':
      return {
        kind,
        config: {
          title: '',
          rows: [
            { id: 'ligne-1', label: `${blocksText.newGridRow} 1`, sound: 'high' },
            { id: 'ligne-2', label: `${blocksText.newGridRow} 2`, sound: 'low' },
          ],
          cells: 16,
          group: 4,
          count: 'beats',
        },
        data: { tempo: 90, on: {} },
      };
    case 'notation':
      return {
        kind,
        config: { title: '', format: 'monospace', instrument: 'guitar' },
        data: { text: '' },
      };
  }
}

/** The name a block shows: its title, or its kind. */
export function blockName(block: Block): string {
  return block.config.title || blocksText.kinds[block.kind];
}

/** What a block is set to hold: « Quantité (g), Ingrédient », « Intro, Couplet · Accords ». */
export function blockDetail(block: Block): string {
  switch (block.kind) {
    case 'table':
      return block.config.columns
        .map((column) => (column.unit ? `${column.label} (${column.unit})` : column.label))
        .join(', ');
    case 'sections': {
      const names = block.data.sections.map((section) => section.name).filter(Boolean);
      return [names.join(', '), block.config.line_label ?? '', block.config.text_label ?? '']
        .filter(Boolean)
        .join(' · ');
    }
    case 'steps':
      return block.config.durations ? blocksText.withDurations : '';
    case 'grid':
      return [
        block.config.rows.map((row) => row.label).join(', '),
        block.config.count === 'days'
          ? blocksText.counts.days
          : blocksText.cellCount(block.config.cells),
        gridHasSound(block) ? blocksText.withSound : '',
      ]
        .filter(Boolean)
        .join(' · ');
    case 'notation':
      return block.config.format === 'chords'
        ? `${blocksText.formats.chords} · ${blocksText.instruments[block.config.instrument]}`
        : blocksText.formats[block.config.format];
  }
}

/** « Tableau « Ingrédients » : Quantité (g), Ingrédient », as the guided creation lists it. */
export function blockSummary(block: Block): string {
  const head = blocksText.templateBlock(blocksText.kinds[block.kind], block.config.title);
  const detail = blockDetail(block);
  if (!detail) return head;
  return block.kind === 'steps' ? `${head}, ${detail}` : `${head} : ${detail}`;
}
