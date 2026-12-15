import { describe, it, expect } from 'vitest';
import {
  MAX_IMPORT_JSON_BYTES,
  areEnvelopesEqual,
  areMachinesEqual,
  exportMachineEnvelope,
  parseAndValidateImportJson,
  reconcileLayout,
  serializeMachineEnvelope,
} from './machineJson';
import { EXAMPLE_MACHINES } from './examples';
import { reconstructTapeAtStep } from './tape';
import { NodeLayout, TuringMachine } from '../types';

describe('JSON Export & Import Round-Trip and Validation', () => {
  it('round-trips all curated example machines preserving every field and layout', () => {
    for (const ex of EXAMPLE_MACHINES) {
      const layout = ex.data.layout ?? {};
      const json = serializeMachineEnvelope(ex.data.machine, layout);
      const parsed = parseAndValidateImportJson(json);

      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      expect(parsed.envelope.schema_version).toBe(1);
      expect(areMachinesEqual(parsed.machine, ex.data.machine)).toBe(true);
      expect(areEnvelopesEqual(
        { machine: parsed.machine, layout: parsed.layout },
        { machine: ex.data.machine, layout }
      )).toBe(true);
    }
  });

  it('reconciles dangling layout keys on export so delete-then-export round-trips cleanly', () => {
    const machine: TuringMachine = {
      states: [{ id: 'q0', name: 'Start' }],
      input_alphabet: ['0', '1'],
      tape_alphabet: ['0', '1', '□'],
      blank_symbol: '□',
      start_state: 'q0',
      final_states: [],
      transitions: [],
    };
    const staleLayout: Record<string, NodeLayout> = {
      q0: { x: 140, y: 180 },
      q_deleted: { x: 400, y: 180 },
    };

    const json = serializeMachineEnvelope(machine, staleLayout);
    const parsed = parseAndValidateImportJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(Object.keys(parsed.layout)).toEqual(['q0']);
      expect(parsed.layout.q0).toEqual({ x: 140, y: 180 });
    }
  });

  it('supports Unicode scalars (including supplementary code points) in round-trip', () => {
    const machine: TuringMachine = {
      states: [
        { id: 'q_α', name: 'Alpha' },
        { id: 'q_done', name: 'Done' },
      ],
      input_alphabet: ['α', '𐐷'],
      tape_alphabet: ['α', '𐐷', '□'],
      blank_symbol: '□',
      start_state: 'q_α',
      final_states: ['q_done'],
      transitions: [
        { from_state: 'q_α', read: 'α', to_state: 'q_α', write: '𐐷', move: 'R' },
        { from_state: 'q_α', read: '□', to_state: 'q_done', write: '□', move: 'R' },
      ],
    };
    const layout = { q_α: { x: 100, y: 200 }, q_done: { x: 340, y: 200 } };
    const json = serializeMachineEnvelope(machine, layout);
    const parsed = parseAndValidateImportJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.machine).toEqual(machine);
      expect(parsed.layout).toEqual(layout);
    }
  });

  it('accepts layout: null and omitted layout by auto-generating positions', () => {
    const base = exportMachineEnvelope(EXAMPLE_MACHINES[0].data.machine, {});
    const withNull = JSON.stringify({ schema_version: 1, machine: base.machine, layout: null });
    const resNull = parseAndValidateImportJson(withNull);
    expect(resNull.ok).toBe(true);
    if (resNull.ok) {
      expect(resNull.layoutProvided).toBe(false);
      expect(Object.keys(resNull.layout)).toEqual(base.machine.states.map((s) => s.id));
    }

    const withoutLayout = JSON.stringify({ schema_version: 1, machine: base.machine });
    const resOmitted = parseAndValidateImportJson(withoutLayout);
    expect(resOmitted.ok).toBe(true);
  });

  it('rejects empty, invalid syntax, null, array, and wrong schema_version', () => {
    for (const bad of ['', '   ', '{invalid', 'null', '[]', '123', '"hello"']) {
      expect(parseAndValidateImportJson(bad).ok).toBe(false);
    }

    const validMachine = EXAMPLE_MACHINES[0].data.machine;
    for (const ver of [2, 0, '1', null, true, undefined]) {
      const payload = JSON.stringify({ schema_version: ver, machine: validMachine });
      const res = parseAndValidateImportJson(payload);
      expect(res.ok).toBe(false);
    }
  });

  it('rejects unexpected fields, missing required fields, and wrong types', () => {
    const validMachine = EXAMPLE_MACHINES[0].data.machine;

    const extraTop = JSON.stringify({ schema_version: 1, machine: validMachine, extra: 123 });
    expect(parseAndValidateImportJson(extraTop).ok).toBe(false);

    const extraMachine = JSON.stringify({
      schema_version: 1,
      machine: { ...validMachine, description: 'unexpected' },
    });
    expect(parseAndValidateImportJson(extraMachine).ok).toBe(false);

    const missingTransitions = JSON.stringify({
      schema_version: 1,
      machine: {
        states: validMachine.states,
        input_alphabet: validMachine.input_alphabet,
        tape_alphabet: validMachine.tape_alphabet,
        blank_symbol: validMachine.blank_symbol,
        start_state: validMachine.start_state,
        final_states: validMachine.final_states,
      },
    });
    expect(parseAndValidateImportJson(missingTransitions).ok).toBe(false);

    const badLayoutType = JSON.stringify({
      schema_version: 1,
      machine: validMachine,
      layout: { q_scan: { x: '100', y: 180 } },
    });
    expect(parseAndValidateImportJson(badLayoutType).ok).toBe(false);
  });

  it('rejects prototype-pollution keys and dangling layout entries', () => {
    const validMachine = EXAMPLE_MACHINES[0].data.machine;
    const protoPayload = `{"schema_version":1,"machine":${JSON.stringify(validMachine)},"__proto__":{"polluted":true}}`;
    const protoRes = parseAndValidateImportJson(protoPayload);
    expect(protoRes.ok).toBe(false);
    if (!protoRes.ok) {
      expect(protoRes.error).toContain('Forbidden property key');
    }

    const dangling = JSON.stringify({
      schema_version: 1,
      machine: validMachine,
      layout: { q_ghost: { x: 0, y: 0 } },
    });
    const danglingRes = parseAndValidateImportJson(dangling);
    expect(danglingRes.ok).toBe(false);
    if (!danglingRes.ok) {
      expect(danglingRes.error).toContain('Dangling layout entry');
    }
  });

  it('rejects payloads exceeding MAX_IMPORT_JSON_BYTES before parsing', () => {
    const oversized = '{' + ' '.repeat(MAX_IMPORT_JSON_BYTES + 10);
    const res = parseAndValidateImportJson(oversized);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('too large');
    }
  });

  it('detects duplicate machine+layout and reconciles partial layouts', () => {
    const m = EXAMPLE_MACHINES[0].data.machine;
    const layout = EXAMPLE_MACHINES[0].data.layout!;
    expect(areEnvelopesEqual({ machine: m, layout }, { machine: m, layout })).toBe(true);

    const partial = reconcileLayout(m, { q_scan: { x: 50, y: 60 } });
    expect(partial.q_scan).toEqual({ x: 50, y: 60 });
    expect(Number.isFinite(partial.q_halt.x)).toBe(true);
    expect(Number.isFinite(partial.q_halt.y)).toBe(true);
  });

  it('reconstructs large 50,000-step trace without call stack overflow', () => {
    const trace = Array.from({ length: 50000 }, (_, i) => ({
      step: i + 1,
      transition_index: 0,
      state_before: 'q0',
      state_after: 'q0',
      head_before: i,
      head_after: i + 1,
      symbol_before: '□',
      symbol_after: '1',
    }));
    const res = reconstructTapeAtStep({ state: 'q0', head: 0, cells: [] }, trace, 50000, '□');
    expect(res.head).toBe(50000);
    expect(res.maxPos).toBe(50002);
  });
});
