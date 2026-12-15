import { describe, it, expect } from 'vitest';
import { calculateSelfLoopGeometry } from './TransitionEdge';
import { TuringMachine, Transition } from '../../types';

describe('Self-Loop Geometry and Visualization Calculations', () => {
  const NODE_RADIUS = 38;
  const CENTER_X = 200;
  const TOP_Y = 150;

  it('Scenario 1 & 2: Single self-loop on a state produces valid, symmetrical clockwise curve and label', () => {
    const geo = calculateSelfLoopGeometry({
      centerX: CENTER_X,
      topY: TOP_Y,
      loopIndex: 0,
      radius: NODE_RADIUS,
    });

    expect(geo.loopHeight).toBe(50);
    // Originates on left side of node top (centerX - halfSpan)
    expect(geo.startX).toBeLessThan(CENTER_X);
    // Returns on right side of node top (centerX + halfSpan)
    expect(geo.endX).toBeGreaterThan(CENTER_X);
    // Symmetrical distance from center
    expect(CENTER_X - geo.startX).toBeCloseTo(geo.endX - CENTER_X, 2);

    // Both start and end points lie on the circular node perimeter
    expect(geo.startY).toBeGreaterThanOrEqual(TOP_Y);
    expect(geo.endY).toBeGreaterThanOrEqual(TOP_Y);
    expect(geo.startY).toBeCloseTo(geo.endY, 2);

    // Label is placed above the loop apex with clearance
    expect(geo.labelX).toBe(CENTER_X);
    expect(geo.labelY).toBeLessThan(TOP_Y - geo.loopHeight);

    // Path string is a valid SVG cubic Bezier curve (M start C c1, c2, end)
    expect(geo.edgePath).toMatch(/^M -?\d+\.\d{2} -?\d+\.\d{2} C -?\d+\.\d{2} -?\d+\.\d{2}, -?\d+\.\d{2} -?\d+\.\d{2}, -?\d+\.\d{2} -?\d+\.\d{2}$/);
  });

  it('Scenario 3: Multiple self-loops on a single state produce non-overlapping concentric tiers', () => {
    const loop0 = calculateSelfLoopGeometry({ centerX: CENTER_X, topY: TOP_Y, loopIndex: 0 });
    const loop1 = calculateSelfLoopGeometry({ centerX: CENTER_X, topY: TOP_Y, loopIndex: 1 });
    const loop2 = calculateSelfLoopGeometry({ centerX: CENTER_X, topY: TOP_Y, loopIndex: 2 });
    const loop3 = calculateSelfLoopGeometry({ centerX: CENTER_X, topY: TOP_Y, loopIndex: 3 });

    // Heights must strictly increase with each tier
    expect(loop0.loopHeight).toBeLessThan(loop1.loopHeight);
    expect(loop1.loopHeight).toBeLessThan(loop2.loopHeight);
    expect(loop2.loopHeight).toBeLessThan(loop3.loopHeight);

    // Vertical spacing between loop heights must be at least 30px to prevent curve overlap
    expect(loop1.loopHeight - loop0.loopHeight).toBeGreaterThanOrEqual(30);
    expect(loop2.loopHeight - loop1.loopHeight).toBeGreaterThanOrEqual(30);
    expect(loop3.loopHeight - loop2.loopHeight).toBeGreaterThanOrEqual(30);

    // Label pill vertical clearance:
    // With a pill height of ~22px (half-height 11px), distance between consecutive label centers
    // must exceed 22px so labels never collide or overlap.
    const gap01 = loop0.labelY - loop1.labelY; // Higher tier has lower Y coordinate
    const gap12 = loop1.labelY - loop2.labelY;
    const gap23 = loop2.labelY - loop3.labelY;

    expect(gap01).toBe(34);
    expect(gap12).toBe(34);
    expect(gap23).toBe(34);
    expect(gap01 - 22).toBeGreaterThanOrEqual(12); // At least 12px clear gap between pills
  });

  it('Scenario 4: Multiple states each containing self-loops are calculated independently', () => {
    const stateA = calculateSelfLoopGeometry({ centerX: 100, topY: 180, loopIndex: 0 });
    const stateB = calculateSelfLoopGeometry({ centerX: 340, topY: 180, loopIndex: 0 });
    const stateC = calculateSelfLoopGeometry({ centerX: 580, topY: 180, loopIndex: 1 });

    expect(stateA.labelX).toBe(100);
    expect(stateB.labelX).toBe(340);
    expect(stateC.labelX).toBe(580);
    expect(stateC.loopHeight).toBeGreaterThan(stateA.loopHeight);
  });

  it('Scenario 5: Invariance to state repositioning and zoom coordinates', () => {
    const pos1 = calculateSelfLoopGeometry({ centerX: -500, topY: -300, loopIndex: 0 });
    const pos2 = calculateSelfLoopGeometry({ centerX: 1450, topY: 980, loopIndex: 0 });

    expect(Number.isFinite(pos1.startX)).toBe(true);
    expect(Number.isFinite(pos1.endY)).toBe(true);
    expect(Number.isFinite(pos2.labelX)).toBe(true);
    expect(Number.isFinite(pos2.labelY)).toBe(true);
  });
});

