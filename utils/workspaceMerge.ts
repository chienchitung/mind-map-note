import type { FileSystemNode, FileSystemTree, NotesContent } from '../types';

// Three-way merge of two copies of a workspace (this device's and the
// cloud's) against the copy both started from: what this device last
// saved to or loaded from the cloud. Only that copy's outline is kept (a
// hash per note, and each node's name, folder and trash state), so it's
// small enough for localStorage.
//
// Per note: changed on one side only → that side's version; changed on
// both, differently → this device's version stays in place and the
// cloud's is added next to it as a copy, so neither is lost. Names,
// folders and trash state merge the same way, field by field. A note
// deleted for good on one side and untouched on the other is deleted; if
// the other side changed it meanwhile, it's kept.

export interface WorkspaceCopy {
    tree: FileSystemTree;
    notes: NotesContent;
}

interface NodeOutline {
    name: string;
    parentId: string | null;
    deleted: boolean;
}

export interface SyncBase {
    nodes: Record<string, NodeOutline>;
    noteHashes: Record<string, string>;
}

export interface MergeResult extends WorkspaceCopy {
    // Notes changed on both sides, kept twice.
    conflictCount: number;
    // Whether anything from the cloud copy had to be brought in.
    changedLocally: boolean;
}

// cyrb53: a fast 53-bit string hash; collisions are irrelevant at this scale.
export const hashText = (text: string): string => {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};

const outline = (node: FileSystemNode): NodeOutline => ({
    name: node.name,
    parentId: node.parentId,
    deleted: Boolean(node.deletedAt),
});

export const makeSyncBase = (copy: WorkspaceCopy): SyncBase => {
    const nodes: Record<string, NodeOutline> = {};
    const noteHashes: Record<string, string> = {};
    for (const [id, node] of Object.entries(copy.tree)) {
        nodes[id] = outline(node);
        if (node.type === 'file') noteHashes[id] = hashText(copy.notes[id] ?? '');
    }
    return { nodes, noteHashes };
};

const sameOutline = (a: NodeOutline, b: NodeOutline) =>
    a.name === b.name && a.parentId === b.parentId && a.deleted === b.deleted;

// Whether a copy is still exactly the base (nothing changed since).
const unchangedSince = (copy: WorkspaceCopy, base: SyncBase): boolean => {
    const ids = Object.keys(copy.tree);
    if (ids.length !== Object.keys(base.nodes).length) return false;
    return ids.every(id => {
        const was = base.nodes[id];
        const node = copy.tree[id];
        if (!was || !sameOutline(outline(node), was)) return false;
        return node.type !== 'file' || base.noteHashes[id] === hashText(copy.notes[id] ?? '');
    });
};

