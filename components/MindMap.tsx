import React, { useRef, useMemo, useEffect, useCallback, useState, forwardRef, useImperativeHandle } from 'react';
import * as d3 from 'd3';
import { MindMapNode, MindMapLayout, Images } from '../types';
import { PlusIcon, MinusIcon, ResetZoomIcon, FullMapIcon, ImageIcon, XIcon, CheckIcon } from './icons';
import { stripInlineMarkdown } from '../utils/markdownParser';
import { compressImageFile } from '../utils/imageCompression';
import { foldSlides } from '../utils/foldSlides';
import SlideViewer from './SlideViewer';
import { useTranslation } from '../contexts/LanguageContext';

const PADDING_X = 24;
const PADDING_Y = 16;
const MAX_NODE_WIDTH = 280;
const HORIZONTAL_GAP = 80;
const VERTICAL_GAP = 24;
const IMAGE_HEIGHT = 120;
// Room for a widescreen picture at that height, however short the text.
const IMAGE_NODE_WIDTH = 240;
// The button with a node's slides, next to its text.
const SLIDES_BUTTON_WIDTH = 46;
// A to-do's box, and how many are done next to what they are listed under.
const TASK_BOX_WIDTH = 26;
const TASK_COUNT_WIDTH = 40;

const taskCount = (node: MindMapNode): { done: number; total: number } | null => {
  const tasks = node.children?.filter(child => child.checked !== undefined) ?? [];
  return tasks.length ? { done: tasks.filter(task => task.checked).length, total: tasks.length } : null;
};


// The tree layout: how far each level is indented, where its line runs down
// from the parent, and the space between lines (more before a new branch).
const TREE_INDENT = 30;
const TREE_LINE_INSET = 14;
const TREE_GAP = 10;
const TREE_BRANCH_GAP = 20;
const TREE_CORNER = 8;
// What's left free at the sides on a phone, on the right for the fold button.
const TREE_MARGIN = 16;
const TREE_MIN_NODE_WIDTH = 150;

// Zoom levels the +/- buttons and shortcuts step through, as in XMind.
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const MIN_ZOOM = ZOOM_STEPS[0];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

const zoomButtonClass = "p-2 rounded-full hover:bg-border-color/50 transition-all duration-150 ease-apple active:scale-90 text-text-secondary";

const ZoomControls: React.FC<{
  onZoomIn: () => void;
  onZoomOut: () => void;
  onActualSize: () => void;
  onFit: () => void;
  // The percentage is written straight into this button on every zoom
  // frame, so zooming doesn't re-render the whole map.
  zoomLabelRef: React.Ref<HTMLButtonElement>;
}> = ({ onZoomIn, onZoomOut, onActualSize, onFit, zoomLabelRef }) => {
  const { t } = useTranslation();
  return (
    <div className="glass-surface absolute bottom-4 right-4 shadow-apple-md rounded-full p-1 flex items-center gap-0.5 border border-border-color/60 z-10">
      <button onClick={onZoomOut} title={`${t('mindMap.zoomOut')} (Cmd/Ctrl -)`} aria-label={t('mindMap.zoomOut')} className={zoomButtonClass}>
        <MinusIcon className="w-5 h-5" />
      </button>
      <button ref={zoomLabelRef} onClick={onActualSize} title={t('mindMap.actualSize')} aria-label={t('mindMap.actualSize')} className="min-w-[3.25rem] px-1 py-1.5 rounded-full hover:bg-border-color/50 transition-colors duration-150 ease-apple text-xs font-medium tabular-nums text-text-secondary">
        100%
      </button>
      <button onClick={onZoomIn} title={`${t('mindMap.zoomIn')} (Cmd/Ctrl +)`} aria-label={t('mindMap.zoomIn')} className={zoomButtonClass}>
        <PlusIcon className="w-5 h-5" />
      </button>
      <button onClick={onFit} title={`${t('mindMap.resetView')} (Cmd/Ctrl 0)`} aria-label={t('mindMap.resetView')} className={zoomButtonClass}>
        <ResetZoomIcon className="w-5 h-5" />
      </button>
    </div>
  );
};

// Phones pinch to zoom: one button, for all of the map and back.
const OverviewButton: React.FC<{ isOverview: boolean; onToggle: () => void }> = ({ isOverview, onToggle }) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onToggle}
      className="glass-surface-solid absolute right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] z-10 h-11 px-4 flex items-center gap-2 rounded-full border border-border-color/60 shadow-apple-md text-sm font-medium text-text-main"
    >
      <FullMapIcon className="w-4 h-4" />
      {t(isOverview ? 'mindMap.readable' : 'mindMap.overview')}
    </button>
  );
};

interface MindMapProps {
  data: MindMapNode;
  layout: MindMapLayout;
  onNodeUpdate: (nodeId: string, newName: string) => void;
  // `dataUrl` sets/replaces the node's image; `null` removes it entirely.
  onNodeImageUpdate: (nodeId: string, dataUrl: string | null) => void;
  onTaskToggle: (nodeId: string) => void;
  selectedNodeId: string | null;
  setSelectedNodeId: (id: string | null) => void;
  images: Images;
  theme: 'light' | 'dark';
  // Used only to detect an actual note switch (see the view-reset effect
  // below) — `data` itself is a fresh object on every keystroke, so keying
  // the reset off it would recenter the canvas on every single edit.
  noteId: string | null;
  // Phones: the map opens readable rather than whole, and one tap edits.
  compact?: boolean;
  // Looking only: zooming, moving and folding.
  readOnly?: boolean;
}

export interface MindMapHandle {
  exportAsJPG: () => void;
}

// A soft drop shadow applied to "card" style nodes (depth 2+) for an Apple-like
// floating-surface feel, without touching stroke/fill (which theming handles).
const CARD_SHADOW = 'drop-shadow(0 1px 2px rgba(0,0,0,0.06)) drop-shadow(0 4px 10px rgba(0,0,0,0.08))';

