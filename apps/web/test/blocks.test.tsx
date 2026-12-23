import { BLOCK_NODE, templateDoc, type Block, type DocNode } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cellSeconds, gridSchedule } from '../src/blocks/grid-sound';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

const INGREDIENTS: Block = {
  kind: 'table',
  config: {
    title: 'Ingrédients',
    columns: [
      { id: 'quantite', label: 'Quantité', kind: 'number', unit: 'g' },
      { id: 'ingredient', label: 'Ingrédient', kind: 'text', unit: null },
    ],
  },
  data: { rows: [] },
};

const STEPS: Block = {
  kind: 'steps',
  config: { title: 'Préparation', durations: true },
  data: { steps: [] },
};

const RHYTHM: Block = {
  kind: 'grid',
  config: {
    title: 'Rythme',
    rows: [
      { id: 'charleston', label: 'Charleston', sound: 'high' },
      { id: 'grosse-caisse', label: 'Grosse caisse', sound: 'low' },
    ],
    cells: 8,
    group: 4,
    count: 'beats',
  },
  data: { tempo: 90, on: {} },
};

/** Enough of Web Audio for "Écouter": nodes that connect, start and stop, and nothing more. */
class FakeAudioContext {
  static made = 0;
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  constructor() {
    FakeAudioContext.made += 1;
  }
  resume() {
    return Promise.resolve();
  }
  private node() {
    const param = { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
    return {
      gain: param,
      frequency: param,
      type: '',
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
  }
  createGain() {
    return this.node();
  }
  createOscillator() {
    return this.node();
  }
  createBiquadFilter() {
    return this.node();
  }
  createBufferSource() {
    return this.node();
  }
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
}

/** A cooking space whose type Recette has a template: ingredients, then steps (annex A8). */
async function cooking() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Cuisine', color: 'orange', description: null });
  const recipe = await repo.createType({
    name: 'Recette',
    icon: 'book-open',
    fields: [],
    template: templateDoc([INGREDIENTS, STEPS]),
  });
  return { repo, space, recipe };
}

function blocksOf(content: unknown): Array<Record<string, unknown>> {
  const nodes = (content as DocNode | null)?.content ?? [];
  return nodes.filter((node) => node.type === BLOCK_NODE).map((node) => node.attrs ?? {});
}

describe('general blocks', () => {
  it('starts a new entry from its type’s template, filled from each block’s window', async () => {
    const { repo, space, recipe } = await cooking();
    const id = await repo.createEntry({ typeId: recipe.id, spaceIds: [space.id], title: 'Crêpes' });
    const { user } = renderApp(`/fiches/${id}`, repo);

    expect(await screen.findByText('Ingrédients')).toBeTruthy();
    expect(screen.getByText('Préparation')).toBeTruthy();
    expect(screen.getAllByText(/Vide : « Modifier »/)).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Modifier « Ingrédients »' }));
    let dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Ingrédients »' }));
    await user.type(dialog.getByLabelText('Quantité, ligne 1'), '250');
    await user.type(dialog.getByLabelText('Ingrédient, ligne 1'), 'farine');
    await user.click(dialog.getByRole('button', { name: 'Ajouter une ligne' }));
    await user.type(dialog.getByLabelText('Quantité, ligne 2'), '0,5');
    await user.type(dialog.getByLabelText('Ingrédient, ligne 2'), 'lait');
    await user.click(dialog.getByRole('button', { name: 'Ajouter une ligne' }));
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const table = within(screen.getByRole('table'));
    expect(table.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Quantité (g)',
      'Ingrédient',
    ]);
    expect(table.getAllByRole('row')).toHaveLength(3);
    expect(table.getByText('0,5')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Modifier « Préparation »' }));
    dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Préparation »' }));
    await user.type(dialog.getByLabelText('Étape'), 'Mélanger');
    await user.type(dialog.getByLabelText('Minutes'), '10');
    await user.click(dialog.getByRole('button', { name: 'Ajouter une étape' }));
    const second = within(dialog.getByRole('listitem', { name: 'Étape 2' }));
    await user.type(second.getByLabelText('Étape'), 'Laisser reposer');
    await user.type(second.getByLabelText('Minutes'), '60');
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Total : 1 h 10')).toBeTruthy();

    // Ticked from the entry, without opening the block.
    await user.click(screen.getByRole('checkbox', { name: 'Étape 1 faite' }));

    await waitFor(async () => {
      const entry = await repo.getEntry(id);
      const [table, steps] = blocksOf(entry?.content);
      expect(table?.data).toEqual({
        rows: [
          { quantite: 250, ingredient: 'farine' },
          { quantite: 0.5, ingredient: 'lait' },
        ],
      });
      expect(steps?.data).toEqual({
        steps: [
          { text: 'Mélanger', minutes: 10, done: true },
          { text: 'Laisser reposer', minutes: 60, done: false },
        ],
      });
      expect(entry?.content_text).toContain('250 g | farine');
      expect(entry?.content_text).toContain('Laisser reposer');
    }, SAVE);
  });

  it('adds a block by hand from one menu, and changes its settings, folded', async () => {
    const { repo, space, recipe } = await cooking();
    await repo.updateType(recipe.id, { template: null });
    const id = await repo.createEntry({ typeId: recipe.id, spaceIds: [space.id], title: 'Plan' });
    const { user } = renderApp(`/fiches/${id}`, repo);

    const toolbar = within(await screen.findByRole('toolbar', { name: 'Mise en forme' }));
    await user.click(toolbar.getByRole('button', { name: 'Ajouter un bloc' }));
    await user.click(await screen.findByRole('menuitem', { name: /Sections/ }));
    await user.click(await screen.findByRole('button', { name: 'Modifier « Sections »' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Sections »' }));
    await user.click(dialog.getByText('Réglages du bloc'));
    await user.type(dialog.getByLabelText('Titre'), 'Structure');
    await user.type(dialog.getByLabelText('Nom de la ligne courte'), 'Rythme');
    await user.click(dialog.getByLabelText('Une section peut se répéter (×2)'));
    const section = within(dialog.getByRole('listitem', { name: 'Section 1' }));
    await user.clear(section.getByLabelText('Nom'));
    await user.type(section.getByLabelText('Nom'), 'Couplet');
    await user.type(section.getByLabelText('Rythme'), 'BD HH SD HH');
    await user.clear(section.getByLabelText('Répétitions'));
    await user.type(section.getByLabelText('Répétitions'), '2');
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Structure')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Couplet ×2' })).toBeTruthy();
    await waitFor(async () => {
      const [block] = blocksOf((await repo.getEntry(id))?.content);
      expect(block?.config).toEqual({
        title: 'Structure',
        line_label: 'Rythme',
        text_label: 'Texte',
        repeats: true,
      });
    }, SAVE);
  });

  it('opens a song grid of before as a sections block', async () => {
    const { repo, space, recipe } = await cooking();
    const id = await repo.createEntry({ typeId: recipe.id, spaceIds: [space.id], title: 'Song' });
    await repo.updateEntry(id, {
      content: {
        type: 'doc',
        content: [
          {
            type: 'songGrid',
            attrs: {
              sections: [{ name: 'Intro', chords: 'Em7 G', repeat: 2, lyrics: '' }],
            },
          },
        ],
      },
    });
    renderApp(`/fiches/${id}`, repo);

    expect(await screen.findByRole('heading', { name: 'Intro ×2' })).toBeTruthy();
    expect(screen.getByLabelText('Accords : Em7 G')).toBeTruthy();
  });

  it('lists fields and blocks together in the type editor, blocks added from « Ajouter »', async () => {
    const { repo, space, recipe } = await cooking();
    await repo.updateType(recipe.id, {
      fields: [{ key: 'note', label: 'Note', kind: 'rating20' }],
    });
    const { user } = renderApp(`/reglages/types/${recipe.id}`, repo);

    const card = within(await screen.findByRole('region', { name: 'Ce que contient une fiche' }));
    // One list, in the order of the entry: the field, then the blocks of the template.
    const names = card
      .getAllByRole('button', { name: /^Retirer « / })
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual([
      'Retirer « Note »',
      'Retirer « Ingrédients »',
      'Retirer « Préparation »',
    ]);
    expect(card.getByText('Quantité (g), Ingrédient')).toBeTruthy();

    const form = within(card.getByRole('group', { name: 'Ajouter à la fiche' }));
    await user.type(form.getByLabelText('Nom'), 'Matériel');
    await user.selectOptions(form.getByLabelText('Genre'), 'Étapes (à cocher)');
    await user.click(form.getByRole('button', { name: 'Ajouter' }));
    await user.click(card.getByRole('button', { name: 'Retirer « Préparation »' }));

    // Its settings open unfolded.
    await user.click(card.getByRole('button', { name: 'Régler « Matériel »' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Matériel »' }));
    await user.click(dialog.getByLabelText('Chaque étape a une durée'));
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => {
      const type = (await repo.listTypes()).find((one) => one.id === recipe.id);
      expect(blocksOf(type?.template).map((block) => block.kind)).toEqual(['table', 'steps']);
    }, SAVE);
    const id = await repo.createEntry({ typeId: recipe.id, spaceIds: [space.id], title: 'Pain' });
    const blocks = blocksOf((await repo.getEntry(id))?.content);
    expect(blocks[1]).toMatchObject({ config: { title: 'Matériel', durations: true } });
  });

  it('asks the AI what the type lacks, fields and blocks, kept once saved', async () => {
    const { repo, recipe } = await cooking();
    await repo.updateType(recipe.id, { template: null });
    const typeContents = vi.fn(() =>
      Promise.resolve({
        fields: [{ key: 'note', label: 'Note', kind: 'rating20' as const }],
        blocks: [INGREDIENTS],
      }),
    );
    const { user } = renderApp(`/reglages/types/${recipe.id}`, repo, { typeContents });

    await user.click(await screen.findByRole('button', { name: 'Proposer avec l’IA' }));
    expect(await screen.findByText(/2 éléments ajoutés/)).toBeTruthy();
    expect(typeContents).toHaveBeenCalledWith(recipe.id);
    expect(screen.getByRole('button', { name: 'Retirer « Note »' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retirer « Ingrédients »' })).toBeTruthy();
    // Not stored before "Enregistrer".
    expect((await repo.listTypes()).find((one) => one.id === recipe.id)?.template).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => {
      const type = (await repo.listTypes()).find((one) => one.id === recipe.id);
      expect(type?.fields.map((def) => def.label)).toEqual(['Note']);
      expect(blocksOf(type?.template).map((block) => block.kind)).toEqual(['table']);
    }, SAVE);
  });

  describe('notation', () => {
    async function blankEntry() {
      const repo = newRepo();
      const space = await repo.createSpace({ name: 'Musique', color: 'violet', description: null });
      const type = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
      const id = await repo.createEntry({
        typeId: type.id,
        spaceIds: [space.id],
        title: 'Riptide',
      });
      return { repo, id };
    }

    it('shows chords as text, their diagrams for the chosen instrument on demand', async () => {
      const { repo, id } = await blankEntry();
      const { user } = renderApp(`/fiches/${id}`, repo);

      await user.click(await screen.findByRole('button', { name: 'Ajouter un bloc' }));
      await user.click(await screen.findByRole('menuitem', { name: /Notation/ }));
      await user.click(await screen.findByRole('button', { name: 'Modifier « Notation »' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Notation »' }));
      await user.selectOptions(dialog.getByLabelText('Format'), 'Accords en diagrammes');
      await user.selectOptions(dialog.getByLabelText('Instrument'), 'Ukulélé');
      await user.type(dialog.getByLabelText('Texte'), 'Am G C');
      expect(await dialog.findByRole('img', { name: 'Accord Am' })).toBeTruthy();
      await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByText('Am G C')).toBeTruthy();
      await user.click(screen.getByText('Diagrammes (ukulélé)'));
      expect(screen.getByRole('img', { name: 'Accord G' })).toBeTruthy();
      await waitFor(async () => {
        const [block] = blocksOf((await repo.getEntry(id))?.content);
        expect(block).toMatchObject({
          config: { format: 'chords', instrument: 'ukulele' },
          data: { text: 'Am G C' },
        });
      }, SAVE);
    });

    it('draws a formula, and says when one does not read', async () => {
      const { repo, id } = await blankEntry();
      const { user } = renderApp(`/fiches/${id}`, repo);

      await user.click(await screen.findByRole('button', { name: 'Ajouter un bloc' }));
      await user.click(await screen.findByRole('menuitem', { name: /Notation/ }));
      await user.click(await screen.findByRole('button', { name: 'Modifier « Notation »' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Notation »' }));
      await user.selectOptions(dialog.getByLabelText('Format'), 'Formule (LaTeX)');
      await user.click(dialog.getByLabelText('Texte'));
      await user.paste('x^2 + 1\n\n\\frac{1}{');
      const preview = within(await dialog.findByRole('region', { name: 'Aperçu' }));
      expect(await preview.findByText(/n’a pas pu être lue/)).toBeTruthy();
      expect(preview.getByText('\\frac{1}{')).toBeTruthy();
      expect(
        preview.getAllByText((_, node) => node?.classList.contains('katex') ?? false),
      ).not.toHaveLength(0);
    });
  });

  describe('grid', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('is checked cell by cell from the entry, and listened to in a loop', async () => {
      vi.stubGlobal('AudioContext', FakeAudioContext);
      const repo = newRepo();
      const space = await repo.createSpace({ name: 'Batterie', color: 'blue', description: null });
      const song = await repo.createType({
        name: 'Morceau de batterie',
        icon: 'music',
        fields: [],
        template: templateDoc([RHYTHM]),
      });
      const id = await repo.createEntry({
        typeId: song.id,
        spaceIds: [space.id],
        title: 'Billie Jean',
      });
      const { user } = renderApp(`/fiches/${id}`, repo);

      const first = await screen.findByRole('button', { name: 'Grosse caisse, case 1' });
      expect(first.getAttribute('aria-pressed')).toBe('false');
      await user.click(first);
      await user.click(screen.getByRole('button', { name: 'Charleston, case 3' }));
      expect(
        screen.getByRole('button', { name: 'Grosse caisse, case 1' }).getAttribute('aria-pressed'),
      ).toBe('true');
      expect(screen.getByText('90 bpm')).toBeTruthy();

      await user.click(screen.getByRole('button', { name: 'Écouter' }));
      expect(await screen.findByRole('button', { name: 'Arrêter' })).toBeTruthy();
      expect(FakeAudioContext.made).toBe(1);
      await user.click(screen.getByRole('button', { name: 'Arrêter' }));
      expect(await screen.findByRole('button', { name: 'Écouter' })).toBeTruthy();

      await waitFor(async () => {
        const blocks = blocksOf((await repo.getEntry(id))?.content);
        expect(blocks[0]?.data).toEqual({
          tempo: 90,
          on: { 'grosse-caisse': [0], charleston: [2] },
        });
      }, SAVE);
    });

    it('has its lines, sounds and tempo set in its window', async () => {
      const repo = newRepo();
      const space = await repo.createSpace({ name: 'Sport', color: 'lime', description: null });
      const type = await repo.createType({ name: 'Séance type', icon: 'dumbbell', fields: [] });
      const id = await repo.createEntry({
        typeId: type.id,
        spaceIds: [space.id],
        title: 'Haut du corps',
      });
      const { user } = renderApp(`/fiches/${id}`, repo);

      await user.click(await screen.findByRole('button', { name: 'Ajouter un bloc' }));
      await user.click(await screen.findByRole('menuitem', { name: /Grille/ }));
      await user.click(await screen.findByRole('button', { name: 'Modifier « Grille »' }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Modifier « Grille »' }));
      await user.click(dialog.getByText('Réglages du bloc'));
      await user.selectOptions(dialog.getByLabelText('Compter'), 'Par jours (Lun, Mar…)');
      const names = dialog.getAllByLabelText('Nom de la ligne');
      await user.clear(names[0]!);
      await user.type(names[0]!, 'Pompes');
      await user.click(dialog.getByRole('button', { name: 'Retirer la ligne Ligne 2' }));
      await user.selectOptions(dialog.getByLabelText('Son'), 'Aucun');
      // Without a sound, no tempo to set.
      expect(dialog.queryByLabelText('Tempo (bpm)')).toBeNull();
      await user.click(dialog.getByRole('button', { name: 'Pompes, Mer' }));
      await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));

      expect(await screen.findByText('Dim')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Écouter' })).toBeNull();
      await waitFor(async () => {
        const [block] = blocksOf((await repo.getEntry(id))?.content);
        expect(block).toMatchObject({
          config: { rows: [{ label: 'Pompes', sound: null }], cells: 7, count: 'days' },
          data: { on: { 'ligne-1': [2] } },
        });
      }, SAVE);
    });

    it('plays each checked cell with its line’s sound, a beat being a group of cells', () => {
      if (RHYTHM.kind !== 'grid') throw new Error('no grid');
      const grid = {
        ...RHYTHM,
        data: { tempo: 120, on: { charleston: [0, 2], 'grosse-caisse': [0] } },
      };
      expect(gridSchedule(grid).slice(0, 3)).toEqual([['high', 'low'], [], ['high']]);
      expect(cellSeconds(120, 4)).toBe(0.125);
    });
  });
});
