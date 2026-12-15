import React, { useState } from 'react';
import { TuringMachine } from '../../types';
import { validateMachineSemantics } from '../../utils/tape';
import {
  Sliders,
  AlertCircle,
  Play,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  Check,
  FilePlus,
  Compass,
} from 'lucide-react';

interface MachineConfigurationPanelProps {
  machine: TuringMachine;
  inputText: string;
  stepLimit: number;
  onChangeMachine: (updated: TuringMachine) => void;
  onChangeInputText: (val: string) => void;
  onChangeStepLimit: (val: number) => void;
  onLoadExample: () => void;
  onNewMachine?: () => void;
  onRunSimulation?: () => void;
  isSimulating?: boolean;
}

export const MachineConfigurationPanel: React.FC<MachineConfigurationPanelProps> = ({
  machine,
  inputText,
  stepLimit,
  onChangeMachine,
  onChangeInputText,
  onChangeStepLimit,
  onLoadExample,
  onNewMachine,
  onRunSimulation,
  isSimulating,
}) => {
  // Local state for adding symbols & states
  const [newTapeSym, setNewTapeSym] = useState('');
  const [newInputSym, setNewInputSym] = useState('');
  const [panelStateId, setPanelStateId] = useState('');
  const [panelStateName, setPanelStateName] = useState('');
  const [panelIsFinal, setPanelIsFinal] = useState(false);
  const [stateFormError, setStateFormError] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const issues = validateMachineSemantics(machine, inputText);
  const errorCount = issues.filter((i) => i.type === 'error').length;
  const warningCount = issues.filter((i) => i.type === 'warning').length;

  // 1. Input Alphabet Management
  const handleAddInputSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    const sym = newInputSym.trim();
    if (!sym || Array.from(sym).length !== 1) return;
    if (machine.input_alphabet.includes(sym)) return;
    if (sym === machine.blank_symbol) {
      setConfigError('Blank symbol cannot belong to input alphabet.');
      return;
    }

    const updatedInputAlpha = [...machine.input_alphabet, sym];
    let updatedTapeAlpha = [...machine.tape_alphabet];
    if (!updatedTapeAlpha.includes(sym)) {
      updatedTapeAlpha.push(sym);
    }

    onChangeMachine({
      ...machine,
      input_alphabet: updatedInputAlpha,
      tape_alphabet: updatedTapeAlpha,
    });
    setNewInputSym('');
  };

  const handleRemoveInputSymbol = (sym: string) => {
    setConfigError(null);
    if (machine.input_alphabet.length <= 1) {
      setConfigError('Input alphabet must have at least one symbol.');
      return;
    }
    onChangeMachine({
      ...machine,
      input_alphabet: machine.input_alphabet.filter((s) => s !== sym),
    });
  };

  // 2. Tape Alphabet Management
  const handleAddTapeSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    const sym = newTapeSym.trim();
    if (!sym || Array.from(sym).length !== 1) return;
    if (machine.tape_alphabet.includes(sym)) return;

    onChangeMachine({
      ...machine,
      tape_alphabet: [...machine.tape_alphabet, sym],
    });
    setNewTapeSym('');
  };

  const handleRemoveTapeSymbol = (sym: string) => {
    setConfigError(null);
    if (sym === machine.blank_symbol) {
      setConfigError('Cannot remove designated blank symbol from tape alphabet.');
      return;
    }
    if (machine.input_alphabet.includes(sym)) {
      setConfigError('Cannot remove a symbol that is still in the input alphabet. Remove it from input alphabet first.');
      return;
    }
    // Also clean transitions referencing this removed tape symbol
    const updatedTransitions = machine.transitions.filter(
      (t) => t.read !== sym && t.write !== sym
    );
    onChangeMachine({
      ...machine,
      tape_alphabet: machine.tape_alphabet.filter((s) => s !== sym),
      transitions: updatedTransitions,
    });
  };

  const handleSetBlankSymbol = (newBlank: string) => {
    setConfigError(null);
    const trimmed = newBlank.trim();
    if (!trimmed || Array.from(trimmed).length !== 1) return;
    if (machine.input_alphabet.includes(trimmed)) {
      setConfigError('Blank symbol must not belong to input alphabet.');
      return;
    }
    let updatedTapeAlpha = [...machine.tape_alphabet];
    if (!updatedTapeAlpha.includes(trimmed)) {
      updatedTapeAlpha.push(trimmed);
    }
    onChangeMachine({
      ...machine,
      blank_symbol: trimmed,
      tape_alphabet: updatedTapeAlpha,
    });
  };

  // 3. State Management Handlers
  const handlePanelAddState = (e: React.FormEvent) => {
    e.preventDefault();
    setStateFormError(null);
    if (machine.states.length >= 64) {
      setStateFormError('Maximum 64 states permitted.');
      return;
    }
    let candidateId = panelStateId.trim();
    if (!candidateId) {
      let nextNum = machine.states.length;
      candidateId = `q${nextNum}`;
      while (machine.states.some((s) => s.id === candidateId)) {
        nextNum++;
        candidateId = `q${nextNum}`;
      }
    }

    if (machine.states.some((s) => s.id === candidateId)) {
      setStateFormError(`State ID "${candidateId}" already exists.`);
      return;
    }

    const newState = {
      id: candidateId,
      name: panelStateName.trim() || candidateId,
    };

    const updatedFinals = panelIsFinal
      ? [...machine.final_states, candidateId]
      : machine.final_states;

    onChangeMachine({
      ...machine,
      states: [...machine.states, newState],
      final_states: updatedFinals,
    });

    setPanelStateId('');
    setPanelStateName('');
    setPanelIsFinal(false);
  };

  const handlePanelDeleteState = (id: string) => {
    setConfigError(null);
    if (machine.states.length <= 1) {
      setConfigError('A Turing machine must retain at least one state.');
      return;
    }
    const remainingStates = machine.states.filter((s) => s.id !== id);
    let updatedStart = machine.start_state;
    if (id === machine.start_state) {
      updatedStart = remainingStates[0].id;
    }

    const updatedTransitions = machine.transitions.filter(
      (t) => t.from_state !== id && t.to_state !== id
    );
    const updatedFinals = machine.final_states.filter((f) => f !== id);

    onChangeMachine({
      ...machine,
      states: remainingStates,
      start_state: updatedStart,
      final_states: updatedFinals,
      transitions: updatedTransitions,
    });
  };

  const handlePanelSetStart = (id: string) => {
    onChangeMachine({ ...machine, start_state: id });
  };

  const handlePanelToggleFinal = (id: string) => {
    const isCurrentlyFinal = machine.final_states.includes(id);
    let updatedFinals: string[];
    let updatedTransitions = [...machine.transitions];

    if (isCurrentlyFinal) {
      updatedFinals = machine.final_states.filter((f) => f !== id);
    } else {
      // Final states cannot have outgoing transitions
      const outgoing = machine.transitions.filter((t) => t.from_state === id);
      if (outgoing.length > 0) {
        updatedTransitions = machine.transitions.filter((t) => t.from_state !== id);
      }
      updatedFinals = [...machine.final_states, id];
    }

    onChangeMachine({
      ...machine,
      final_states: updatedFinals,
      transitions: updatedTransitions,
    });
  };

  return (
    <div className="config-panel-container">
      <div className="config-header">
        <Sliders size={16} className="config-icon" />
        <h3 className="section-title">Machine Workspace & Builder</h3>
      </div>

      {/* 1. Simulation Inputs Bar */}
      <div className="simulation-inputs-bar">
        <div className="sim-input-field">
          <label className="sim-label" htmlFor="tape-input">Tape input string (w ∈ Σ*)</label>
          <input
            id="tape-input"
            type="text"
            value={inputText}
            onChange={(e) => onChangeInputText(e.target.value)}
            placeholder="e.g. 101"
            className="input-text-field font-mono"
          />
        </div>
        <div className="sim-step-field">
          <div className="step-field-header">
            <label className="sim-label" htmlFor="step-budget">Safety Step Limit</label>
            <span className="step-limit-hint">(Presets: 50, 200, 1,000)</span>
          </div>
          <div className="step-input-wrapper">
            <input
              id="step-budget"
              type="number"
              min={0}
              max={50000}
              value={stepLimit}
              onChange={(e) => onChangeStepLimit(Math.max(0, Math.min(50000, Math.trunc(Number(e.target.value) || 0))))}
              className="input-step-field font-mono"
            />
            <div className="step-preset-pills">
              {[50, 200, 1000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`step-preset-btn ${stepLimit === preset ? 'active' : ''}`}
                  onClick={() => onChangeStepLimit(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>
        {onRunSimulation && (
          <div className="sim-action-field">
            <button
              type="button"
              className="btn btn-primary run-sim-action-btn"
              onClick={onRunSimulation}
              disabled={isSimulating || errorCount > 0}
              title="Execute deterministic simulation on the current tape input"
            >
              {isSimulating ? (
                <>
                  <RefreshCw size={15} className="spin" />
                  <span>Simulating...</span>
                </>
              ) : (
                <>
                  <Play size={15} />
                  <span>Run Simulation</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Quick Action Buttons: Create New Blank Machine or Load Example */}
      <div className="workspace-example" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        {onNewMachine && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onNewMachine}
            title="Create a fresh blank Turing machine from scratch"
          >
            <FilePlus size={14} />
            <span>New Blank Machine</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onLoadExample}
          title="Load default Scan to Blank classical machine"
        >
          <Compass size={14} />
          <span>Load Scan to Blank</span>
        </button>
        <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
          Design states, configure alphabets, and define transition rules below.
        </span>
      </div>

      {/* Centralized Formal 7-Tuple Machine Builder */}
      <details className="machine-settings" open>
        <summary>Formal Automata Specification (M = ⟨Q, Σ, Γ, δ, q₀, ⊔, F⟩)</summary>
        <div className="config-grid">
          {/* Card 1: States (Q) & Control Management */}
          <div className="config-card" style={{ gridColumn: '1 / -1' }}>
            <div className="state-manager-toolbar">
              <div className="card-label">
                <strong>States (Q)</strong> — {machine.states.length} state(s) defined ({machine.final_states.length} accepting)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
                <label htmlFor="select-start-state" style={{ fontWeight: 600 }}>Start state (q₀):</label>
                <select
                  id="select-start-state"
                  value={machine.start_state}
                  onChange={(e) => handlePanelSetStart(e.target.value)}
                  className="config-select font-mono"
                  style={{ width: 'auto', padding: '0.2rem 0.5rem' }}
                >
                  {machine.states.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id} ({s.name})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* List of declared states */}
            <div className="state-chips-grid" style={{ marginTop: '0.5rem', marginBottom: '0.75rem' }}>
              {machine.states.map((s) => {
                const isStart = s.id === machine.start_state;
                const isFinal = machine.final_states.includes(s.id);
                return (
                  <div
                    key={s.id}
                    className={`state-card-chip ${isStart ? 'is-start' : ''} ${isFinal ? 'is-final' : ''}`}
                  >
                    <span className="state-chip-id font-mono">{s.id}</span>
                    {s.name && s.name !== s.id && (
                      <span className="state-chip-name">({s.name})</span>
                    )}

                    {isStart && <span className="state-pill-start">START</span>}
                    {isFinal && <span className="state-pill-final">FINAL</span>}

                    <div style={{ display: 'flex', gap: '2px', marginLeft: '0.35rem' }}>
                      {!isStart && (
                        <button
                          type="button"
                          className="state-action-btn"
                          onClick={() => handlePanelSetStart(s.id)}
                          title="Set as Initial Start State"
                        >
                          <Play size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`state-action-btn ${isFinal ? 'active-final' : ''}`}
                        onClick={() => handlePanelToggleFinal(s.id)}
                        title={isFinal ? 'Unmark as Final' : 'Mark as Final (Accepting)'}
                      >
                        <CheckCircle2 size={11} />
                      </button>
                      {machine.states.length > 1 && !isStart && (
                        <button
                          type="button"
                          className="state-action-btn btn-delete"
                          onClick={() => handlePanelDeleteState(s.id)}
                          title="Delete State"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add New State Inline Form */}
            <form onSubmit={handlePanelAddState} className="state-add-panel">
              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink)' }}>+ Add State:</span>
              <input
                type="text"
                placeholder="ID (e.g. q1)"
                maxLength={32}
                value={panelStateId}
                onChange={(e) => setPanelStateId(e.target.value)}
                className="font-mono"
                style={{ width: '6.5rem' }}
              />
              <input
                type="text"
                placeholder="Name / Label"
                maxLength={64}
                value={panelStateName}
                onChange={(e) => setPanelStateName(e.target.value)}
                style={{ width: '8.5rem' }}
              />
              <label>
                <input
                  type="checkbox"
                  checked={panelIsFinal}
                  onChange={(e) => setPanelIsFinal(e.target.checked)}
                />
                <span style={{ fontSize: '0.78rem' }}>Accepting (Final)</span>
              </label>
              <button
                type="submit"
                className="toolbar-btn btn-primary-soft"
                disabled={machine.states.length >= 64}
              >
                <Plus size={13} />
                <span>Add State</span>
              </button>
              {stateFormError && (
                <span style={{ fontSize: '0.75rem', color: '#dc2626', fontWeight: 600 }}>
                  {stateFormError}
                </span>
              )}
            </form>
          </div>

          {/* Card 2: Input Alphabet Configuration (Σ) */}
          <div className="config-card">
            <div className="card-label"><strong>Input Alphabet (Σ)</strong> — Valid input symbols</div>
            <div className="chips-container">
              {machine.input_alphabet.map((sym) => (
                <span key={sym} className="alphabet-chip font-mono">
                  {sym}
                  <button
                    type="button"
                    onClick={() => handleRemoveInputSymbol(sym)}
                    className="chip-remove-btn"
                    title="Remove input symbol"
                    disabled={machine.input_alphabet.length <= 1}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={handleAddInputSymbol} className="chip-add-form" style={{ marginTop: '0.4rem' }}>
              <input
                type="text"
                maxLength={2}
                value={newInputSym}
                aria-label="Add input symbol"
                onChange={(e) => setNewInputSym(e.target.value)}
                placeholder="+ add symbol"
                className="chip-add-input font-mono"
                style={{ width: '85px' }}
              />
            </form>
          </div>

          {/* Card 3: Tape Alphabet Configuration (Γ) */}
          <div className="config-card">
            <div className="card-label"><strong>Tape Alphabet (Γ)</strong> — Symbols writable to tape</div>
            <div className="chips-container">
              {machine.tape_alphabet.map((sym) => {
                const isBlank = sym === machine.blank_symbol;
                const isInput = machine.input_alphabet.includes(sym);
                return (
                  <span
                    key={sym}
                    className={`alphabet-chip font-mono ${isBlank ? 'chip-blank' : ''}`}
                  >
                    {sym}
                    {isBlank ? (
                      <span className="blank-tag">Blank</span>
                    ) : isInput ? (
                      <span style={{ fontSize: '0.62rem', color: 'var(--muted)', marginLeft: '2px' }} title="Input symbol (must stay in tape alphabet)">Σ</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRemoveTapeSymbol(sym)}
                        className="chip-remove-btn"
                        title="Remove tape symbol"
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
            <form onSubmit={handleAddTapeSymbol} className="chip-add-form" style={{ marginTop: '0.4rem' }}>
              <input
                type="text"
                maxLength={2}
                value={newTapeSym}
                aria-label="Add tape symbol"
                onChange={(e) => setNewTapeSym(e.target.value)}
                placeholder="+ add symbol"
                className="chip-add-input font-mono"
                style={{ width: '85px' }}
              />
            </form>
          </div>

          {/* Card 4: Blank Symbol (⊔) */}
          <div className="config-card">
            <div className="card-label"><strong>Designated Blank Symbol (⊔)</strong></div>
            <div className="blank-selector-row">
              {['□', '_', '#', 'B'].map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className={`blank-select-btn font-mono ${machine.blank_symbol === sym ? 'active' : ''}`}
                  onClick={() => handleSetBlankSymbol(sym)}
                >
                  {sym}
                </button>
              ))}
              <input
                type="text"
                maxLength={2}
                value={machine.blank_symbol}
                aria-label="Custom blank symbol"
                onChange={(e) => handleSetBlankSymbol(e.target.value)}
                className="blank-custom-input font-mono"
                title="Custom single unicode character"
              />
            </div>
            <span style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: '0.3rem', display: 'block' }}>
              Blank fills unwritten cells on the infinite tape.
            </span>
          </div>
        </div>
      </details>

      {/* Live Machine Validation Status Banner */}
      {configError && (
        <div className="modal-error-banner" role="alert" style={{ marginTop: '0.6rem' }}>
          <AlertCircle size={15} />
          <span>{configError}</span>
        </div>
      )}
      <div className={`validation-summary ${errorCount > 0 ? 'has-errors' : warningCount > 0 ? 'has-warnings' : 'is-valid'}`} style={{ marginTop: '0.75rem' }}>
        <div className="summary-title" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          {errorCount > 0 ? (
            <>
              <AlertCircle size={15} style={{ color: '#dc2626' }} />
              <span style={{ fontWeight: 600 }}>Validation Issues ({errorCount} error{errorCount > 1 ? 's' : ''})</span>
            </>
          ) : (
            <>
              <Check size={15} style={{ color: '#16a34a' }} />
              <span style={{ fontWeight: 600, color: '#15803d' }}>
                ✓ Machine Specification Valid &amp; Ready for Execution ({machine.states.length} states, {machine.transitions.length} transition rules)
              </span>
            </>
          )}
        </div>
        {issues.length > 0 && (
          <ul className="issues-list" style={{ marginTop: '0.35rem' }}>
            {issues.map((issue, idx) => (
              <li key={idx} className={`issue-item ${issue.type}`}>
                {issue.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
