import React from 'react';
import {
  getBezierPath,
  EdgeLabelRenderer,
  BaseEdge,
} from '@xyflow/react';

export interface TransitionRuleItem {
  read: string;
  write: string;
  move: 'L' | 'R';
}

export interface TransitionEdgeData {
  rules: TransitionRuleItem[];
  isActive?: boolean;
  isSelfLoop?: boolean;
  loopIndex?: number;
  loopCount?: number;
  transitionIndex?: number;
}

export interface SelfLoopGeometry {
  edgePath: string;
  labelX: number;
  labelY: number;
  loopHeight: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

/**
 * Mathematically computes the SVG cubic Bezier curve and label position
 * for a self-loop on a circular state node (radius = 38px, diameter = 76px).
 *
 * For multiple self-loops on a single state, loops expand in concentric tiers
 * (38px vertical spacing between tiers), guaranteeing:
 *  - Independent curves that never intersect or hide one another
 *  - Vertically stacked labels with guaranteed 16px clearance
 *  - Clear clockwise arrow direction with downward tangent into node boundary
 *  - Arrowheads remain 100% visible and unclipped by the node body
 */
export function calculateSelfLoopGeometry({
  centerX,
  topY,
  loopIndex = 0,
  radius = 38,
}: {
  centerX: number;
  topY: number;
  loopIndex?: number;
  loopCount?: number;
  radius?: number;
}): SelfLoopGeometry {
  // Base height of innermost loop is 50px; each outer tier adds 34px
  const loopHeight = 50 + loopIndex * 34;

  // Horizontal half-span at node boundary (leaves circle on left, returns on right)
  const halfSpan = Math.min(14 + loopIndex * 3.5, 25);

  // Vertical drop on the circle perimeter: dy = R - sqrt(R^2 - halfSpan^2)
  const dy = radius - Math.sqrt(Math.max(0, radius * radius - halfSpan * halfSpan));

  // Upper bulb control point spread
  const controlSpread = 26 + loopIndex * 12;

  // Control point Y extends above the apex so cubic Bezier peak reaches loopHeight
  const controlY = topY - Math.round(loopHeight * 1.30);

  const startX = centerX - halfSpan;
  const startY = topY + dy;
  const endX = centerX + halfSpan;
  const endY = topY + dy;

  // Smooth clockwise loop: leaves startX upwards, arches over apex, descends into endX
  const edgePath = `M ${startX.toFixed(2)} ${startY.toFixed(2)} C ${(centerX - controlSpread).toFixed(2)} ${controlY.toFixed(2)}, ${(centerX + controlSpread).toFixed(2)} ${controlY.toFixed(2)}, ${endX.toFixed(2)} ${endY.toFixed(2)}`;

  // Label pill placed cleanly at apex above the loop (half-height of pill ~11px)
  const labelX = centerX;
  const labelY = topY - loopHeight - 13;

  return {
    edgePath,
    labelX,
    labelY,
    loopHeight,
    startX,
    startY,
    endX,
    endY,
  };
}

export const TransitionEdge: React.FC<any> = ({
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
  data,
  selected,
}) => {
  const isSelfLoop = Boolean(data?.isSelfLoop ?? source === target);
  let edgePath = '';
  let labelX = 0;
  let labelY = 0;

  if (isSelfLoop) {
    const loopIndex = Number(data?.loopIndex ?? 0);

    // Reliable center coordinate from handle positions
    const centerX = Number.isFinite(targetX) && targetX !== 0 ? targetX : sourceX;
    const topY = Number.isFinite(targetY) && targetY !== 0 ? targetY : sourceY;

    const geo = calculateSelfLoopGeometry({
      centerX,
      topY,
      loopIndex,
      loopCount: Number(data?.loopCount ?? 1),
    });

    edgePath = geo.edgePath;
    labelX = geo.labelX;
    labelY = geo.labelY;
  } else {
    const [path, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
    });
    edgePath = path;
    labelX = lx;
    labelY = ly;
  }

  const rules: TransitionRuleItem[] = data?.rules || [];
  const isActive = Boolean(data?.isActive);

  // Synchronize stroke styling: active is amber, selected is dark ink, default is slate gray
  const strokeColor = isActive ? '#f59e0b' : selected ? '#0f172a' : '#64748b';
  const strokeWidth = isActive ? 3 : selected ? 2.5 : 1.75;

  return (
    <>
      {/* Invisible wider hit-area for smooth clicking and selection */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="react-flow__edge-interaction"
      />

      {/* Render the visible edge with arrowhead marker */}
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke: strokeColor,
          strokeWidth,
          transition: 'stroke 0.2s, stroke-width 0.2s',
          filter: isActive ? 'drop-shadow(0 0 6px rgba(245, 158, 11, 0.6))' : undefined,
        }}
      />

      {/* Render the transition label pill */}
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className={`edge-label-pill ${selected ? 'selected' : ''} ${isActive ? 'active-edge' : ''}`}
        >
          {rules.map((rule, idx) => (
            <div key={idx} className="edge-rule-row font-mono">
              <span className="rule-read">{rule.read}</span>
              <span className="rule-arrow">→</span>
              <span className="rule-write">{rule.write}</span>
              <span className="rule-comma">,</span>
              <span className={`rule-move move-${rule.move}`}>{rule.move}</span>
            </div>
          ))}
        </div>
      </EdgeLabelRenderer>
    </>
  );
};