const getNodeStyles = (depth: number, theme: 'light' | 'dark') => {
    const isDark = theme === 'dark';
    const baseText: React.CSSProperties = {
        fontFamily: `-apple-system, BlinkMacSystemFont, "SF Pro Text", ui-sans-serif, system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"`,
        fontWeight: 500,
        fontSize: '14px',
        lineHeight: 1.45,
        letterSpacing: '-0.005em',
        overflowWrap: 'break-word',
        // Distributes wrapped lines evenly instead of letting the last line
        // trail off with one or two orphaned characters — the main cause of
        // compound Chinese terms (e.g. 心智圖) splitting mid-word.
        textWrap: 'balance',
    };
    const basePadding = `${PADDING_Y / 2}px ${PADDING_X / 2}px`;

    switch (depth) {
        case 0: // Root — a bold, filled accent capsule
            return {
                rect: { fill: 'var(--color-accent)', stroke: 'transparent' } as React.CSSProperties,
                text: { ...baseText, color: '#ffffff', fontWeight: 600 },
                padding: basePadding,
                rx: 18,
            };
        case 1: // Level 2 — a soft tinted chip in the accent color
            return {
                rect: {
                    fill: isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 113, 227, 0.1)',
                    stroke: 'transparent',
                } as React.CSSProperties,
                text: { ...baseText, color: 'var(--color-accent)', fontWeight: 600 },
                padding: basePadding,
                rx: 14,
            };
        default: // Level 3+ — a clean elevated card, floating above the canvas
            return {
                rect: {
                    fill: 'var(--color-elevated)',
                    stroke: 'var(--color-border-color)',
                    strokeWidth: 1,
                    filter: CARD_SHADOW,
                } as React.CSSProperties,
                text: { ...baseText, color: 'var(--color-text-main)' },
                padding: basePadding,
                rx: 12,
            };
    }
};

