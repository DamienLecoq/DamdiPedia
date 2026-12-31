import { describe, expect, it } from 'vitest';
import {
  docToMarkdown,
  emptyExportTables,
  exportName,
  exportReadme,
  exportSummary,
  planExport,
  readExportData,
  relativeLink,
  safeName,
  type ExportTables,
} from '../src';

const text = (value: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });

describe('docToMarkdown', () => {
  it('writes the blocks of the editor', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('Accords')] },
        paragraph(
          text('Capo '),
          text('2', [{ type: 'bold' }]),
          text(', voir '),
          text('la vidéo', [{ type: 'link', attrs: { href: 'https://ex.com/a (b)' } }]),
        ),
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [paragraph(text('Em7'))] },
            {
              type: 'listItem',
              content: [
                paragraph(text('G')),
                {
                  type: 'orderedList',
                  attrs: { start: 3 },
                  content: [{ type: 'listItem', content: [paragraph(text('Dsus4'))] }],
                },
              ],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: true }, content: [paragraph(text('Intro'))] },
            { type: 'taskItem', attrs: { checked: false }, content: [paragraph(text('Solo'))] },
          ],
        },
        { type: 'callout', content: [paragraph(text('Garder le tempo'))] },
        { type: 'blockquote', content: [paragraph(text('Citation'))] },
        { type: 'codeBlock', attrs: { language: 'cpp' }, content: [text('int x = 1;')] },
        { type: 'horizontalRule' },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [paragraph(text('Accord'))] },
                { type: 'tableHeader', content: [paragraph(text('Doigté'))] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [paragraph(text('Em7'))] },
                { type: 'tableCell', content: [paragraph(text('022033 | x'))] },
              ],
            },
          ],
        },
      ],
    };
    expect(docToMarkdown(doc)).toBe(
      [
        '## Accords',
        '',
        'Capo **2**, voir [la vidéo](https://ex.com/a%20%28b%29)',
        '',
        '- Em7',
        '- G',
        '  3. Dsus4',
        '',
        '- [x] Intro',
        '- [ ] Solo',
        '',
        '> [!NOTE]',
        '> Garder le tempo',
        '',
        '> Citation',
        '',
        '```cpp',
        'int x = 1;',
        '```',
        '',
        '---',
        '',
        '| Accord | Doigté |',
        '| --- | --- |',
        '| Em7 | 022033 \\| x |',
      ].join('\n'),
    );
  });

  it('keeps nested marks valid and spaces outside the markers', () => {
    const doc = {
      type: 'doc',
      content: [
        paragraph(
          text('a ', [{ type: 'bold' }]),
          text('b', [{ type: 'bold' }, { type: 'italic' }]),
          text(' c'),
          text('code`', [{ type: 'code' }]),
        ),
      ],
    };
    expect(docToMarkdown(doc)).toBe('**a *b*** c`codeˋ`');
  });

  it('escapes what Markdown would read as syntax', () => {
    const doc = {
      type: 'doc',
      content: [
        paragraph(text('# pas un titre')),
        paragraph(text('1. pas une liste, *pas* en italique')),
        paragraph(text('- non'), { type: 'hardBreak' }, text('+ non plus')),
      ],
    };
    expect(docToMarkdown(doc)).toBe(
      '\\# pas un titre\n\n1\\. pas une liste, \\*pas\\* en italique\n\n\\- non\\\n\\+ non plus',
    );
  });

  it('turns mentions into links, or into @ when the entry is not exported', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const doc = {
      type: 'doc',
      content: [
        paragraph({ type: 'mention', attrs: { id, label: 'Wonderwall' } }, text(' et '), {
          type: 'mention',
          attrs: { id: '22222222-2222-4222-8222-222222222222', label: 'X' },
        }),
      ],
    };
    expect(
      docToMarkdown(doc, (target) =>
        target === id ? { href: 'Wonderwall.md', title: 'Wonderwall (live)' } : null,
      ),
    ).toBe('[Wonderwall (live)](Wonderwall.md) et @X');
  });

  it('gives nothing for an empty or missing document', () => {
    expect(docToMarkdown(null)).toBe('');
    expect(docToMarkdown({ type: 'doc', content: [paragraph()] })).toBe('');
  });
});

