import { FileText, PlayCircle, Video } from 'lucide-react';
import { Link } from 'react-router';
import type { ItemResource } from '@/data/repo';
import { resultPath } from '@/search/describe';
import { skillsText } from '@/texts/skills';
import { resourceLabel } from './item-resource';

/** The lesson or the page of a thing to know, under it. */
export function ItemResourceLink({ resource }: { resource: ItemResource }) {
  const Icon =
    resource.transcript_id !== null ? Video : resource.file_id === null ? PlayCircle : FileText;
  return (
    <Link
      to={resultPath(resource)}
      className="inline-flex max-w-full items-center gap-1.5 self-start rounded text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="truncate">{resourceLabel(resource)}</span>
      {resource.seen === true && <span className="shrink-0">· {skillsText.resourceSeen}</span>}
    </Link>
  );
}
