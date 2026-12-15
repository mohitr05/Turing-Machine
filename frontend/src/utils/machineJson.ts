import { MachineExportEnvelope, NodeLayout, State, Transition, TuringMachine } from '../types';
import { generateAutoLayout, validateMachineSemantics } from './tape';

/** Maximum permitted JSON import payload size (256 KiB, matching backend limit). */
export const MAX_IMPORT_JSON_BYTES = 262_144;

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_ENVELOPE_KEYS = new Set(['schema_version', 'machine', 'layout']);
const ALLOWED_MACHINE_KEYS = new Set([
  'states',
  'input_alphabet',
  'tape_alphabet',
  'blank_symbol',
  'start_state',
  'final_states',
  'transitions',
]);
const ALLOWED_STATE_KEYS = new Set(['id', 'name']);
const ALLOWED_TRANSITION_KEYS = new Set(['from_state', 'read', 'to_state', 'write', 'move']);
const ALLOWED_LAYOUT_COORD_KEYS = new Set(['x', 'y']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function findUnexpectedKey(obj: Record<string, unknown>, allowed: Set<string>): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      return key;
    }
  }
  return null;
}

function containsForbiddenKeys(value: unknown, depth = 0): string | null {
  if (depth > 32) {
    return 'JSON structure exceeds maximum nesting depth (32).';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const err = containsForbiddenKeys(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  if (isPlainObject(value)) {
    for (const key of Object.getOwnPropertyNames(value)) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) {
        return `Forbidden property key "${key}" is not allowed in imported JSON.`;
      }
      const err = containsForbiddenKeys(value[key], depth + 1);
      if (err) return err;
    }
  }
  return null;
}

/**
 * Reconciles node layout coordinates with the current machine states:
 * - Removes any dangling state IDs that no longer exist in `machine.states`.
 * - Preserves existing finite coordinates for active states.
 * - Assigns clean fallback coordinates for any newly added states without a layout entry.
 */
export function reconcileLayout(
  machine: TuringMachine,
  layout: Record<string, NodeLayout> | undefined | null
): Record<string, NodeLayout> {
  const auto = generateAutoLayout(machine.states, machine.transitions, machine.start_state);
  const next: Record<string, NodeLayout> = {};
  const source = layout && isPlainObject(layout) ? layout : {};

  let maxX = 100;
  let validCount = 0;
  for (const state of machine.states) {
    const pos = source[state.id];
    if (isPlainObject(pos) && typeof pos.x === 'number' && typeof pos.y === 'number' && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      next[state.id] = { x: pos.x, y: pos.y };
      maxX = Math.max(maxX, pos.x);
      validCount += 1;
    }
  }

  let addedOffset = 0;
  for (const state of machine.states) {
    if (!next[state.id]) {
      if (validCount === 0 && auto[state.id]) {
        next[state.id] = { x: auto[state.id].x, y: auto[state.id].y };
      } else {
        addedOffset += 1;
        next[state.id] = {
          x: Math.round(maxX + addedOffset * 200),
          y: 180 + (addedOffset % 2 === 0 ? 30 : -30),
        };
      }
    }
  }

  return next;
}

/**
 * Produces a canonical, strictly typed MachineExportEnvelope containing only allowlisted fields
 * and a reconciled layout with zero dangling state references.
 */
export function exportMachineEnvelope(
  machine: TuringMachine,
  layout: Record<string, NodeLayout>
): MachineExportEnvelope {
  const cleanMachine: TuringMachine = {
    states: machine.states.map((s) => ({ id: s.id, name: s.name })),
    input_alphabet: [...machine.input_alphabet],
    tape_alphabet: [...machine.tape_alphabet],
    blank_symbol: machine.blank_symbol,
    start_state: machine.start_state,
    final_states: [...machine.final_states],
    transitions: machine.transitions.map((t) => ({
      from_state: t.from_state,
      read: t.read,
      to_state: t.to_state,
      write: t.write,
      move: t.move,
    })),
  };

  const reconciled = reconcileLayout(cleanMachine, layout);
  const cleanLayout: Record<string, NodeLayout> = {};
  for (const state of cleanMachine.states) {
    cleanLayout[state.id] = {
      x: reconciled[state.id].x,
      y: reconciled[state.id].y,
    };
  }

  return {
    schema_version: 1,
    machine: cleanMachine,
    layout: cleanLayout,
  };
}

export function serializeMachineEnvelope(
  machine: TuringMachine,
  layout: Record<string, NodeLayout>
): string {
  return JSON.stringify(exportMachineEnvelope(machine, layout), null, 2);
}