describe('names and links', () => {
  it('makes names every system accepts', () => {
    expect(safeName('AC/DC: Back in Black?', 'x')).toBe('AC DC Back in Black');
    expect(safeName('  ...  ', 'Sans titre')).toBe('Sans titre');
    expect(safeName('CON', 'x')).toBe('_CON');
    expect(safeName('.cache', 'x')).toBe('_.cache');
    expect(safeName('[[lien]]', 'x')).toBe('lien');
    expect(Array.from(safeName('é'.repeat(200), 'x'))).toHaveLength(80);
  });

  it('links files relative to each other, encoded', () => {
    expect(relativeLink('fiches/Jeux/Celeste.md', 'fiches/Jeux/Hollow Knight.md')).toBe(
      'Hollow%20Knight.md',
    );
    expect(relativeLink('journal/2026-12-13 Séance.md', 'fiches/Guitare/Wonderwall (2).md')).toBe(
      '../fiches/Guitare/Wonderwall%20%282%29.md',
    );
    expect(relativeLink('fiches/A/B.md', 'fiches/A/B/cours.pdf')).toBe('B/cours.pdf');
  });

  it('names the export after its day', () => {
    expect(exportName('2026-12-14T09:30:00.000Z')).toBe('damdipedia-2026-12-14');
  });
});

const ids = {
  guitar: '00000000-0000-4000-8000-000000000001',
  games: '00000000-0000-4000-8000-000000000002',
  song: '00000000-0000-4000-8000-0000000000a1',
  session: '00000000-0000-4000-8000-0000000000a2',
  game: '00000000-0000-4000-8000-0000000000b1',
  zelda: '00000000-0000-4000-8000-0000000000b2',
  totk: '00000000-0000-4000-8000-0000000000b3',
  twin: '00000000-0000-4000-8000-0000000000b4',
  loose: '00000000-0000-4000-8000-0000000000c1',
  trashed: '00000000-0000-4000-8000-0000000000c2',
};

function sampleTables(): ExportTables {
  const tables = emptyExportTables();
  tables.spaces = [
    { id: ids.games, name: 'Jeux vidéo', position: 2 },
    { id: ids.guitar, name: 'Guitare', position: 1 },
  ];
  tables.entry_types = [
    {
      id: 'type-song',
      name: 'Morceau',
      system_kind: null,
      fields: [
        {
          key: 'status',
          label: 'Statut',
          kind: 'status',
          options: [{ value: 'learned', label: 'Appris' }],
        },
        { key: 'capo', label: 'Capo', kind: 'number' },
        { key: 'tempo', label: 'Durée', kind: 'duration' },
      ],
    },
    { id: 'type-session', name: 'Séance', system_kind: 'session', fields: [] },
    {
      id: 'type-game',
      name: 'Jeu',
      system_kind: null,
      fields: [
        { key: 'series', label: 'Série', kind: 'entry_ref' },
        { key: 'true', label: 'true', kind: 'checkbox' },
      ],
    },
  ];
  const entry = (id: string, type: string, title: string, extra: Record<string, unknown> = {}) => ({
    id,
    type_id: type,
    title,
    fields: {},
    content: null,
    raw_text: null,
    deleted_at: null,
    created_at: `2026-12-1${Object.keys(tables.entries).length % 9}T10:00:00Z`,
    updated_at: '2026-12-14T10:00:00Z',
    search: "'wonderwall':1A",
    ...extra,
  });
  tables.entries = [
    entry(ids.song, 'type-song', 'Wonderwall', {
      fields: { status: 'learned', capo: 2, tempo: 90, _sources: {} },
      content: {
        type: 'doc',
        content: [paragraph(text('Voir '), { type: 'mention', attrs: { id: ids.session } })],
      },
    }),
    entry(ids.session, 'type-session', 'Guitare', {
      fields: { date: '2026-12-13' },
      raw_text: 'Joué Wonderwall\nCapo 2',
    }),
    entry(ids.zelda, 'type-game', 'The Legend of Zelda'),
    entry(ids.totk, 'type-game', 'Tears of the Kingdom', {
      fields: { series: ids.zelda, true: true },
    }),
    entry(ids.twin, 'type-game', 'tears of the kingdom'),
    entry(ids.loose, 'type-song', ''),
    entry(ids.trashed, 'type-song', 'Vieux', { deleted_at: '2026-12-14T08:00:00Z' }),
  ];
  tables.entry_spaces = [
    { entry_id: ids.song, space_id: ids.games },
    { entry_id: ids.song, space_id: ids.guitar },
    { entry_id: ids.session, space_id: ids.guitar },
    { entry_id: ids.zelda, space_id: ids.games },
    { entry_id: ids.totk, space_id: ids.games },
    { entry_id: ids.twin, space_id: ids.games },
  ];
  tables.relations = [
    { from_id: ids.totk, to_id: ids.zelda, kind: 'part_of' },
    { from_id: ids.session, to_id: ids.song, kind: 'evidence_for' },
  ];
  tables.files = [
    {
      id: 'file-1',
      entry_id: ids.song,
      bucket: 'files',
      path: 'owner/file-1',
      name: 'Tab: final.pdf',
      kind: 'pdf',
      size_bytes: 1200,
      page_count: 2,
      extract_status: 'done',
      created_at: '2026-12-14T10:00:00Z',
    },
    {
      id: 'file-2',
      entry_id: ids.song,
      bucket: 'files',
      path: 'owner/file-2',
      name: 'tab  final.PDF',
      kind: 'pdf',
      size_bytes: 10,
      page_count: null,
      extract_status: 'pending',
      created_at: '2026-12-14T11:00:00Z',
    },
    {
      id: 'file-3',
      entry_id: ids.song,
      bucket: 'files',
      path: 'owner/file-3',
      name: 'partial.png',
      kind: 'image',
      extract_status: 'uploading',
      created_at: '2026-12-14T12:00:00Z',
    },
  ];
  tables.file_pages = [{ id: 'page-1', file_id: 'file-1', page: 1, text: 'x', search: 'x' }];
  return tables;
}

