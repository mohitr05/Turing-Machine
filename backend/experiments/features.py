"""Experiment feature utilities delegating to the authoritative `backend.app.features`.

Preserves experiment-facing helper signatures (`extract_feature_vector`,
`observe_prefix_and_extract`, `extract_prefix_features_from_trace`) and strict
anti-leakage guards while ensuring 100% feature parity with runtime inference.
"""

from __future__ import annotations

from typing import Any

from backend.app.features import (
    ALL_FEATURE_NAMES,
    PREFIX_FEATURE_NAMES,
    STATIC_FEATURE_NAMES,
    extract_features as _app_extract_features,
    extract_prefix_features as _app_extract_prefix_features,
    extract_static_features,
    is_final_state_reachable,
)
from backend.app.schemas import State, TraceEvent, TuringMachine
from backend.app.simulator import simulate

PREFIX_STEP_LIMIT = 10

STATIC_FEATURE_COLUMNS: tuple[str, ...] = tuple(STATIC_FEATURE_NAMES)
PREFIX_FEATURE_COLUMNS: tuple[str, ...] = tuple(PREFIX_FEATURE_NAMES)
ALL_FEATURE_COLUMNS: tuple[str, ...] = tuple(ALL_FEATURE_NAMES)

FORBIDDEN_LEAKAGE_KEYS: frozenset[str] = frozenset(
    {
        "executed_steps",
        "halt_step",
        "stop_reason",
        "halt_by_50",
        "halt_by_200",
        "halt_by_1000",
        "machine_id",
        "family",
        "lineage_id",
        "seed",
    }
)


def extract_prefix_features_from_trace(
    start_state: str, trace: list[TraceEvent]
) -> dict[str, float]:
    """Compute the 5 ordered prefix features from at most 10 TraceEvents."""
    if len(trace) > PREFIX_STEP_LIMIT:
        raise ValueError(
            f"Anti-leakage violation: trace length {len(trace)} exceeds PREFIX_STEP_LIMIT={PREFIX_STEP_LIMIT}"
        )
    for ev in trace:
        if ev.step > PREFIX_STEP_LIMIT:
            raise ValueError(
                f"Anti-leakage violation: trace event at step {ev.step} > {PREFIX_STEP_LIMIT}"
            )

    dummy_machine = TuringMachine(
        states=[State(id=start_state, name=start_state)],
        input_alphabet=["0"],
        tape_alphabet=["0", "□"],
        blank_symbol="□",
        start_state=start_state,
        final_states=[],
        transitions=[],
    )
    return _app_extract_prefix_features(dummy_machine, "", trace)


def extract_features(
    machine: TuringMachine,
    input_text: str,
    *,
    precomputed_trace: list[TraceEvent] | None = None,
) -> dict[str, float]:
    """Extract the 14 ordered static + 10-step prefix features.

    If `precomputed_trace` is omitted, runs `simulate(machine, input_text, step_limit=10, trace_limit=10)`.
    """
    if precomputed_trace is None:
        prefix_res = simulate(
            machine,
            input_text=input_text,
            step_limit=PREFIX_STEP_LIMIT,
            trace_limit=PREFIX_STEP_LIMIT,
        )
        trace = prefix_res.trace
    else:
        if len(precomputed_trace) > PREFIX_STEP_LIMIT:
            raise ValueError(
                f"Anti-leakage violation: trace length {len(precomputed_trace)} exceeds PREFIX_STEP_LIMIT={PREFIX_STEP_LIMIT}"
            )
        for ev in precomputed_trace:
            if ev.step > PREFIX_STEP_LIMIT:
                raise ValueError(
                    f"Anti-leakage violation: trace event at step {ev.step} > {PREFIX_STEP_LIMIT}"
                )
        trace = precomputed_trace

    combined = _app_extract_features(machine, input_text, trace)
    assert tuple(combined.keys()) == ALL_FEATURE_COLUMNS
    assert not (set(combined.keys()) & FORBIDDEN_LEAKAGE_KEYS)
    return combined


def extract_feature_vector(
    machine: TuringMachine,
    input_text: str,
    *,
    precomputed_trace: list[TraceEvent] | None = None,
) -> list[float]:
    """Return the 14 features as an ordered float vector matching ALL_FEATURE_COLUMNS."""
    feat_dict = extract_features(
        machine, input_text, precomputed_trace=precomputed_trace
    )
    return [feat_dict[col] for col in ALL_FEATURE_COLUMNS]


def observe_prefix_and_extract(
    machine: TuringMachine, input_text: str
) -> dict[str, Any]:
    """Run the 10-step prefix simulation once for online inference or dataset preparation.

    Separates observed early halts (T <= 10) from runs that remain active after
    10 steps and require learned model predictions.
    """
    prefix_res = simulate(
        machine,
        input_text=input_text,
        step_limit=PREFIX_STEP_LIMIT,
        trace_limit=PREFIX_STEP_LIMIT,
    )
    features = extract_features(
        machine, input_text, precomputed_trace=prefix_res.trace
    )
    observed_early_halt = prefix_res.halted_within_limit
    return {
        "observed_early_halt": observed_early_halt,
        "prefix_steps_executed": prefix_res.steps,
        "prefix_stop_reason": prefix_res.stop_reason if observed_early_halt else None,
        "exact_early_labels": (
            {"halt_by_50": 1, "halt_by_200": 1, "halt_by_1000": 1}
            if observed_early_halt
            else None
        ),
        "features": features,
        "feature_vector": [features[col] for col in ALL_FEATURE_COLUMNS],
    }