export function areMachinesEqual(a: TuringMachine, b: TuringMachine): boolean {
  const norm = (m: TuringMachine) =>
    JSON.stringify({
      states: m.states.map((s) => ({ id: s.id, name: s.name })),
      input_alphabet: m.input_alphabet,
      tape_alphabet: m.tape_alphabet,
      blank_symbol: m.blank_symbol,
      start_state: m.start_state,
      final_states: m.final_states,
      transitions: m.transitions.map((t) => ({
        from_state: t.from_state,
        read: t.read,
        to_state: t.to_state,
        write: t.write,
        move: t.move,
      })),
    });
  return norm(a) === norm(b);
}

export function areEnvelopesEqual(
  a: { machine: TuringMachine; layout: Record<string, NodeLayout> },
  b: { machine: TuringMachine; layout: Record<string, NodeLayout> }
): boolean {
  if (!areMachinesEqual(a.machine, b.machine)) return false;
  const layoutA = reconcileLayout(a.machine, a.layout);
  const layoutB = reconcileLayout(b.machine, b.layout);
  for (const s of a.machine.states) {
    if (layoutA[s.id]?.x !== layoutB[s.id]?.x || layoutA[s.id]?.y !== layoutB[s.id]?.y) {
      return false;
    }
  }
  return true;
}