describe('planExport', () => {
  const plan = planExport(sampleTables(), '2026-12-14T09:30:00.000Z');
  const textAt = (path: string) => plan.texts.find((item) => item.path === path)?.text;

  it('puts each entry in the folder of its first space, sessions in the journal', () => {
    expect(plan.texts.map((item) => item.path).sort()).toEqual([
      'corbeille/Vieux.md',
      'data.json',
      'fiches/Guitare/Wonderwall.md',
      'fiches/Jeux vidéo/Tears of the Kingdom.md',
      'fiches/Jeux vidéo/The Legend of Zelda.md',
      'fiches/Jeux vidéo/tears of the kingdom (2).md',
      'fiches/Sans espace/Sans titre.md',
      'journal/2026-12-13 Guitare.md',
    ]);
    expect(plan.entryCount).toBe(7);
  });

  it('places the files next to their entry, without the unfinished ones', () => {
    expect(plan.files).toEqual([
      {
        path: 'fiches/Guitare/Wonderwall/Tab final.pdf',
        fileId: 'file-1',
        bucket: 'files',
        storagePath: 'owner/file-1',
        size: 1200,
      },
      {
        path: 'fiches/Guitare/Wonderwall/tab final (2).pdf',
        fileId: 'file-2',
        bucket: 'files',
        storagePath: 'owner/file-2',
        size: 10,
      },
    ]);
  });

  it('puts the files of a capture not filed yet in « à ranger » (step 12)', () => {
    const tables = sampleTables();
    tables.files = [
      ...tables.files,
      {
        id: 'file-4',
        entry_id: null,
        capture_id: 'capture-1',
        bucket: 'files',
        path: 'owner/file-4',
        name: 'Cahier.jpg',
        kind: 'image',
        size_bytes: 300,
        extract_status: 'skipped',
        created_at: '2026-12-14T13:00:00Z',
      },
      {
        id: 'file-5',
        entry_id: null,
        capture_id: 'capture-1',
        bucket: 'files',
        path: 'owner/file-5',
        name: 'Pas arrivée.jpg',
        kind: 'image',
        extract_status: 'uploading',
        created_at: '2026-12-14T14:00:00Z',
      },
    ];
    const files = planExport(tables, '2026-12-14T09:30:00.000Z').files;
    expect(files.filter((file) => file.fileId === 'file-4')).toEqual([
      {
        path: 'à ranger/Cahier.jpg',
        fileId: 'file-4',
        bucket: 'files',
        storagePath: 'owner/file-4',
        size: 300,
      },
    ]);
    expect(files.some((file) => file.fileId === 'file-5')).toBe(false);
  });

  it('writes an entry with its fields in a YAML header, its files and its links', () => {
    expect(textAt('fiches/Guitare/Wonderwall.md')).toBe(
      [
        '---',
        'type: "Morceau"',
        'espaces:',
        '  - "Guitare"',
        '  - "Jeux vidéo"',
        'Statut: "Appris"',
        'Capo: 2',
        'Durée: "1 h 30"',
        'créée: "2026-12-10T10:00:00Z"',
        'modifiée: "2026-12-14T10:00:00Z"',
        `id: "${ids.song}"`,
        '---',
        '',
        '# Wonderwall',
        '',
        'Voir [Guitare](../../journal/2026-12-13%20Guitare.md)',
        '',
        '## Fichiers',
        '',
        '- [Tab final.pdf](Wonderwall/Tab%20final.pdf) · PDF · 2 pages',
        '- [tab final (2).pdf](Wonderwall/tab%20final%20%282%29.pdf) · PDF',
        '',
        '## Liens',
        '',
        '- Preuves : [Guitare](../../journal/2026-12-13%20Guitare.md)',
        '',
      ].join('\n'),
    );
  });

  it('lists the things to know of a skill, checked or not, in their order', () => {
    const tables = sampleTables();
    tables.entry_types.push({
      id: 'type-skill',
      name: 'Compétence',
      system_kind: 'skill',
      fields: [],
    });
    tables.entries.push({
      id: ids.loose.replace('c1', 'd1'),
      type_id: 'type-skill',
      title: 'Kanji',
      fields: {},
      created_at: '2026-12-15T10:00:00Z',
      updated_at: '2026-12-15T10:00:00Z',
    });
    tables.entry_spaces.push({ entry_id: ids.loose.replace('c1', 'd1'), space_id: ids.guitar });
    tables.skill_items = [
      {
        id: 'i2',
        skill_id: ids.loose.replace('c1', 'd1'),
        label: 'Les deux lectures [on/kun]',
        position: 2,
        done: false,
      },
      {
        id: 'i1',
        skill_id: ids.loose.replace('c1', 'd1'),
        label: 'Présentation',
        position: 1,
        done: true,
      },
    ];
    const kanji = planExport(tables, '2026-12-15T09:30:00.000Z').texts.find(
      (item) => item.path === 'fiches/Guitare/Kanji.md',
    )?.text;
    expect(kanji).toContain(
      '## Choses à savoir\n\n- [x] Présentation\n- [ ] Les deux lectures \\[on/kun\\]\n',
    );
  });

  it('links an entry field with [[…]] and quotes keys YAML would misread', () => {
    const totk = textAt('fiches/Jeux vidéo/Tears of the Kingdom.md') ?? '';
    expect(totk).toContain('Série: "[[The Legend of Zelda]]"\n"true": true\n');
    expect(totk).toContain(
      '- Fait partie de : [The Legend of Zelda](The%20Legend%20of%20Zelda.md)',
    );
    expect(textAt('fiches/Jeux vidéo/The Legend of Zelda.md')).toContain(
      '- Contient : [Tears of the Kingdom](Tears%20of%20the%20Kingdom.md)',
    );
  });

  it('keeps the original text of a session and marks an entry in the trash', () => {
    const untitled = sampleTables();
    untitled.entries = untitled.entries.map((row) =>
      row.id === ids.session ? { ...row, title: '' } : row,
    );
    const session = planExport(untitled, '2026-12-14T09:30:00.000Z').texts.find((item) =>
      item.path.startsWith('journal/'),
    );
    expect(session?.path).toBe('journal/2026-12-13 Séance.md');
    expect(session?.text).toContain('\n# Séance du 13/12/2026\n');
    expect(textAt('journal/2026-12-13 Guitare.md')).toContain(
      '## Texte d’origine\n\nJoué Wonderwall\n\nCapo 2\n',
    );
    expect(textAt('corbeille/Vieux.md')).toContain('supprimée: "2026-12-14T08:00:00Z"');
  });

  it('writes the marks and words of the days, a file per year (step 14)', () => {
    const tables: ExportTables = {
      ...emptyExportTables(),
      day_notes: [
        { day: '2027-01-01', rating: null, note: 'Repos.' },
        { day: '2026-12-31', rating: 4, note: 'Réveillon.\n*Hades* fini' },
        { day: '2026-12-30', rating: 2, note: '' },
        { day: '2026-12-29', rating: null, note: '  ' },
      ],
    };
    const plan = planExport(tables, '2027-01-01T10:00:00Z');
    const textAt = (path: string) => plan.texts.find((item) => item.path === path)?.text;
    expect(textAt('journal/Journées 2026.md')).toBe(
      '# Journées 2026\n\n## 30/12/2026 ★★☆☆☆\n\n## 31/12/2026 ★★★★☆\n\nRéveillon.\n\n\\*Hades\\* fini\n',
    );
    expect(textAt('journal/Journées 2027.md')).toBe('# Journées 2027\n\n## 01/01/2027\n\nRepos.\n');
  });

  it('puts every row in data.json, without the search vectors', () => {
    const data = JSON.parse(textAt('data.json') ?? '{}') as {
      format: string;
      version: number;
      files: Record<string, string>;
      tables: Record<string, Record<string, unknown>[]>;
    };
    expect(data.format).toBe('damdipedia-export');
    expect(data.version).toBe(1);
    expect(data.files).toEqual({
      'file-1': 'fiches/Guitare/Wonderwall/Tab final.pdf',
      'file-2': 'fiches/Guitare/Wonderwall/tab final (2).pdf',
    });
    expect(data.tables.entries).toHaveLength(7);
    expect(data.tables.entries?.[0]?.search).toBeUndefined();
    expect(data.tables.file_pages?.[0]).toEqual({
      id: 'page-1',
      file_id: 'file-1',
      page: 1,
      text: 'x',
    });
    expect(Object.keys(data.tables)).toHaveLength(28);
  });

  it('lists in the readme the files that could not be read', () => {
    const readme = exportReadme(plan, '2026-12-14T09:30:00.000Z', [
      'fiches/Guitare/Wonderwall/tab final (2).pdf',
    ]);
    expect(readme).toContain('Exporté le 2026-12-14. 7 fiches, 1 fichier joint.');
    expect(readme).toContain('- fiches/Guitare/Wonderwall/tab final (2).pdf');
  });

  it('names things the same way from one export to the next', () => {
    expect(planExport(sampleTables(), '2026-12-21T09:30:00.000Z').files).toEqual(plan.files);
  });
});

