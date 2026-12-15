import React, { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Node,
  Edge,
  NodeChange,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { TuringMachine, NodeLayout } from '../../types';
import { StateNode } from './StateNode';
import { TransitionEdge, TransitionRuleItem } from './TransitionEdge';
import { generateAutoLayout } from '../../utils/tape';
import { Plus, LayoutGrid, AlertCircle } from 'lucide-react';

interface MachineEditorProps {
  machine: TuringMachine;
  layout: Record<string, NodeLayout>;
  onChangeMachine: (updated: TuringMachine) => void;
  onChangeLayout: (updated: Record<string, NodeLayout>) => void;
  onConnectStates?: (draft: { source: string; target: string }) => void;
  activeStateId?: string;
  activeTransitionIndex?: number;
}

const nodeTypes: any = {
  stateNode: StateNode,
};

const edgeTypes: any = {
  transitionEdge: TransitionEdge,
};

export const MachineEditor: React.FC<MachineEditorProps> = ({
  machine,
  layout,
  onChangeMachine,
  onChangeLayout,
  onConnectStates,
  activeStateId,
  activeTransitionIndex,
}) => {
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isAddStateOpen, setIsAddStateOpen] = useState(false);
  const [newStateId, setNewStateId] = useState('');
  const [newStateName, setNewStateName] = useState('');
  const [isNewFinal, setIsNewFinal] = useState(false);

  const showWarning = useCallback((msg: string, durationMs = 5000) => {
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
    }
    setWarningMessage(msg);
    warningTimerRef.current = setTimeout(() => {
      setWarningMessage(null);
      warningTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (warningTimerRef.current) {
        clearTimeout(warningTimerRef.current);
      }
    };
  }, []);

  // 1. Handlers for state mutations
  const handleEditName = useCallback(
    (id: string, newName: string) => {
      const updatedStates = machine.states.map((s) => (s.id === id ? { ...s, name: newName } : s));
      onChangeMachine({ ...machine, states: updatedStates });
    },
    [machine, onChangeMachine]
  );

  const handleRenameStateId = useCallback(
    (oldId: string, newId: string) => {
      const trimmed = newId.trim();
      if (!trimmed || trimmed === oldId) return;
      if (machine.states.some((s) => s.id === trimmed)) {
        showWarning(`Cannot rename: A state with ID "${trimmed}" already exists.`, 5000);
        return;
      }
      const updatedStates = machine.states.map((s) =>
        s.id === oldId ? { ...s, id: trimmed, name: s.name === oldId ? trimmed : s.name } : s
      );
      const updatedStart = machine.start_state === oldId ? trimmed : machine.start_state;
      const updatedFinals = machine.final_states.map((f) => (f === oldId ? trimmed : f));
      const updatedTransitions = machine.transitions.map((t) => ({
        ...t,
        from_state: t.from_state === oldId ? trimmed : t.from_state,
        to_state: t.to_state === oldId ? trimmed : t.to_state,
      }));
      const updatedLayout = { ...layout };
      if (updatedLayout[oldId]) {
        updatedLayout[trimmed] = updatedLayout[oldId];
        delete updatedLayout[oldId];
        onChangeLayout(updatedLayout);
      }
      onChangeMachine({
        ...machine,
        states: updatedStates,
        start_state: updatedStart,
        final_states: updatedFinals,
        transitions: updatedTransitions,
      });
      showWarning(`Renamed state "${oldId}" to "${trimmed}".`, 5000);
    },
    [machine, layout, onChangeMachine, onChangeLayout, showWarning]
  );

  const handleSetStart = useCallback(
    (id: string) => {
      onChangeMachine({ ...machine, start_state: id });
    },
    [machine, onChangeMachine]
  );

  const handleToggleFinal = useCallback(
    (id: string) => {
      const isCurrentlyFinal = machine.final_states.includes(id);
      let updatedFinals: string[];
      let updatedTransitions = [...machine.transitions];

      if (isCurrentlyFinal) {
        updatedFinals = machine.final_states.filter((f) => f !== id);
      } else {
        // Marking as final: Final states cannot have outgoing transitions
        const outgoing = machine.transitions.filter((t) => t.from_state === id);
        if (outgoing.length > 0) {
          updatedTransitions = machine.transitions.filter((t) => t.from_state !== id);
          showWarning(
            `Marked "${id}" as final. Removed ${outgoing.length} outgoing transition(s) as final states cannot have outgoing rules.`,
            6000
          );
        }
        updatedFinals = [...machine.final_states, id];
      }

      onChangeMachine({
        ...machine,
        final_states: updatedFinals,
        transitions: updatedTransitions,
      });
    },
    [machine, onChangeMachine, showWarning]
  );

  const handleDeleteState = useCallback(
    (id: string) => {
      if (machine.states.length <= 1) {
        showWarning('A Turing machine must retain at least one state.', 5000);
        return;
      }
      const remainingStates = machine.states.filter((s) => s.id !== id);
      let updatedStart = machine.start_state;
      let startNotice = '';
      if (id === machine.start_state) {
        updatedStart = remainingStates[0].id;
        startNotice = ` Set "${updatedStart}" as new start state.`;
      }

      const connectedTransitions = machine.transitions.filter(
        (t) => t.from_state === id || t.to_state === id
      );

      const updatedTransitions = machine.transitions.filter(
        (t) => t.from_state !== id && t.to_state !== id
      );
      const updatedFinals = machine.final_states.filter((f) => f !== id);

      const updatedLayout = { ...layout };
      delete updatedLayout[id];
      onChangeLayout(updatedLayout);

      onChangeMachine({
        ...machine,
        states: remainingStates,
        start_state: updatedStart,
        final_states: updatedFinals,
        transitions: updatedTransitions,
      });

      const transNotice = connectedTransitions.length > 0
        ? ` Removed ${connectedTransitions.length} connected transition(s).`
        : '';
      showWarning(`Deleted state "${id}".${startNotice}${transNotice}`, 6000);
    },
    [machine, layout, onChangeMachine, onChangeLayout, showWarning]
  );

  // Compute a recommended next state ID
  const getNextAvailableStateId = useCallback(() => {
    let nextNum = machine.states.length;
    let candidateId = `q${nextNum}`;
    while (machine.states.some((s) => s.id === candidateId)) {
      nextNum++;
      candidateId = `q${nextNum}`;
    }
    return candidateId;
  }, [machine.states]);

  const handleOpenAddState = () => {
    const nextId = getNextAvailableStateId();
    setNewStateId(nextId);
    setNewStateName('');
    setIsNewFinal(false);
    setIsAddStateOpen(true);
  };

  const handleAddState = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (machine.states.length >= 64) {
      setWarningMessage('Maximum limit of 64 states reached.');
      return;
    }
    const finalId = (newStateId.trim() || getNextAvailableStateId()).trim();
    if (!finalId) {
      setWarningMessage('State ID cannot be empty.');
      return;
    }
    if (machine.states.some((s) => s.id === finalId)) {
      setWarningMessage(`A state with ID "${finalId}" already exists.`);
      return;
    }

    const newState = {
      id: finalId,
      name: newStateName.trim() || finalId,
    };

    // Calculate position
    const existingCoords = Object.values(layout);
    const lastX = existingCoords.length > 0 ? Math.max(...existingCoords.map((c) => c.x)) : 100;
    const newLayout = {
      ...layout,
      [finalId]: {
        x: lastX + 240,
        y: 200 + (existingCoords.length % 2 === 0 ? 30 : -30),
      },
    };

    const updatedFinals = isNewFinal ? [...machine.final_states, finalId] : machine.final_states;

    onChangeLayout(newLayout);
    onChangeMachine({
      ...machine,
      states: [...machine.states, newState],
      final_states: updatedFinals,
    });
    showWarning(`Created state "${finalId}".`, 4000);
    setIsAddStateOpen(false);
    setNewStateName('');
    setNewStateId('');
    setIsNewFinal(false);
  };

  const handleAutoLayout = () => {
    const newLayout = generateAutoLayout(machine.states, machine.transitions, machine.start_state);
    onChangeLayout(newLayout);
  };

  // 2. Build React Flow Nodes
  const nodes: Node[] = useMemo(() => {
    return machine.states.map((state) => {
      const pos = layout[state.id] || { x: 100, y: 150 };
      const isStart = state.id === machine.start_state;
      const isFinal = machine.final_states.includes(state.id);
      const isActive = state.id === activeStateId;

      return {
        id: state.id,
        type: 'stateNode',
        position: { x: pos.x, y: pos.y },
        data: {
          id: state.id,
          name: state.name,
          isStart,
          isFinal,
          isActive,
          onEditName: onConnectStates ? handleEditName : undefined,
          onRenameStateId: onConnectStates ? handleRenameStateId : undefined,
          onSetStart: onConnectStates ? handleSetStart : undefined,
          onToggleFinal: onConnectStates ? handleToggleFinal : undefined,
          onDelete: onConnectStates ? handleDeleteState : undefined,
        },
      };
    });
  }, [
    machine.states,
    machine.start_state,
    machine.final_states,
    layout,
    activeStateId,
    handleEditName,
    handleRenameStateId,
    handleSetStart,
    handleToggleFinal,
    handleDeleteState,
    onConnectStates,
  ]);

  // 3. Build React Flow Edges (grouping normal transitions sharing (from, to), while self-loops are rendered individually in concentric tiers)
  const edges: Edge[] = useMemo(() => {
    const normalEdgeMap: Record<string, { rules: TransitionRuleItem[]; indices: number[] }> = {};
    const selfLoopsByState: Record<string, Array<{ rule: TransitionRuleItem; index: number }>> = {};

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

    // 3a. Normal directed edges between distinct states
    const normalEdges: Edge[] = Object.entries(normalEdgeMap).map(([key, item]) => {
      const [source, target] = JSON.parse(key) as [string, string];
      const isActive =
        activeTransitionIndex !== undefined && item.indices.includes(activeTransitionIndex);

      return {
        id: `e-${key}`,
        source,
        target,
        sourceHandle: 'source-right',
        targetHandle: 'target-left',
        type: 'transitionEdge',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: isActive ? '#f59e0b' : '#64748b',
        },
        data: {
          rules: item.rules,
          isActive,
          isSelfLoop: false,
        },
      };
    });

    // 3b. Self-loop edges (each transition on the same state gets its own concentric curved loop)
    const selfLoopEdges: Edge[] = [];
    Object.entries(selfLoopsByState).forEach(([stateId, items]) => {
      const loopCount = items.length;
      items.forEach((item, loopIndex) => {
        const isActive =
          activeTransitionIndex !== undefined && item.index === activeTransitionIndex;

        selfLoopEdges.push({
          id: `e-self-${stateId}-${item.index}`,
          source: stateId,
          target: stateId,
          sourceHandle: 'source-top',
          targetHandle: 'target-top',
          type: 'transitionEdge',
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: isActive ? '#f59e0b' : '#64748b',
          },
          data: {
            rules: [item.rule],
            isActive,
            isSelfLoop: true,
            loopIndex,
            loopCount,
            transitionIndex: item.index,
          },
        });
      });
    });

    return [...normalEdges, ...selfLoopEdges];
  }, [machine.transitions, activeTransitionIndex]);

  // 4. Node Drag Event to persist layout coordinates
  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const updatedLayout = { ...layout };
      let changed = false;

      changes.forEach((change) => {
        if (change.type === 'position' && change.position && change.id) {
          updatedLayout[change.id] = {
            x: Math.round(change.position.x),
            y: Math.round(change.position.y),
          };
          changed = true;
        }
      });

      if (changed) {
        onChangeLayout(updatedLayout);
      }
    },
    [layout, onChangeLayout]
  );

  return (
    <div className="machine-editor-container">
      {/* Editor Canvas Toolbar */}
      <div className="editor-toolbar">
        <h3 className="section-title">State diagram</h3>

        <div className="toolbar-right">
          {onConnectStates && !isAddStateOpen && (
            <button
              type="button"
              className="toolbar-btn btn-primary-soft"
              onClick={handleOpenAddState}
              disabled={machine.states.length >= 64}
              title="Add a new state to the automaton"
            >
              <Plus size={14} />
              <span>Add State</span>
            </button>
          )}

          {onConnectStates && isAddStateOpen && (
            <form className="state-add-panel nodrag" onSubmit={handleAddState}>
              <label>
                ID:
                <input
                  type="text"
                  maxLength={32}
                  style={{ width: '5.5rem' }}
                  value={newStateId}
                  placeholder="e.g. q1"
                  autoFocus
                  onChange={(e) => setNewStateId(e.target.value)}
                  className="font-mono"
                />
              </label>
              <label>
                Name:
                <input
                  type="text"
                  maxLength={64}
                  style={{ width: '7rem' }}
                  value={newStateName}
                  placeholder="e.g. Scan"
                  onChange={(e) => setNewStateName(e.target.value)}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <input
                  type="checkbox"
                  checked={isNewFinal}
                  onChange={(e) => setIsNewFinal(e.target.checked)}
                />
                <span style={{ fontSize: '0.75rem' }}>Final</span>
              </label>
              <button type="submit" className="toolbar-btn btn-primary-soft">
                <Plus size={13} />
                <span>Create</span>
              </button>
              <button
                type="button"
                className="toolbar-btn"
                onClick={() => setIsAddStateOpen(false)}
              >
                Cancel
              </button>
            </form>
          )}

          <button
            type="button"
            className="toolbar-btn"
            onClick={handleAutoLayout}
            title="Auto-arrange state positions"
          >
            <LayoutGrid size={14} />
            <span>Auto Layout</span>
          </button>
        </div>
      </div>
      {onConnectStates && (
        <p className="state-diagram-help">
          Drag from a state's right dot to the next state's left dot, then complete the rule below.
          Arrow labels show <strong>read → write · move</strong>.
        </p>
      )}

      {/* Warning message notification */}
      {warningMessage && (
        <div className="editor-warning-banner">
          <AlertCircle size={14} />
          <span>{warningMessage}</span>
        </div>
      )}

      {/* Technical Graph Canvas */}
      <div className="editor-canvas-wrapper">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodesConnectable={Boolean(onConnectStates)}
          nodesDraggable={Boolean(onConnectStates)}
          isValidConnection={(conn) => {
            if (!conn.source || !conn.target) return false;
            if (machine.final_states.includes(conn.source)) return false;
            return true;
          }}
          onConnect={({ source, target }) => {
            if (machine.final_states.includes(source)) {
              setWarningMessage('A final state cannot have an outgoing transition.');
              return;
            }
            onConnectStates?.({ source, target });
          }}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          fitView
          fitViewOptions={{ padding: 0.55 }}
          minZoom={0.2}
          maxZoom={2.0}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#CBD5E1" gap={20} size={1.2} />
          <Controls showInteractive={false} position="bottom-left" className="flow-controls" />
        </ReactFlow>
      </div>
    </div>
  );
};