export type ImportParseResult =
  | {
      ok: true;
      envelope: MachineExportEnvelope;
      machine: TuringMachine;
      layout: Record<string, NodeLayout>;
      layoutProvided: boolean;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Strictly parses and validates a schema_version=1 JSON envelope before any state mutation.
 */
export function parseAndValidateImportJson(rawText: string): ImportParseResult {
  if (typeof rawText !== 'string') {
    return { ok: false, error: 'Please paste or load valid JSON content before importing.' };
  }

  const byteSize = new TextEncoder().encode(rawText).length;
  if (byteSize > MAX_IMPORT_JSON_BYTES) {
    return {
      ok: false,
      error: `Import payload is too large (${byteSize.toLocaleString()} bytes). Maximum permitted size is ${MAX_IMPORT_JSON_BYTES.toLocaleString()} bytes (256 KiB).`,
    };
  }

  if (!rawText.trim()) {
    return { ok: false, error: 'Please paste or load valid JSON content before importing.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `JSON Parse Error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const protoIssue = containsForbiddenKeys(parsed);
  if (protoIssue) {
    return { ok: false, error: protoIssue };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: 'Invalid JSON root: expected a JSON object containing "schema_version" and "machine".',
    };
  }

  const extraEnvelopeKey = findUnexpectedKey(parsed, ALLOWED_ENVELOPE_KEYS);
  if (extraEnvelopeKey) {
    return {
      ok: false,
      error: `Unexpected top-level field "${extraEnvelopeKey}". Only "schema_version", "machine", and optional "layout" are permitted.`,
    };
  }

  if (typeof parsed.schema_version !== 'number' || !Number.isInteger(parsed.schema_version) || parsed.schema_version !== 1) {
    return {
      ok: false,
      error: `Unsupported schema_version "${String(parsed.schema_version)}". Only integer schema_version 1 is supported.`,
    };
  }

  if (!isPlainObject(parsed.machine)) {
    return { ok: false, error: 'Invalid JSON: missing or invalid "machine" object.' };
  }

  const rawMachine = parsed.machine;
  const extraMachineKey = findUnexpectedKey(rawMachine, ALLOWED_MACHINE_KEYS);
  if (extraMachineKey) {
    return {
      ok: false,
      error: `Unexpected field "${extraMachineKey}" in "machine" object.`,
    };
  }

  for (const requiredKey of ALLOWED_MACHINE_KEYS) {
    if (!(requiredKey in rawMachine)) {
      return {
        ok: false,
        error: `Missing required machine field "${requiredKey}".`,
      };
    }
  }

  if (!Array.isArray(rawMachine.states)) {
    return { ok: false, error: 'Invalid machine field "states": expected an array.' };
  }
  const cleanStates: State[] = [];
  for (let i = 0; i < rawMachine.states.length; i++) {
    const rawState = rawMachine.states[i];
    if (!isPlainObject(rawState)) {
      return { ok: false, error: `Invalid state at index ${i}: expected an object with "id" and "name".` };
    }
    const extraStateKey = findUnexpectedKey(rawState, ALLOWED_STATE_KEYS);
    if (extraStateKey) {
      return { ok: false, error: `Unexpected field "${extraStateKey}" on state at index ${i}.` };
    }
    if (typeof rawState.id !== 'string' || typeof rawState.name !== 'string') {
      return { ok: false, error: `State at index ${i} must have string "id" and "name" fields.` };
    }
    cleanStates.push({ id: rawState.id, name: rawState.name });
  }

  if (!Array.isArray(rawMachine.input_alphabet) || !rawMachine.input_alphabet.every((s) => typeof s === 'string')) {
    return { ok: false, error: 'Invalid machine field "input_alphabet": expected an array of strings.' };
  }
  if (!Array.isArray(rawMachine.tape_alphabet) || !rawMachine.tape_alphabet.every((s) => typeof s === 'string')) {
    return { ok: false, error: 'Invalid machine field "tape_alphabet": expected an array of strings.' };
  }
  if (typeof rawMachine.blank_symbol !== 'string') {
    return { ok: false, error: 'Invalid machine field "blank_symbol": expected a string.' };
  }
  if (typeof rawMachine.start_state !== 'string') {
    return { ok: false, error: 'Invalid machine field "start_state": expected a string.' };
  }
  if (!Array.isArray(rawMachine.final_states) || !rawMachine.final_states.every((s) => typeof s === 'string')) {
    return { ok: false, error: 'Invalid machine field "final_states": expected an array of strings.' };
  }
  if (!Array.isArray(rawMachine.transitions)) {
    return { ok: false, error: 'Invalid machine field "transitions": expected an array.' };
  }

  const cleanTransitions: Transition[] = [];
  for (let i = 0; i < rawMachine.transitions.length; i++) {
    const rawRule = rawMachine.transitions[i];
    if (!isPlainObject(rawRule)) {
      return { ok: false, error: `Invalid transition at index ${i}: expected an object.` };
    }
    const extraRuleKey = findUnexpectedKey(rawRule, ALLOWED_TRANSITION_KEYS);
    if (extraRuleKey) {
      return { ok: false, error: `Unexpected field "${extraRuleKey}" on transition at index ${i}.` };
    }
    if (
      typeof rawRule.from_state !== 'string' ||
      typeof rawRule.read !== 'string' ||
      typeof rawRule.to_state !== 'string' ||
      typeof rawRule.write !== 'string' ||
      (rawRule.move !== 'L' && rawRule.move !== 'R')
    ) {
      return {
        ok: false,
        error: `Transition at index ${i} must have string from_state, read, to_state, write, and move ("L" or "R").`,
      };
    }
    cleanTransitions.push({
      from_state: rawRule.from_state,
      read: rawRule.read,
      to_state: rawRule.to_state,
      write: rawRule.write,
      move: rawRule.move,
    });
  }

  const cleanMachine: TuringMachine = {
    states: cleanStates,
    input_alphabet: [...rawMachine.input_alphabet],
    tape_alphabet: [...rawMachine.tape_alphabet],
    blank_symbol: rawMachine.blank_symbol,
    start_state: rawMachine.start_state,
    final_states: [...rawMachine.final_states],
    transitions: cleanTransitions,
  };

  const issues = validateMachineSemantics(cleanMachine);
  const firstError = issues.find((issue) => issue.type === 'error');
  if (firstError) {
    return { ok: false, error: `Machine validation failed: ${firstError.message}` };
  }

  const stateIdSet = new Set(cleanMachine.states.map((s) => s.id));
  let finalLayout: Record<string, NodeLayout>;
  let layoutProvided = false;

  if (parsed.layout === undefined || parsed.layout === null) {
    finalLayout = generateAutoLayout(cleanMachine.states, cleanMachine.transitions, cleanMachine.start_state);
  } else {
    if (!isPlainObject(parsed.layout)) {
      return { ok: false, error: 'Layout must be an object keyed by state ID (or null/omitted).' };
    }
    layoutProvided = true;
    const providedLayout: Record<string, NodeLayout> = {};
    for (const stateId of Object.keys(parsed.layout)) {
      if (!stateIdSet.has(stateId)) {
        return {
          ok: false,
          error: `Dangling layout entry: State "${stateId}" does not exist in machine states.`,
        };
      }
      const coord = parsed.layout[stateId];
      if (!isPlainObject(coord)) {
        return {
          ok: false,
          error: `Layout for state "${stateId}" must be an object with finite numeric x and y coordinates.`,
        };
      }
      const extraCoordKey = findUnexpectedKey(coord, ALLOWED_LAYOUT_COORD_KEYS);
      if (extraCoordKey) {
        return {
          ok: false,
          error: `Unexpected field "${extraCoordKey}" in layout for state "${stateId}".`,
        };
      }
      if (
        typeof coord.x !== 'number' ||
        typeof coord.y !== 'number' ||
        !Number.isFinite(coord.x) ||
        !Number.isFinite(coord.y)
      ) {
        return {
          ok: false,
          error: `Layout for state "${stateId}" requires finite numeric x and y coordinates.`,
        };
      }
      providedLayout[stateId] = { x: coord.x, y: coord.y };
    }
    finalLayout = reconcileLayout(cleanMachine, providedLayout);
  }

  return {
    ok: true,
    envelope: {
      schema_version: 1,
      machine: cleanMachine,
      layout: finalLayout,
    },
    machine: cleanMachine,
    layout: finalLayout,
    layoutProvided,
  };
}
