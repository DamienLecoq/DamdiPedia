import type { AnyExtension, Extensions } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { StarterKit } from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';
import { Callout } from './callout';
import { ConfigBlock } from './config-block';
import { MentionNode } from './mention';
import { Tablature } from './tablature';

const lowlight = createLowlight(common);

/**
 * Blocks of step 1 (spec 10.4): paragraphs, headings, lists, task lists, quotes, callouts,
 * dividers, code with highlighting, tables and @ mentions of entries; the general blocks of step 6
 * (table, sections, steps) and text in a fixed-width font. Markdown shortcuts come with
 * each extension. Without `mention`, mentions are only known to the schema (no @ menu).
 */
export function contentExtensions(placeholder: string, mention?: AnyExtension): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      codeBlock: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    CodeBlockLowlight.configure({ lowlight }),
    Callout,
    ConfigBlock,
    Tablature,
    mention ?? MentionNode,
    Placeholder.configure({ placeholder }),
  ];
}