describe('readExportData', () => {
  const plan = planExport(sampleTables(), '2026-12-14T09:30:00.000Z');
  const json = JSON.parse(
    plan.texts.find((item) => item.path === 'data.json')?.text ?? '',
  ) as unknown;

  it('reads back the data.json of an export, files and tables', () => {
    const data = readExportData(json);
    expect(data?.exportedAt).toBe('2026-12-14T09:30:00.000Z');
    expect(data?.files['file-1']).toBe('fiches/Guitare/Wonderwall/Tab final.pdf');
    expect(data?.tables.entries).toHaveLength(sampleTables().entries.length);
  });

  it('refuses what is not an export, or a later format', () => {
    expect(readExportData(null)).toBeNull();
    expect(readExportData({ format: 'autre', version: 1, tables: {} })).toBeNull();
    expect(readExportData({ format: 'damdipedia-export', version: 99, tables: {} })).toBeNull();
    expect(
      readExportData({ format: 'damdipedia-export', version: 1, tables: { entries: [1] } }),
    ).toBeNull();
  });

  it('reads a table missing from an older export as empty', () => {
    const data = readExportData({ format: 'damdipedia-export', version: 1, tables: {} });
    expect(data?.tables.link_previews).toEqual([]);
  });

  it('counts spaces, entries, sessions and files', () => {
    const summary = exportSummary(sampleTables());
    expect(summary.files).toBe(sampleTables().files.length);
    expect(summary.sessions).toBeGreaterThan(0);
    expect(summary.entries + summary.sessions).toBeLessThanOrEqual(sampleTables().entries.length);
  });
});
