import bundledLayout from '../layout/default.json';
import { BEAT_TRACK_ID } from './beat';
import { DeepReadonly, Keyframe, LayoutNode, LayoutNodeID, Tracks } from './types';

export const HOUSE_LAYOUT = parseLayout(bundledLayout.tree);

/** Parse a layout JSON array without retaining show data or UI state. */
export function parseLayout(input: unknown): LayoutNode[] {
  const raw: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  if (!Array.isArray(raw)) throw new Error('Layout must be an array');
  const ids = new Set<string>();
  const parseNode = (raw: unknown): LayoutNode => {
    if (!raw || typeof raw !== 'object') throw new Error('Layout nodes must be objects');
    const node = raw as Record<string, unknown>;
    if (typeof node.id !== 'string' || !node.id.trim()) throw new Error('Names must not be empty');
    if (ids.has(node.id)) throw new Error('Duplicate name: ' + node.id);
    ids.add(node.id);
    if (node.type === 'track') return { type: 'track', id: node.id };
    if (node.type !== 'group' || !Array.isArray(node.children)) {
      throw new Error('Expected a track or a group with children');
    }
    if (node.id === BEAT_TRACK_ID) throw new Error('Beat is reserved for the beat track');
    return { type: 'group', id: node.id, children: node.children.map(parseNode) };
  };
  return raw.map(parseNode);
}

export function validateLayoutTracks(layout: LayoutNode[], tracks: DeepReadonly<Tracks>) {
  for (const node of iterateNodes(...layout)) {
    if (node.type === 'group' && Object.prototype.hasOwnProperty.call(tracks, node.id)) {
      throw new Error('Group name conflicts with a show track: ' + node.id);
    }
  }
}

/** Join the chosen layout with any additional channels in this show. */
export function materializeLayout(
  tracks: DeepReadonly<Tracks>,
  layout = HOUSE_LAYOUT,
): LayoutNode[] {
  const remaining = new Set(Object.keys(tracks));
  remaining.delete(BEAT_TRACK_ID);
  let includesBeat = false;
  for (const node of iterateLeaves(...layout)) {
    remaining.delete(node.id);
    if (node.id === BEAT_TRACK_ID) includesBeat = true;
  }
  return [
    ...(tracks[BEAT_TRACK_ID] && !includesBeat
      ? [{ type: 'track' as const, id: BEAT_TRACK_ID }]
      : []),
    ...layout,
    ...Array.from(remaining)
      .sort()
      .map((id) => ({ type: 'track' as const, id })),
  ];
}

/**
 * Iterates over all nodes in the tree, including groups
 */
export function iterateNodes(...nodes: LayoutNode[]) {
  return {
    *[Symbol.iterator]() {
      const queue: LayoutNode[] = [];

      queue.push(...[...nodes].reverse());

      while (queue.length > 0) {
        const next = queue.pop();
        if (!next) break;

        yield next;

        if (next.type === 'group') {
          // Push in reverse order so they are iterated over immediately
          queue.push(...[...next.children].reverse());
        }
      }
    },
  };
}

/**
 * Iterates over all leaf nodes (tracks)
 */
export function iterateLeaves(...nodes: LayoutNode[]) {
  return {
    *[Symbol.iterator]() {
      for (let next of iterateNodes(...nodes)) {
        if (next.type === 'track') {
          yield next;
        }
      }
    },
  };
}

export function iterateTracks(layout: LayoutNode[], tracks: Tracks) {
  return {
    *[Symbol.iterator]() {
      for (let next of iterateNodes(...layout)) {
        if (next.type === 'track' && Object.prototype.hasOwnProperty.call(tracks, next.id)) {
          yield { node: next, track: tracks[next.id] };
        }
      }
    },
  };
}

/**
 * Iterates over all unlocked leaf nodes (tracks)
 */
export function iterateUnlockedTracks(layout: LayoutNode[], tracks: Tracks) {
  return {
    *[Symbol.iterator]() {
      for (const next of iterateLeaves(...layout)) {
        if (Object.prototype.hasOwnProperty.call(tracks, next.id) && !tracks[next.id].locked) {
          yield { node: next, track: tracks[next.id] };
        }
      }
    },
  };
}

export type LayoutRow = {
  type: 'track' | 'group';
  id: LayoutNodeID;
  depth: number;
  startY: number;
  endY: number;
  locked: boolean;
  collapsed?: boolean;
  hasVisibleTracks?: boolean;
  keyframes?: DeepReadonly<Keyframe[]>;
};

export function flattenTracks(
  nodes: readonly DeepReadonly<LayoutNode>[],
  tracks: DeepReadonly<Tracks> = {},
  collapsedGroups: ReadonlySet<LayoutNodeID> = new Set(),
): LayoutRow[] {
  const result: LayoutRow[] = [];

  // Need to be real constants
  const groupHeight = 30;
  const trackHeight = 30;

  let currentY = 0;

  function allLocked(node: DeepReadonly<LayoutNode>): boolean {
    if (node.type === 'track') return tracks[node.id]?.locked ?? false;
    return node.children.length > 0 && node.children.every(allLocked);
  }

  function traverse(node: DeepReadonly<LayoutNode>, currentDepth: number): boolean | null {
    if (node.type === 'track') {
      const track = tracks[node.id];
      result.push({
        type: 'track',
        id: node.id,
        depth: currentDepth,
        startY: currentY,
        endY: (currentY += trackHeight),
        locked: track?.locked ?? false,
        keyframes: track?.keyframes ?? [],
      });
      return track?.locked ?? false;
    }

    const row: LayoutRow = {
      type: 'group',
      id: node.id,
      depth: currentDepth,
      startY: currentY,
      endY: (currentY += groupHeight),
      locked: false,
      collapsed: collapsedGroups.has(node.id),
      hasVisibleTracks: false,
    };
    result.push(row);

    if (row.collapsed) {
      row.locked = allLocked(node);
      return null;
    }

    const childLockStates = node.children
      .map((child) => traverse(child, currentDepth + 1))
      .filter((locked): locked is boolean => locked !== null);
    row.hasVisibleTracks = childLockStates.length > 0;
    row.locked = childLockStates.length > 0 && childLockStates.every(Boolean);
    return row.hasVisibleTracks ? row.locked : null;
  }

  nodes.forEach((node) => traverse(node, 0));

  return result;
}
