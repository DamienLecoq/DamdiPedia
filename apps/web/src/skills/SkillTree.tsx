import { LEVEL_NAMES } from '@damdipedia/shared';
import type { Space } from '@damdipedia/shared';
import {
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Link } from 'react-router';
import type { SkillLink, SkillSummary } from '@/data/repo';
import { common } from '@/texts/common';
import { skillsText } from '@/texts/skills';
import { skillTree } from './graph';
import { SkillBadge } from './SkillNode';

type SkillNodeData = {
  skill: SkillSummary;
  /** Where it opens: its space, this one when it belongs here. */
  href: string;
  label: string;
  external: boolean;
  open: boolean;
};

type SkillFlowNode = Node<SkillNodeData, 'skill'>;

/** A skill in the tree: the same round face as in the path, and its name. */
function SkillTreeNode({ data }: NodeProps<SkillFlowNode>) {
  const title = data.skill.title.trim() || common.untitled;
  return (
    <>
      <Handle type="target" position={Position.Top} isConnectable={false} className="opacity-0" />
      <Link
        to={data.href}
        aria-label={data.label}
        aria-current={data.open ? 'true' : undefined}
        className="nodrag nopan flex w-[160px] flex-col items-center gap-2 rounded-2xl p-1 text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring"
      >
        <SkillBadge level={data.skill.level} open={data.open} faded={data.external} />
        <span
          className={
            data.external
              ? 'text-center leading-tight font-bold text-muted-foreground italic'
              : 'text-center leading-tight font-extrabold'
          }
        >
          {title}
        </span>
      </Link>
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="opacity-0"
      />
    </>
  );
}

const NODE_TYPES = { skill: SkillTreeNode };

/**
 * The tree of a space (spec 6.4), drawn with React Flow: its skills by layers of prerequisites,
 * and the skills of other spaces they lead to or come from, faded (annex A5). Nothing moves by
 * hand: the links are made in the panel.
 */
export default function SkillTree({
  spaceId,
  spaceSkills,
  allSkills,
  links,
  spaces,
  openId,
}: {
  spaceId: string;
  spaceSkills: SkillSummary[];
  allSkills: SkillSummary[];
  links: SkillLink[];
  spaces: Space[];
  openId: string | null;
}) {
  const tree = skillTree(spaceSkills, allSkills, links);
  const names = new Map(spaces.map((space) => [space.id, space.name]));

  const nodes: SkillFlowNode[] = tree.nodes.map(({ skill, external, x, y }) => {
    const title = skill.title.trim() || common.untitled;
    const level = LEVEL_NAMES[skill.level];
    const home = external ? (skill.space_ids[0] ?? spaceId) : spaceId;
    const elsewhere = external ? names.get(home) : undefined;
    return {
      id: skill.id,
      type: 'skill',
      position: { x, y },
      origin: [0.5, 0],
      draggable: false,
      selectable: false,
      focusable: false,
      // React Flow lets no click through to a node that cannot be selected nor moved: its link
      // must be clickable all the same.
      style: { pointerEvents: 'all' },
      data: {
        skill,
        href: `/espaces/${home}?competence=${skill.id}`,
        label:
          elsewhere === undefined
            ? skillsText.node(title, level)
            : skillsText.nodeElsewhere(title, level, elsewhere),
        external,
        open: skill.id === openId,
      },
    };
  });

  const edges: Edge[] = tree.edges.map((edge) => ({
    id: edge.id,
    source: edge.from,
    target: edge.to,
    type: 'smoothstep',
    focusable: false,
    selectable: false,
    ...(edge.kind === 'prerequisite_of'
      ? {
          markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--primary)' },
          style: { stroke: 'var(--primary)', strokeWidth: 2.5 },
        }
      : { style: { stroke: 'var(--muted-foreground)', strokeWidth: 2, strokeDasharray: '6 6' } }),
  }));

  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={skillsText.treeLabel}
        className="h-[520px] overflow-hidden rounded-2xl border-2 border-border bg-card"
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          forceColorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
          minZoom={0.3}
          maxZoom={1.5}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          ariaLabelConfig={{
            'controls.ariaLabel': skillsText.treeControls,
            'controls.zoomIn.ariaLabel': skillsText.zoomIn,
            'controls.zoomOut.ariaLabel': skillsText.zoomOut,
            'controls.fitView.ariaLabel': skillsText.fitView,
          }}
          style={{ background: 'var(--card)' }}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <p className="text-[15px] text-muted-foreground">{skillsText.treeHint}</p>
    </div>
  );
}