const newId = () => `id_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

export const mergeWorkspaces = (
    local: WorkspaceCopy,
    cloud: WorkspaceCopy,
    base: SyncBase,
    copyName: (name: string) => string,
): MergeResult => {
    // Nothing changed here since the last sync: the cloud copy as it is.
    if (unchangedSince(local, base)) {
        return { tree: cloud.tree, notes: cloud.notes, conflictCount: 0, changedLocally: true };
    }

    const tree: FileSystemTree = {};
    const notes: NotesContent = {};
    let conflictCount = 0;
    let changedLocally = false;
    const now = Date.now();

    const localChangedNote = (id: string) => hashText(local.notes[id] ?? '') !== base.noteHashes[id];
    const cloudChangedNote = (id: string) => hashText(cloud.notes[id] ?? '') !== base.noteHashes[id];

    const ids = new Set([...Object.keys(local.tree), ...Object.keys(cloud.tree)]);
    for (const id of ids) {
        const mine = local.tree[id];
        const theirs = cloud.tree[id];
        const was = base.nodes[id];

        if (mine && theirs) {
            const pick = <K extends keyof NodeOutline>(field: K): NodeOutline[K] => {
                const m = outline(mine)[field];
                const t = outline(theirs)[field];
                if (!was || m === t) return m;
                if (m !== was[field]) return m; // changed here (wins over a different change there)
                return t;
            };
            const name = pick('name');
            const parentId = pick('parentId');
            const deleted = pick('deleted');
            const merged: FileSystemNode = {
                ...mine,
                name,
                parentId,
                childrenIds: [],
                updatedAt: Math.max(mine.updatedAt ?? 0, theirs.updatedAt ?? 0) || undefined,
            };
            if (deleted) merged.deletedAt = mine.deletedAt ?? theirs.deletedAt ?? now;
            else delete merged.deletedAt;
            if (name !== mine.name || parentId !== mine.parentId || deleted !== Boolean(mine.deletedAt)) changedLocally = true;
            tree[id] = merged;

            if (mine.type === 'file') {
                const m = local.notes[id] ?? '';
                const t = cloud.notes[id] ?? '';
                if (m === t || !cloudChangedNote(id)) {
                    notes[id] = m;
                } else if (!localChangedNote(id) || !(id in base.noteHashes)) {
                    // Only the cloud changed it (or no base to tell): take it,
                    // unless both have their own new text.
                    if (id in base.noteHashes || m === '') {
                        notes[id] = t;
                        changedLocally = true;
                    } else {
                        notes[id] = m;
                        addCopy(theirs, t, parentId);
                    }
                } else {
                    // Changed on both sides: keep this device's, add the cloud's.
                    notes[id] = m;
                    addCopy(theirs, t, parentId);
                }
            }
        } else if (mine) {
            // Not in the cloud copy: new here, or deleted for good there.
            const changedHere = !was || !sameOutline(outline(mine), was) || (mine.type === 'file' && localChangedNote(id));
            if (changedHere) {
                tree[id] = { ...mine, childrenIds: [] };
                if (mine.type === 'file') notes[id] = local.notes[id] ?? '';
            } else {
                changedLocally = true;
            }
        } else if (theirs) {
            // Not here: new in the cloud, or deleted for good here.
            const changedThere = !was || !sameOutline(outline(theirs), was) || (theirs.type === 'file' && cloudChangedNote(id));
            if (changedThere) {
                tree[id] = { ...theirs, childrenIds: [] };
                if (theirs.type === 'file') notes[id] = cloud.notes[id] ?? '';
                changedLocally = true;
            }
        }
    }

    function addCopy(source: FileSystemNode, content: string, parentId: string | null) {
        const id = newId();
        tree[id] = {
            ...source,
            id,
            name: copyName(source.name),
            parentId,
            childrenIds: [],
            createdAt: now,
            updatedAt: source.updatedAt ?? now,
        };
        delete tree[id].deletedAt;
        notes[id] = content;
        conflictCount += 1;
        changedLocally = true;
    }

    // Folder contents: the cloud's order, then this device's additions, then
    // anything else filed there (e.g. a kept copy, right after its original).
    const rootId = Object.keys(tree).find(id => tree[id].parentId === null && tree[id].type === 'folder');
    for (const node of Object.values(tree)) {
        if (node.parentId !== null && !tree[node.parentId] && rootId) node.parentId = rootId;
    }
    const childrenOf = new Map<string, string[]>();
    for (const node of Object.values(tree)) {
        if (node.parentId === null || node.deletedAt) continue;
        const list = childrenOf.get(node.parentId) ?? [];
        list.push(node.id);
        childrenOf.set(node.parentId, list);
    }
    for (const [parentId, members] of childrenOf) {
        const remaining = new Set(members);
        const ordered: string[] = [];
        const take = (id: string) => { if (remaining.delete(id)) ordered.push(id); };
        (cloud.tree[parentId]?.childrenIds ?? []).forEach(take);
        (local.tree[parentId]?.childrenIds ?? []).forEach(take);
        // A kept copy goes right after the note it was copied from.
        for (const id of [...remaining]) {
            const source = members.find(other => other !== id && tree[other].name !== tree[id].name && copyName(tree[other].name) === tree[id].name);
            const at = source ? ordered.indexOf(source) : -1;
            if (at >= 0) { ordered.splice(at + 1, 0, id); remaining.delete(id); }
        }
        remaining.forEach(id => ordered.push(id));
        tree[parentId].childrenIds = ordered;
    }

    return { tree, notes, conflictCount, changedLocally };
};
