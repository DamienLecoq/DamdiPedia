import type { ReactNode } from 'react';

interface Node {
  type?: unknown;
  text?: unknown;
  attrs?: { level?: unknown };
  content?: unknown;
}

function children(node: Node): Node[] {
  return Array.isArray(node.content) ? (node.content as Node[]) : [];
}

function inline(node: Node): string {
  if (typeof node.text === 'string') return node.text;
  return children(node).map(inline).join('');
}

function block(node: Node, key: number): ReactNode {
  const inner = () => children(node).map(block);
  switch (node.type) {
    case 'heading':
      return node.attrs?.level === 2 ? (
        <h3 key={key} className="text-xl font-extrabold">
          {inline(node)}
        </h3>
      ) : (
        <h4 key={key} className="text-lg font-extrabold">
          {inline(node)}
        </h4>
      );
    case 'bulletList':
      return (
        <ul key={key} className="list-disc pl-6">
          {inner()}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key} className="list-decimal pl-6">
          {inner()}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{inner()}</li>;
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="border-l-4 border-border-strong pl-4 text-muted-foreground"
        >
          {inner()}
        </blockquote>
      );
    case 'paragraph':
      return <p key={key}>{inline(node)}</p>;
    default:
      return children(node).length > 0 ? inner() : <p key={key}>{inline(node)}</p>;
  }
}

/**
 * A read-only view of a simple document (titles, paragraphs, lists, quotes): the text the AI
 * proposes, before it replaces the entry's.
 */
export function DocPreview({ doc }: { doc: unknown }) {
  const root = (typeof doc === 'object' && doc !== null ? doc : {}) as Node;
  return <div className="flex flex-col gap-2 leading-relaxed">{children(root).map(block)}</div>;
}