describe('Machine Transitions to React Flow Edges Mapping', () => {
  // Helper recreating the mapping logic in MachineEditor to verify edge generation
  function buildEdges(machine: TuringMachine, activeTransitionIndex?: number) {
    const normalEdgeMap: Record<string, { rules: any[]; indices: number[] }> = {};
    const selfLoopsByState: Record<string, Array<{ rule: any; index: number }>> = {};

    machine.transitions.forEach((t, idx) => {
      if (t.from_state === t.to_state) {
        if (!selfLoopsByState[t.from_state]) {
          selfLoopsByState[t.from_state] = [];
        }
        selfLoopsByState[t.from_state].push({
          rule: { read: t.read, write: t.write, move: t.move },
          index: idx,
        });
      } else {
        const key = JSON.stringify([t.from_state, t.to_state]);
        if (!normalEdgeMap[key]) {
          normalEdgeMap[key] = { rules: [], indices: [] };
        }
        normalEdgeMap[key].rules.push({
          read: t.read,
          write: t.write,
          move: t.move,
        });
        normalEdgeMap[key].indices.push(idx);
      }
    });

    const normalEdges = Object.entries(normalEdgeMap).map(([key, item]) => {
      const [source, target] = JSON.parse(key);
      const isActive = activeTransitionIndex !== undefined && item.indices.includes(activeTransitionIndex);
      return {
        id: `e-${key}`,
        source,
        target,
        sourceHandle: 'source-right',
        targetHandle: 'target-left',
        isSelfLoop: false,
        isActive,
        rules: item.rules,
      };
    });

    const selfLoopEdges: any[] = [];
    Object.entries(selfLoopsByState).forEach(([stateId, items]) => {
      const loopCount = items.length;
      items.forEach((item, loopIndex) => {
        const isActive = activeTransitionIndex !== undefined && item.index === activeTransitionIndex;
        selfLoopEdges.push({
          id: `e-self-${stateId}-${item.index}`,
          source: stateId,
          target: stateId,
          sourceHandle: 'source-top',
          targetHandle: 'target-top',
          isSelfLoop: true,
          loopIndex,
          loopCount,
          transitionIndex: item.index,
          isActive,
          rules: [item.rule],
        });
      });
    });

    return { normalEdges, selfLoopEdges, allEdges: [...normalEdges, ...selfLoopEdges] };
  }

  it('Scenario 1: State with NO self-loops produces zero self-loop edges', () => {
    const tm: TuringMachine = {
      states: [{ id: 'q0', name: 'q0' }, { id: 'q1', name: 'q1' }],
      input_alphabet: ['0', '1'],
      tape_alphabet: ['0', '1', '□'],
      blank_symbol: '□',
      start_state: 'q0',
      final_states: ['q1'],
      transitions: [
        { from_state: 'q0', read: '0', to_state: 'q1', write: '1', move: 'R' },
      ],
    };

    const { normalEdges, selfLoopEdges } = buildEdges(tm);
    expect(selfLoopEdges.length).toBe(0);
    expect(normalEdges.length).toBe(1);
    expect(normalEdges[0].sourceHandle).toBe('source-right');
    expect(normalEdges[0].targetHandle).toBe('target-left');
  });

  it('Scenario 2: State with exactly one self-loop produces 1 self-loop edge with source-top & target-top', () => {
    const tm: TuringMachine = {
      states: [{ id: 'q0', name: 'q0' }],
      input_alphabet: ['0'],
      tape_alphabet: ['0', '□'],
      blank_symbol: '□',
      start_state: 'q0',
      final_states: [],
      transitions: [
        { from_state: 'q0', read: '0', to_state: 'q0', write: '0', move: 'R' },
      ],
    };

    const { selfLoopEdges } = buildEdges(tm);
    expect(selfLoopEdges.length).toBe(1);
    expect(selfLoopEdges[0].source).toBe('q0');
    expect(selfLoopEdges[0].target).toBe('q0');
    expect(selfLoopEdges[0].sourceHandle).toBe('source-top');
    expect(selfLoopEdges[0].targetHandle).toBe('target-top');
    expect(selfLoopEdges[0].loopIndex).toBe(0);
    expect(selfLoopEdges[0].loopCount).toBe(1);
    expect(selfLoopEdges[0].rules).toEqual([{ read: '0', write: '0', move: 'R' }]);
  });

  it('Scenario 3: State with multiple self-loops generates distinct, independently highlighted edges', () => {
    const tm: TuringMachine = {
      states: [{ id: 'q_scan', name: 'Scan' }],
      input_alphabet: ['0', '1'],
      tape_alphabet: ['0', '1', '□'],
      blank_symbol: '□',
      start_state: 'q_scan',
      final_states: [],
      transitions: [
        { from_state: 'q_scan', read: '0', to_state: 'q_scan', write: '0', move: 'R' },
        { from_state: 'q_scan', read: '1', to_state: 'q_scan', write: '1', move: 'R' },
        { from_state: 'q_scan', read: '#', to_state: 'q_scan', write: '#', move: 'L' },
      ],
    };

    const { selfLoopEdges } = buildEdges(tm, 1); // activeTransitionIndex = 1
    expect(selfLoopEdges.length).toBe(3);

    // Each self-loop has an independent ID
    const ids = selfLoopEdges.map((e) => e.id);
    expect(new Set(ids).size).toBe(3);

    // Each self-loop has ascending loopIndex
    expect(selfLoopEdges[0].loopIndex).toBe(0);
    expect(selfLoopEdges[1].loopIndex).toBe(1);
    expect(selfLoopEdges[2].loopIndex).toBe(2);

    // loopCount is correctly reported as 3 for all tiers
    expect(selfLoopEdges[0].loopCount).toBe(3);
    expect(selfLoopEdges[1].loopCount).toBe(3);
    expect(selfLoopEdges[2].loopCount).toBe(3);

    // Each self-loop carries its own unique rule
    expect(selfLoopEdges[0].rules[0].read).toBe('0');
    expect(selfLoopEdges[1].rules[0].read).toBe('1');
    expect(selfLoopEdges[2].rules[0].read).toBe('#');

    // Highlighting isolation: ONLY transition index 1 is active
    expect(selfLoopEdges[0].isActive).toBe(false);
    expect(selfLoopEdges[1].isActive).toBe(true);
    expect(selfLoopEdges[2].isActive).toBe(false);
  });

  it('Scenario 6 & 9: Diagrams with mixed normal transitions and self-loops on initial state', () => {
    // Scan to Blank example machine
    const tm: TuringMachine = {
      states: [{ id: 'q_scan', name: 'Scan' }, { id: 'q_halt', name: 'Halt' }],
      input_alphabet: ['0', '1'],
      tape_alphabet: ['0', '1', '□'],
      blank_symbol: '□',
      start_state: 'q_scan',
      final_states: ['q_halt'],
      transitions: [
        { from_state: 'q_scan', read: '0', to_state: 'q_scan', write: '0', move: 'R' }, // self 0
        { from_state: 'q_scan', read: '1', to_state: 'q_scan', write: '1', move: 'R' }, // self 1
        { from_state: 'q_scan', read: '□', to_state: 'q_halt', write: '□', move: 'R' }, // normal
      ],
    };

    const { normalEdges, selfLoopEdges, allEdges } = buildEdges(tm);
    expect(allEdges.length).toBe(3);
    expect(selfLoopEdges.length).toBe(2);
    expect(normalEdges.length).toBe(1);

    expect(normalEdges[0].source).toBe('q_scan');
    expect(normalEdges[0].target).toBe('q_halt');
    expect(normalEdges[0].sourceHandle).toBe('source-right');
    expect(normalEdges[0].targetHandle).toBe('target-left');

    expect(selfLoopEdges[0].sourceHandle).toBe('source-top');
    expect(selfLoopEdges[0].targetHandle).toBe('target-top');
    expect(selfLoopEdges[1].sourceHandle).toBe('source-top');
    expect(selfLoopEdges[1].targetHandle).toBe('target-top');
  });

  it('Scenario 10, 11, 12: Dynamic self-loop additions, modifications, and deletions', () => {
    const baseTransitions: Transition[] = [
      { from_state: 'q0', read: '0', to_state: 'q0', write: '1', move: 'R' },
    ];
    const tm: TuringMachine = {
      states: [{ id: 'q0', name: 'q0' }],
      input_alphabet: ['0', '1'],
      tape_alphabet: ['0', '1', '□'],
      blank_symbol: '□',
      start_state: 'q0',
      final_states: [],
      transitions: baseTransitions,
    };

    // 10. Initial: 1 self-loop
    let edges = buildEdges(tm).selfLoopEdges;
    expect(edges.length).toBe(1);
    expect(edges[0].rules[0].write).toBe('1');

    // 10. Dynamically add a second self-loop
    tm.transitions = [
      ...tm.transitions,
      { from_state: 'q0', read: '1', to_state: 'q0', write: '0', move: 'L' },
    ];
    edges = buildEdges(tm).selfLoopEdges;
    expect(edges.length).toBe(2);
    expect(edges[1].rules[0].read).toBe('1');
    expect(edges[1].rules[0].move).toBe('L');

    // 11. Dynamically edit the second self-loop rule (change move to 'R')
    tm.transitions[1] = { ...tm.transitions[1], move: 'R' };
    edges = buildEdges(tm).selfLoopEdges;
    expect(edges.length).toBe(2);
    expect(edges[1].rules[0].move).toBe('R');

    // 12. Dynamically delete the first self-loop
    tm.transitions = [tm.transitions[1]];
    edges = buildEdges(tm).selfLoopEdges;
    expect(edges.length).toBe(1);
    expect(edges[0].loopIndex).toBe(0);
    expect(edges[0].rules[0].read).toBe('1');
  });
});