const MindMap = forwardRef<MindMapHandle, MindMapProps>(({ data: note, layout, onNodeUpdate, onNodeImageUpdate, onTaskToggle, selectedNodeId, setSelectedNodeId, images, theme, noteId, compact = false, readOnly = false }, ref) => {
  const { t } = useTranslation();
  const { tree: data, slidesOf } = useMemo(() => foldSlides(note), [note]);
  const [slidesOpenId, setSlidesOpenId] = useState<string | null>(null);
  const closeSlides = useCallback(() => setSlidesOpenId(null), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const measurementRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown>>(undefined);

  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [isOverview, setIsOverview] = useState(false);
  useEffect(() => { if (readOnly) setEditingNodeId(null); }, [readOnly]);
  const [nodeSizes, setNodeSizes] = useState<Map<string, { width: number; height: number }>>(new Map());
  // One shared hidden file input for every node's "insert image" button —
  // this ref tracks which node the next selected file belongs to, set right
  // before the input is opened.
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageTargetNodeIdRef = useRef<string | null>(null);

  const handleNodeImageFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow choosing the same file again next time
    const targetNodeId = imageTargetNodeIdRef.current;
    imageTargetNodeIdRef.current = null;
    if (!file || !targetNodeId) return;
    const dataUrl = await compressImageFile(file);
    onNodeImageUpdate(targetNodeId, dataUrl);
  };

  useImperativeHandle(ref, () => ({
    exportAsJPG: () => {
        if (!svgRef.current || !gRef.current || !svgContainerRef.current) return;

        const EXPORT_PADDING = 40;
        const scale = 2; 
        const svgNode = svgRef.current;
        const gNode = gRef.current;
        
        const bbox = gNode.getBBox();

        const canvasWidth = (bbox.width + EXPORT_PADDING * 2) * scale;
        const canvasHeight = (bbox.height + EXPORT_PADDING * 2) * scale;

        const canvas = document.createElement('canvas');
        canvas.width = canvasWidth;
        canvas.height = canvasHeight;
        const ctx = canvas.getContext('2d');

        if (!ctx) return;
        
        const computedStyle = getComputedStyle(svgContainerRef.current);
        ctx.fillStyle = computedStyle.backgroundColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        const svgClone = svgNode.cloneNode(true) as SVGSVGElement;
        svgClone.setAttribute('width', `${canvasWidth}`);
        svgClone.setAttribute('height', `${canvasHeight}`);
        
        const gClone = svgClone.querySelector('g');
        if (gClone) {
            const transformX = (-bbox.x + EXPORT_PADDING) * scale;
            const transformY = (-bbox.y + EXPORT_PADDING) * scale;
            gClone.setAttribute('transform', `translate(${transformX}, ${transformY}) scale(${scale})`);
        }

        const cssText = Array.from(document.styleSheets)
          .map(sheet => {
            try {
              return Array.from(sheet.cssRules).map(rule => rule.cssText).join('');
            } catch (e) {
              console.warn("Could not read stylesheet for export.", e);
              return '';
            }
          })
          .join('');

        const styleEl = document.createElement('style');
        styleEl.textContent = cssText;
        const defsEl = document.createElement('defs');
        defsEl.appendChild(styleEl);
        svgClone.insertBefore(defsEl, svgClone.firstChild);

        const svgString = new XMLSerializer().serializeToString(svgClone);
        const svgDataUrl = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`;

        const img = new Image();

        img.onload = () => {
            ctx.drawImage(img, 0, 0);
            
            const jpgUrl = canvas.toDataURL('image/jpeg', 1.0);
            const a = document.createElement('a');
            a.href = jpgUrl;
            a.download = 'mind-map.jpg';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        };

        img.onerror = (e) => {
            console.error("Failed to load SVG image for export", e);
        };

        img.src = svgDataUrl;
    }
  }));

  // On a phone, the deeper a line of the tree is indented, the narrower it
  // is, so the whole width of the tree fits the screen.
  const isNarrowTree = compact && layout === MindMapLayout.Tree;
  const treeWidth = isNarrowTree ? dimensions.width - TREE_MARGIN * 2 : null;

  // Effect to pre-calculate the size of each node based on its wrapped text content.
  useEffect(() => {
    if (!data || !measurementRef.current) return;
    
    const newSizes = new Map<string, { width: number, height: number }>();
    const hierarchy = d3.hierarchy(data);
    
    hierarchy.each(node => {
        if (measurementRef.current) {
            const { text, padding } = getNodeStyles(node.depth, theme);
            // Mirror the exact text style (weight, family, spacing, wrap
            // behavior) the real node renders with — depth 0/1 use a bolder
            // weight than the default, and measuring at the wrong weight
            // under-sizes the box, causing the real render to wrap one more
            // line than what was measured for.
            Object.assign(measurementRef.current.style, text as Record<string, string>);
            measurementRef.current.style.padding = padding;
            measurementRef.current.innerText = stripInlineMarkdown(node.data.name);
            const buttonWidth = (slidesOf.has(node.data.id) ? SLIDES_BUTTON_WIDTH : 0)
                + (node.data.checked !== undefined ? TASK_BOX_WIDTH : 0)
                + (taskCount(node.data) ? TASK_COUNT_WIDTH : 0);
            const maxWidth = treeWidth === null ? MAX_NODE_WIDTH
                : Math.max(TREE_MIN_NODE_WIDTH, Math.min(MAX_NODE_WIDTH, treeWidth - node.depth * TREE_INDENT - buttonWidth));
            measurementRef.current.style.maxWidth = `${maxWidth}px`;
            const rect = measurementRef.current.getBoundingClientRect();
            
            const hasImage = !!node.data.imageUrl;
            const imageContribution = hasImage ? IMAGE_HEIGHT + PADDING_Y / 2 : 0;
            
            newSizes.set(node.data.id, { 
                width: (hasImage ? Math.max(rect.width, IMAGE_NODE_WIDTH) : rect.width)
                    + buttonWidth,
                height: rect.height + imageContribution 
            });
        }
    });
    setNodeSizes(newSizes);
  }, [data, slidesOf, theme, treeWidth]);


  const { links, nodes } = useMemo(() => {
    if (!data || nodeSizes.size === 0) return { links: [], nodes: [] };

    // structuredClone avoids the string-serialize round trip JSON.parse(JSON.stringify(...))
    // does — same result for this plain-object tree, meaningfully cheaper on
    // every collapse/expand toggle (this memo depends on collapsedNodes).
    const fullRoot = d3.hierarchy(structuredClone(data));
    
    const getNodeHeight = (node: d3.HierarchyNode<MindMapNode>) => nodeSizes.get(node.data.id)?.height || 0;
    const getNodeWidth = (node: d3.HierarchyNode<MindMapNode>) => nodeSizes.get(node.data.id)?.width || 0;

    // A two-pass layout function for horizontal trees (Logic, MindMap)
    const computeHorizontalLayout = (rootNode: d3.HierarchyNode<MindMapNode>) => {
        // First pass: post-order traversal to calculate subtree spans (heights)
        rootNode.eachAfter(node => {
            const isCollapsed = collapsedNodes.has(node.data.id);
            const nodeHeight = getNodeHeight(node);
            let childrenSpan = 0;
            if (node.children && !isCollapsed) {
                childrenSpan = node.children.reduce((acc, child) => acc + (child as any).subtreeSpan, 0) + (node.children.length - 1) * VERTICAL_GAP;
            }
            (node as any).subtreeSpan = Math.max(nodeHeight, childrenSpan);
        });

        // Second pass: pre-order traversal to set final positions
        const setPositions = (node: d3.HierarchyNode<MindMapNode>, x: number, y: number) => {
            const pointNode = node as d3.HierarchyPointNode<MindMapNode>;
            pointNode.x = x;
            pointNode.y = y;

            const isCollapsed = collapsedNodes.has(node.data.id);
            if (node.children && !isCollapsed) {
                const totalChildrenSpan = (node as any).subtreeSpan;
                let childXOffset = x - totalChildrenSpan / 2;

                node.children.forEach(child => {
                    const childSubtreeSpan = (child as any).subtreeSpan;
                    const childY = y + getNodeWidth(node) / 2 + getNodeWidth(child) / 2 + HORIZONTAL_GAP;
                    setPositions(child, childXOffset + childSubtreeSpan / 2, childY);
                    childXOffset += childSubtreeSpan + VERTICAL_GAP;
                });
            }
        };
        setPositions(rootNode, 0, 0);
    };
    
    // A two-pass layout function for vertical trees (Organizational)
    const computeVerticalLayout = (rootNode: d3.HierarchyNode<MindMapNode>) => {
        rootNode.eachAfter(node => {
            const isCollapsed = collapsedNodes.has(node.data.id);
            const nodeWidth = getNodeWidth(node);
            let childrenSpan = 0;
            if (node.children && !isCollapsed) {
                childrenSpan = node.children.reduce((acc, child) => acc + (child as any).subtreeSpan, 0) + (node.children.length - 1) * HORIZONTAL_GAP;
            }
            (node as any).subtreeSpan = Math.max(nodeWidth, childrenSpan);
        });

        const setPositions = (node: d3.HierarchyNode<MindMapNode>, x: number, y: number) => {
            const pointNode = node as d3.HierarchyPointNode<MindMapNode>;
            pointNode.x = x;
            pointNode.y = y;

            const isCollapsed = collapsedNodes.has(node.data.id);
            if (node.children && !isCollapsed) {
                const totalChildrenSpan = (node as any).subtreeSpan;
                let childXOffset = x - totalChildrenSpan / 2;

                node.children.forEach(child => {
                    const childSubtreeSpan = (child as any).subtreeSpan;
                    const childY = y + getNodeHeight(node) + PADDING_Y * 2;
                    setPositions(child, childXOffset + childSubtreeSpan / 2, childY);
                    childXOffset += childSubtreeSpan + HORIZONTAL_GAP;
                });
            }
        };
        setPositions(rootNode, 0, 0);
    };

    // One node a line, from the top down, indented under its parent.
    const computeTreeLayout = (rootNode: d3.HierarchyNode<MindMapNode>) => {
        let bottom = 0;
        rootNode.eachBefore(node => {
            const pointNode = node as d3.HierarchyPointNode<MindMapNode>;
            if (node.ancestors().slice(1).some(ancestor => collapsedNodes.has(ancestor.data.id))) return;
            const height = getNodeHeight(node);
            const top = node.depth === 0 ? 0 : bottom + (node.depth === 1 ? TREE_BRANCH_GAP : TREE_GAP);
            pointNode.x = top + height / 2;
            pointNode.y = node.depth * TREE_INDENT + getNodeWidth(node) / 2;
            bottom = top + height;
        });
    };

    if (layout === MindMapLayout.MindMap) {
        const rootNode = fullRoot.descendants().find(n => n.depth === 0)! as d3.HierarchyPointNode<MindMapNode>;
        rootNode.x = 0;
        rootNode.y = 0;

        // Built once and reused for every node below instead of re-scanning
        // fullRoot.descendants() per node (which made this whole block
        // O(n²) for the two-sided layout — noticeable with hundreds of nodes).
        const fullRootById = new Map<string, d3.HierarchyNode<MindMapNode>>();
        fullRoot.each(node => fullRootById.set(node.data.id, node));

        const children = rootNode.children || [];
        const midIndex = Math.ceil(children.length / 2);
        const leftChildren = children.slice(0, midIndex);
        const rightChildren = children.slice(midIndex);

        [leftChildren, rightChildren].forEach((childGroup, groupIndex) => {
            const isLeftSide = groupIndex === 0;
            if (childGroup.length === 0) return;

            const dummyRootData: MindMapNode = { id: `dummy-root-${isLeftSide ? 'l' : 'r'}`, name: 'dummy', children: childGroup.map(c => c.data), level: 0, lineNumber: -1, originalLine: '', prefix: '' };
            const groupRoot = d3.hierarchy(dummyRootData);

            computeHorizontalLayout(groupRoot);

            const rootNodeWidth = getNodeWidth(rootNode);
            groupRoot.descendants().forEach(node => {
                if (node.depth === 0) return; // Skip the dummy root
                const pointNode = node as d3.HierarchyPointNode<MindMapNode>;

                // Find the original node from the full hierarchy to preserve animations
                const originalNode = fullRootById.get(node.data.id) as d3.HierarchyPointNode<MindMapNode>;
                if (originalNode) {
                    // Adjust position to account for the root node's width
                    const finalY = pointNode.y + (rootNodeWidth / 2);

                    originalNode.x = pointNode.x;
                    originalNode.y = isLeftSide ? -finalY : finalY;
                    originalNode.data.side = isLeftSide ? 'left' : 'right';
                }
            });
        });

    } else if (layout === MindMapLayout.Logic) {
        computeHorizontalLayout(fullRoot);
    } else if (layout === MindMapLayout.Organizational) {
        computeVerticalLayout(fullRoot);
    } else if (layout === MindMapLayout.Tree) {
        computeTreeLayout(fullRoot);
    }
    
    // Traverse the hierarchy to set visibility and animation start positions for collapsed nodes.
    // A pre-order traversal ensures that a parent's visibility is determined before its children.
    fullRoot.each(node => {
      const pointNode = node as d3.HierarchyPointNode<MindMapNode>;

      if (node.parent) {
        const parentNode = node.parent as d3.HierarchyPointNode<MindMapNode>;
        // A node is hidden if its parent is explicitly collapsed, or if its parent is already hidden 
        // (i.e., it's a descendant of an ancestor that was collapsed).
        const parentIsHidden = (parentNode as any).isCollapsedChild;
        const parentIsCollapsed = collapsedNodes.has(parentNode.data.id);

        if (parentIsHidden || parentIsCollapsed) {
          (pointNode as any).isCollapsedChild = true;
          // A hidden node rests at its parent's position, tucked underneath
          // it, so collapsing slides it in and expanding slides it out from
          // there. Since we traverse top-down, the parent's position is
          // already correctly set (its layout position or its own resting one).
          pointNode.x = parentNode.x;
          pointNode.y = parentNode.y;
        } else {
          (pointNode as any).isCollapsedChild = false;
        }
      } else {
        // The root node is never hidden.
        (pointNode as any).isCollapsedChild = false;
      }
    });

    // The final nodes are all the descendants, with their visibility and positions now correctly set.
    const finalNodes = fullRoot.descendants();
    // The links connect these nodes. The rendering logic will hide links to invisible nodes.
    const finalLinks = fullRoot.links();

    return { links: finalLinks, nodes: finalNodes };
  }, [data, collapsedNodes, nodeSizes, layout]);

  // Expand/collapse motion, as in XMind: a collapsing branch folds into
  // its parent, its nodes sliding and shrinking until they disappear
  // underneath it (parents are drawn above their children), and an
  // expanding one unfolds back out of it. Nodes stay fully opaque while
  // they move and vanish only once they arrive: fading them along the way,
  // over half a second, is what left a trail of overlapping half-
  // transparent nodes. Folding is a little quicker than unfolding.
  const reduceMotion = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);
  const motionFor = (hidden: boolean, moving: string): string => {
    if (reduceMotion) return 'none';
    return hidden
        ? `${moving} 250ms cubic-bezier(0.4, 0, 1, 1), opacity 0ms linear 250ms`
        : `${moving} 300ms cubic-bezier(0, 0, 0.2, 1), opacity 0ms`;
  };

  const nodeMap = useMemo(() => {
    if (!data) return new Map();
    const map = new Map<string, d3.HierarchyNode<MindMapNode>>();
    const root = d3.hierarchy(data);
    root.each(node => map.set(node.data.id, node));
    return map;
  }, [data]);

  useEffect(() => {
    const target = svgContainerRef.current;
    if (!target) return;
    const resizeObserver = new ResizeObserver(entries => {
        if (entries && entries.length > 0) {
            const { width, height } = entries[0].contentRect;
            setDimensions({ width, height });
        }
    });
    resizeObserver.observe(target);
    return () => { resizeObserver.unobserve(target); };
  }, []);
  
  const zoomLabelRef = useRef<HTMLButtonElement>(null);

  // Steps to the next zoom level up or down, around the center of the view.
  const zoomToStep = useCallback((direction: 1 | -1) => {
    const svgEl = svgRef.current;
    if (!svgEl || !zoomRef.current) return;
    const current = d3.zoomTransform(svgEl).k;
    const next = direction > 0
        ? ZOOM_STEPS.find(step => step > current * 1.001) ?? MAX_ZOOM
        : [...ZOOM_STEPS].reverse().find(step => step < current / 1.001) ?? MIN_ZOOM;
    d3.select(svgEl).transition().duration(250).call(zoomRef.current.scaleTo, next);
  }, []);
  const handleZoomIn = useCallback(() => zoomToStep(1), [zoomToStep]);
  const handleZoomOut = useCallback(() => zoomToStep(-1), [zoomToStep]);
  const handleActualSize = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(250).call(zoomRef.current.scaleTo, 1);
  }, []);
  
  // Fits the whole map into the viewport, between 50% (below that text is
  // unreadable, so a huge map or a phone screen shows the centered core
  // instead) and 100%.
  // The tree layout, and any map on a phone, starts at a size that can be
  // read, `whole` shows all of it however small.
  const resetView = useCallback((animate = true, whole = !compact) => {
    if (!svgRef.current || !zoomRef.current || !gRef.current || dimensions.height === 0) return;
    const FIT_PADDING = 40;
    const bbox = gRef.current.getBBox();
    let transform = d3.zoomIdentity.translate(dimensions.width / 2, dimensions.height / 2);
    if (bbox.width > 0 && bbox.height > 0) {
        const isTree = layout === MindMapLayout.Tree;
        const smallest = whole ? (compact ? MIN_ZOOM : 0.5) : isTree ? 0.85 : 0.75;
        const scale = isTree && !whole ? Math.max(smallest, Math.min(1, (dimensions.width - TREE_MARGIN * 2) / bbox.width)) : Math.max(smallest, Math.min(
            1,
            (dimensions.width - FIT_PADDING * 2) / bbox.width,
            (dimensions.height - FIT_PADDING * 2) / bbox.height,
        ));
        transform = d3.zoomIdentity
            .translate(
                dimensions.width / 2 - scale * (bbox.x + bbox.width / 2),
                dimensions.height / 2 - scale * (bbox.y + bbox.height / 2),
            )
            .scale(scale);
        // Read from the top left, where the tree begins.
        if (isTree && (!whole || scale * bbox.height > dimensions.height)) {
            const margin = compact ? TREE_MARGIN : FIT_PADDING;
            const left = Math.max(margin, compact ? margin : (dimensions.width - scale * bbox.width) / 2);
            transform = d3.zoomIdentity.translate(left - scale * bbox.x, margin - scale * bbox.y).scale(scale);
        }
    }
    setIsOverview(whole);
    const svg = d3.select(svgRef.current);
    if (animate) svg.transition().duration(750).call(zoomRef.current.transform, transform);
    else svg.call(zoomRef.current.transform, transform);
  }, [dimensions.width, dimensions.height, layout, compact]);
  
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.metaKey || event.ctrlKey) {
            if (event.key === '=' || event.key === '+') { event.preventDefault(); handleZoomIn(); }
            if (event.key === '-') { event.preventDefault(); handleZoomOut(); }
            if (event.key === '0') { event.preventDefault(); resetView(); }
        }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleZoomIn, handleZoomOut, resetView]);

  useEffect(() => {
    if (!svgRef.current || !gRef.current) return;
    const svg = d3.select(svgRef.current);
    const g = d3.select(gRef.current);
    
    if (!zoomRef.current) {
        zoomRef.current = d3.zoom<SVGSVGElement, unknown>()
          .scaleExtent([MIN_ZOOM, MAX_ZOOM])
          // Nodes are click-to-select/edit, not drag handles, so a mousedown
          // starting on one shouldn't pan the whole canvas out from under
          // it. Previously this was implicitly prevented by each node's own
          // d3-drag behavior swallowing the mousedown before it could bubble
          // up to this zoom behavior's pan handler; now that node dragging
          // is disabled entirely, nothing else stops it. Wheel/touch zoom
          // and panning that starts on empty canvas are untouched.
          .filter((event) => {
              if (event.type === 'mousedown' && (event.target as Element)?.closest?.('.node')) {
                  return false;
              }
              // As in XMind, only Ctrl/Cmd + wheel zooms (a trackpad pinch
              // also arrives as Ctrl + wheel); a plain wheel or two-finger
              // swipe moves the map instead, see handleWheel below.
              if (event.type === 'wheel') return event.ctrlKey || event.metaKey;
              return !event.ctrlKey && !event.button;
          })
          // d3's default multiplies a Ctrl + wheel tenfold, which made a light
          // pinch jump a third of the way. A pinch sends many small deltas
          // and a mouse wheel notch one large one (about 100), so only the
          // small ones get a modest boost: about 15% per notch either way.
          .wheelDelta((event) => {
              const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
              const pinchBoost = event.deltaMode === 0 && Math.abs(event.deltaY) < 50 ? 4 : 1;
              return -event.deltaY * unit * pinchBoost;
          })
          .on('zoom', (event) => {
              g.attr('transform', event.transform.toString());
              if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(event.transform.k * 100)}%`;
          });
        svg.call(zoomRef.current);

        const svgEl = svgRef.current;
        const handleWheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey) return; // zooming, handled by d3
            event.preventDefault();
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? svgEl.clientHeight : 1;
            let dx = event.deltaX * unit;
            let dy = event.deltaY * unit;
            // Shift + wheel scrolls sideways where the browser doesn't already
            // turn it into a horizontal delta.
            if (event.shiftKey && dx === 0) {
                dx = dy;
                dy = 0;
            }
            const k = d3.zoomTransform(svgEl).k;
            svg.call(zoomRef.current!.translateBy, -dx / k, -dy / k);
        };
        svgEl.addEventListener('wheel', handleWheel, { passive: false });
        // Double-clicking a node is how you rename it (see handleTextClick),
        // not a "zoom in here" gesture — but d3-zoom binds its own
        // dblclick-to-zoom by default, natively, directly on the <svg>. That
        // fires on the way up regardless of the node's own onDoubleClick
        // calling stopPropagation(), since React's synthetic event system
        // only intercepts bubbling at its root container, well after native
        // bubbling has already passed through the <svg> and triggered d3's
        // listener. Disable it explicitly instead.
        svg.on('dblclick.zoom', null);
    }
  }, []);

  // Keyed off noteId/layout/width — not `data`, which is a fresh object on
  // every single edit and would otherwise re-zoom the canvas mid-edit.
  // Node sizes are measured in an effect and laid out a render later, so the
  // fit has to wait until the new note's (or layout's) nodes are on screen.
  const pendingFitRef = useRef(true);
  useEffect(() => { pendingFitRef.current = true; }, [noteId, layout, dimensions.width]);
  useEffect(() => {
    if (!pendingFitRef.current || nodeSizes.size === 0 || dimensions.width === 0) return;
    const frame = requestAnimationFrame(() => {
        pendingFitRef.current = false;
        resetView(false);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeSizes, layout, dimensions.width]);
  useEffect(() => { if (editingNodeId && inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
    } }, [editingNodeId]);

  useEffect(() => {
    const container = svgContainerRef.current;
    if (!container) return;
    
    const handleKeyDown = (e: KeyboardEvent) => {
        if (!selectedNodeId || editingNodeId) return;
        
        const currentNode = nodeMap.get(selectedNodeId);
        if (!currentNode) return;
        
        let shouldPreventDefault = true;
        
        switch (e.key) {
            case 'ArrowUp': {
                 if (layout === MindMapLayout.Organizational) {
                    if (currentNode.parent) setSelectedNodeId(currentNode.parent.data.id);
                 } else {
                    const parent = currentNode.parent;
                    if (parent && parent.children) {
                        const currentIndex = parent.children.findIndex(child => child.data.id === selectedNodeId);
                        if (currentIndex > 0) {
                            setSelectedNodeId(parent.children[currentIndex - 1].data.id);
                        }
                    }
                 }
                break;
            }
            case 'ArrowDown': {
                if (layout === MindMapLayout.Organizational) {
                    const isCollapsed = collapsedNodes.has(selectedNodeId);
                     if (currentNode.children && currentNode.children.length > 0 && !isCollapsed) {
                        setSelectedNodeId(currentNode.children[0].data.id);
                    }
                } else {
                    const parent = currentNode.parent;
                    if (parent && parent.children) {
                        const currentIndex = parent.children.findIndex(child => child.data.id === selectedNodeId);
                        if (currentIndex < parent.children.length - 1) {
                            setSelectedNodeId(parent.children[currentIndex + 1].data.id);
                        }
                    }
                }
                break;
            }
            case 'ArrowLeft': {
                if (layout !== MindMapLayout.Organizational && currentNode.parent) {
                    setSelectedNodeId(currentNode.parent.data.id);
                }
                break;
            }
            case 'ArrowRight': {
                if (layout !== MindMapLayout.Organizational) {
                    const isCollapsed = collapsedNodes.has(selectedNodeId);
                    if (currentNode.children && currentNode.children.length > 0 && !isCollapsed) {
                        setSelectedNodeId(currentNode.children[0].data.id);
                    }
                }
                break;
            }
            case 'Enter': {
                 if (currentNode.depth > 0 && !readOnly) { // Root cannot be edited
                    setEditingNodeId(selectedNodeId);
                 }
                break;
            }
            case ' ': { // Space bar
                const hasOriginalChildren = !!nodeMap.get(selectedNodeId)?.children?.length;
                if (hasOriginalChildren && currentNode.depth > 0) {
                    setCollapsedNodes(prev => {
                        const newSet = new Set(prev);
                        newSet.has(selectedNodeId) ? newSet.delete(selectedNodeId) : newSet.add(selectedNodeId);
                        return newSet;
                    });
                }
                break;
            }
            default:
                shouldPreventDefault = false;
        }

        if (shouldPreventDefault) {
            e.preventDefault();
            e.stopPropagation();
        }
    };
    
    container.addEventListener('keydown', handleKeyDown);
    return () => container.removeEventListener('keydown', handleKeyDown);
  }, [selectedNodeId, setSelectedNodeId, nodeMap, collapsedNodes, editingNodeId, data, layout, readOnly]);

  // Pasting an image (Cmd/Ctrl+V) while a node is selected but not being
  // text-edited attaches it directly to that node — mirrors the same
  // paste-to-insert-image affordance the text/rich editors already have,
  // just scoped to whichever node has focus here instead of a cursor
  // position. Attached to the same focusable container as the keyboard
  // navigation above, so it only fires while the mind map itself has focus.
  useEffect(() => {
    const container = svgContainerRef.current;
    if (!container) return;

    const handlePasteImage = (e: ClipboardEvent) => {
        if (!selectedNodeId || editingNodeId || readOnly) return;
        const items = e.clipboardData?.items;
        if (!items) return;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.kind === 'file' && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    void compressImageFile(file).then(dataUrl => onNodeImageUpdate(selectedNodeId, dataUrl));
                }
                return;
            }
        }
    };

    container.addEventListener('paste', handlePasteImage);
    return () => container.removeEventListener('paste', handlePasteImage);
  }, [selectedNodeId, editingNodeId, onNodeImageUpdate, readOnly]);

  const handleTextClick = (event: React.MouseEvent, nodeId: string) => {
      event.stopPropagation(); 
      setSelectedNodeId(nodeId);
      setEditingNodeId(nodeId); 
    };
  // Left unchanged, the node keeps its Markdown (the box shows plain text).
  const handleInputCommit = (newName: string) => {
    if (!editingNodeId) return;
    if (newName !== inputRef.current?.defaultValue) onNodeUpdate(editingNodeId, newName);
    setEditingNodeId(null);
  };
  const handleInputBlur = (event: React.FocusEvent<HTMLTextAreaElement>) => handleInputCommit(event.target.value);
  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); handleInputCommit(event.currentTarget.value); } else if (event.key === 'Escape') { setEditingNodeId(null); }};
  
  const handleNodeToggle = useCallback((event: React.MouseEvent, nodeId: string) => {
    event.stopPropagation();
    setSelectedNodeId(nodeId);
    setEditingNodeId(null); // Exit editing mode when toggling
    setCollapsedNodes(prev => {
        const newSet = new Set(prev);
        newSet.has(nodeId) ? newSet.delete(nodeId) : newSet.add(nodeId);
        return newSet;
    });
  }, [setSelectedNodeId]);

  const canEdit = (isRoot: boolean) => !isRoot && !readOnly;

  return (
    <div ref={svgContainerRef} tabIndex={0} className={`relative w-full h-full bg-secondary overflow-hidden focus:outline-none ${compact ? '' : 'rounded-2xl border border-border-color focus:ring-2 focus:ring-accent/60'}`}>
      <div
        ref={measurementRef}
        className="absolute -top-[9999px] -left-[9999px] text-center"
      ></div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleNodeImageFileChange}
        aria-label={t('mindMap.selectNodeImage')}
      />

      <svg ref={svgRef} width={dimensions.width} height={dimensions.height} className="cursor-move">
        <g ref={gRef}>
          {links.map((link, i) => {
             if (!link.source || !link.target) return null;
             const isTargetCollapsed = (link.target as any).isCollapsedChild;
             const sourceNode = link.source as d3.HierarchyPointNode<MindMapNode>;
             const targetNode = link.target as d3.HierarchyPointNode<MindMapNode>;
             let d;
             if (layout === MindMapLayout.Organizational) {
                // Anchor to the bottom edge of the parent and the top edge of the
                // child (not their centers) — several node shapes here are fully
                // rounded pills, whose corners aren't actually painted, so a line
                // drawn through the node's center would peek out through them.
                const sourceHeight = nodeSizes.get(sourceNode.data.id)?.height || 0;
                const targetHeight = nodeSizes.get(targetNode.data.id)?.height || 0;
                const startX = sourceNode.x;
                const startY = sourceNode.y + sourceHeight / 2;
                const endX = targetNode.x;
                const endY = targetNode.y - targetHeight / 2;
                const dy = endY - startY;
                d = `M${startX},${startY}C${startX},${startY + dy / 2} ${endX},${startY + dy / 2} ${endX},${endY}`;
             } else if (layout === MindMapLayout.Tree) {
                // Down from the parent's lower left, then across to the child.
                const lineX = sourceNode.y - (nodeSizes.get(sourceNode.data.id)?.width || 0) / 2 + TREE_LINE_INSET;
                const startY = sourceNode.x + (nodeSizes.get(sourceNode.data.id)?.height || 0) / 2;
                const endX = targetNode.y - (nodeSizes.get(targetNode.data.id)?.width || 0) / 2;
                d = `M${lineX},${startY}L${lineX},${targetNode.x - TREE_CORNER}Q${lineX},${targetNode.x} ${lineX + TREE_CORNER},${targetNode.x}L${endX},${targetNode.x}`;
             } else {
                 // Same idea, rotated: anchor to the left/right edge (whichever
                 // faces the other node) instead of the horizontal center.
                 const sourceWidth = nodeSizes.get(sourceNode.data.id)?.width || 0;
                 const targetWidth = nodeSizes.get(targetNode.data.id)?.width || 0;
                 const goingRight = targetNode.y >= sourceNode.y;
                 const startY = sourceNode.y + (goingRight ? sourceWidth / 2 : -sourceWidth / 2);
                 const endY = targetNode.y + (goingRight ? -targetWidth / 2 : targetWidth / 2);
                 const dx = endY - startY;
                 d = `M${startY},${sourceNode.x}C${startY + dx / 2},${sourceNode.x} ${startY + dx / 2},${targetNode.x} ${endY},${targetNode.x}`;
             }
             return <path key={`link-${i}`} style={{ fill: 'none', stroke: 'var(--color-border-color)', strokeWidth: 1.5, opacity: isTargetCollapsed ? 0 : 1, transition: motionFor(isTargetCollapsed, 'd') }} d={d!} />;
          })}
          {/* Deepest first, so each parent is drawn above its children and a
              folding branch disappears underneath it. */}
          {[...nodes].sort((a, b) => b.depth - a.depth).map((node) => {
            const isEditing = editingNodeId === node.data.id;
            const isRoot = node.depth === 0;
            const hasChildren = !!node.data.children?.length;
            const isCollapsed = collapsedNodes.has(node.data.id);
            const isCollapsedChild = (node as any).isCollapsedChild;
            const canToggle = (hasChildren || isCollapsed) && !isRoot;
            const isSelected = selectedNodeId === node.data.id;
            
            const size = nodeSizes.get(node.data.id) || { width: 100, height: 38 };
            const rectWidth = size.width;
            const rectHeight = size.height;

            const { rect: rectStyle, text: textStyle, padding, rx: rectRadius } = getNodeStyles(node.depth, theme);

            const slides = slidesOf.get(node.data.id);
            const isTask = node.data.checked !== undefined;
            const tasks = taskCount(node.data);
            // Clear of the fold button, where that is on the left.
            const taskBoxInset = canToggle && layout === MindMapLayout.MindMap && node.data.side === 'left' ? 10 : 0;
            const rightWidth = (slides ? SLIDES_BUTTON_WIDTH : 0) + (tasks ? TASK_COUNT_WIDTH : 0);
            const hasImage = !!node.data.imageUrl;
            let imageUrl: string | undefined = node.data.imageUrl;
            if (imageUrl?.startsWith('image://')) {
                const imageId = imageUrl.substring(8);
                imageUrl = images[imageId];
            }
            
            let nodeTransform = `translate(${node.y},${node.x})`;
            if (layout === MindMapLayout.Organizational) {
                nodeTransform = `translate(${node.x},${node.y})`;
            }
            // Both states carry a scale() so the browser can interpolate the
            // shrink and grow along with the move.
            nodeTransform += isCollapsedChild ? ' scale(0.3)' : ' scale(1)';

            let toggleTransform = `translate(${rectWidth / 2}, 0)`;
            if (layout === MindMapLayout.Organizational) {
                toggleTransform = `translate(0, ${rectHeight / 2})`;
            } else if (layout === MindMapLayout.MindMap && node.data.side === 'left') {
                toggleTransform = `translate(${-rectWidth / 2}, 0)`;
            }

            return (
              <g key={node.data.id} className={`node group ${isSelected ? 'selected' : ''}`}
                 transform={nodeTransform}
                 style={{
                     opacity: isCollapsedChild ? 0 : 1,
                     pointerEvents: isCollapsedChild ? 'none' : 'auto',
                     transition: motionFor(isCollapsedChild, 'transform'),
                 }}
                 onClick={(e) => (compact && canEdit(isRoot) && !isEditing ? handleTextClick(e, node.data.id) : setSelectedNodeId(node.data.id))}>

                <rect x={-rectWidth / 2} y={-rectHeight / 2} width={rectWidth} height={rectHeight} rx={rectRadius}
                      className="transition-all duration-200 ease-apple stroke-2" style={rectStyle} />

                {isEditing ? (
                  <foreignObject x={-rectWidth / 2} y={-rectHeight / 2} width={rectWidth} height={rectHeight}>
                    <textarea ref={inputRef} defaultValue={stripInlineMarkdown(node.data.name)} onBlur={handleInputBlur}
                           onKeyDown={handleInputKeyDown} onClick={e => e.stopPropagation()}
                           className="p-2 w-full h-full bg-white border border-accent rounded-md text-gray-800 text-sm font-sans text-center resize-none"
                           style={{padding: padding}}/>
                  </foreignObject>
                ) : (
                  <foreignObject x={-rectWidth / 2} y={-rectHeight / 2} width={rectWidth} height={rectHeight}>
                    <div
                        className={`w-full h-full flex flex-col items-center justify-center text-center select-none ${canEdit(isRoot) ? 'cursor-text' : ''}`}
                        onDoubleClick={canEdit(isRoot) ? (e) => handleTextClick(e, node.data.id) : undefined}
                        style={{ ...textStyle, padding: padding, paddingRight: PADDING_X / 2 + rightWidth, paddingLeft: PADDING_X / 2 + (isTask ? TASK_BOX_WIDTH : 0), ...(node.data.checked && { color: 'var(--color-text-secondary)', textDecoration: 'line-through' }) }}
                    >
                        {hasImage && imageUrl && (
                            <img
                                src={imageUrl}
                                alt={stripInlineMarkdown(node.data.name)}
                                className={`block rounded-md object-contain ${stripInlineMarkdown(node.data.name) ? 'mb-2' : ''}`}
                                style={{ maxHeight: `${IMAGE_HEIGHT}px`, maxWidth: '100%' }}
                            />
                        )}
                        {!!stripInlineMarkdown(node.data.name) && (
                            <div className="flex-shrink-0">{stripInlineMarkdown(node.data.name)}</div>
                        )}
                    </div>
                  </foreignObject>
                )}

                {isTask && !isEditing && (
                  <foreignObject x={-rectWidth / 2 + taskBoxInset} y={-rectHeight / 2} width={PADDING_X / 2 + TASK_BOX_WIDTH - taskBoxInset} height={rectHeight}>
                    <button
                        type="button"
                        role="checkbox"
                        aria-checked={node.data.checked}
                        aria-label={`${t('task.done')}: ${stripInlineMarkdown(node.data.name)}`}
                        className="w-full h-full flex items-center justify-center"
                        onClick={(e) => { e.stopPropagation(); onTaskToggle(node.data.id); }}
                        onDoubleClick={(e) => e.stopPropagation()}
                    >
                        <span
                            className="w-4 h-4 flex items-center justify-center rounded-[5px] text-white"
                            style={{ border: `1.5px solid ${node.data.checked ? 'var(--color-accent)' : 'var(--color-text-secondary)'}`, backgroundColor: node.data.checked ? 'var(--color-accent)' : 'transparent' }}
                        >
                            {node.data.checked && <CheckIcon className="w-3 h-3 [stroke-width:3]" />}
                        </span>
                    </button>
                  </foreignObject>
                )}

                {tasks && !isEditing && (
                  <foreignObject x={rectWidth / 2 - rightWidth - 6} y={-10} width={TASK_COUNT_WIDTH - 4} height={20}>
                    <div
                        className="w-full h-full flex items-center justify-center rounded-full text-xs font-medium tabular-nums pointer-events-none"
                        style={{ color: textStyle.color, backgroundColor: isRoot ? 'rgba(255, 255, 255, 0.22)' : 'rgba(128, 128, 128, 0.16)' }}
                        role="img"
                        aria-label={t('mindMap.tasksDone', { done: tasks.done, total: tasks.total })}
                    >
                        {tasks.done}/{tasks.total}
                    </div>
                  </foreignObject>
                )}

                {slides && !isEditing && (
                  <foreignObject x={rectWidth / 2 - SLIDES_BUTTON_WIDTH - 6} y={-12} width={SLIDES_BUTTON_WIDTH - 6} height={24}>
                    <button
                        type="button"
                        className="w-full h-full flex items-center justify-center gap-1 rounded-full text-xs font-medium tabular-nums"
                        style={{ color: textStyle.color, backgroundColor: isRoot ? 'rgba(255, 255, 255, 0.22)' : 'rgba(128, 128, 128, 0.16)' }}
                        onClick={(e) => { e.stopPropagation(); setSlidesOpenId(node.data.id); }}
                        title={t('mindMap.showSlides', { count: slides.length })}
                        aria-label={t('mindMap.showSlides', { count: slides.length })}
                    >
                        <ImageIcon className="w-4 h-4" />{slides.length}
                    </button>
                  </foreignObject>
                )}

                {canToggle && (
                  <g
                    transform={toggleTransform}
                    onClick={(e) => handleNodeToggle(e, node.data.id)}
                    className="cursor-pointer"
                  >
                    {compact && <circle r="20" fill="transparent" />}
                    <circle r="10" style={{ fill: 'var(--color-elevated)', stroke: 'var(--color-border-color)', filter: CARD_SHADOW }} className="stroke-1 transition-all duration-150 ease-apple group-hover:stroke-accent" />
                    <foreignObject x="-8" y="-8" width="16" height="16">
                        <div className="w-full h-full flex items-center justify-center text-text-secondary">
                           {isCollapsed ? (
                                <PlusIcon className="w-4 h-4" />
                            ) : (
                                <MinusIcon className="w-4 h-4" />
                            )}
                        </div>
                    </foreignObject>
                  </g>
                )}

                {canEdit(isRoot) && !isEditing && (
                  <g
                    transform={`translate(${rectWidth / 2 - 4}, ${-rectHeight / 2 + 4})`}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (hasImage) {
                            onNodeImageUpdate(node.data.id, null);
                        } else {
                            imageTargetNodeIdRef.current = node.data.id;
                            imageInputRef.current?.click();
                        }
                    }}
                    className="cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity duration-150 ease-apple"
                  >
                    <circle r="9" style={{ fill: 'var(--color-elevated)', stroke: 'var(--color-border-color)', filter: CARD_SHADOW }} className="stroke-1 transition-all duration-150 ease-apple hover:stroke-accent" />
                    <foreignObject x="-7" y="-7" width="14" height="14">
                        <div
                            className="w-full h-full flex items-center justify-center text-text-secondary"
                            title={hasImage ? t('mindMap.removeNodeImage') : t('mindMap.addNodeImage')}
                        >
                           {hasImage ? <XIcon className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
                        </div>
                    </foreignObject>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      {slidesOpenId && slidesOf.has(slidesOpenId) && (
        <SlideViewer
          title={stripInlineMarkdown(nodeMap.get(slidesOpenId)?.data.name ?? '')}
          slides={slidesOf.get(slidesOpenId)!}
          sourceOf={url => (url.startsWith('image://') ? images[url.slice('image://'.length)] : url)}
          onClose={closeSlides}
        />
      )}
      {compact ? <OverviewButton isOverview={isOverview} onToggle={() => resetView(true, !isOverview)} /> : <ZoomControls onZoomIn={handleZoomIn} onZoomOut={handleZoomOut} onActualSize={handleActualSize} onFit={() => resetView()} zoomLabelRef={zoomLabelRef} />}
    </div>
  );
});

export default MindMap;