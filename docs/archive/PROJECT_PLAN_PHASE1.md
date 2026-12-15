# Turing Machine Simulator · Frontend and Backend Plan

## 1. Scope and technology

The first release is a standalone demo running on localhost. Build and verify the frontend and backend first, then hand the tested Python simulator, machine schema, and boundary fixtures to the ML teammate. The ML pipeline reuses that engine to generate labels and train models. Integrate the trained models and inference pipeline into the local app after the ML handoff. See the separate [Data and ML Pipeline Plan](DATA_AND_ML_PLAN.md).

**Implementation brief.** Build the working simulator from this document. Treat the machine schema, stop ordering, API field names, and sample result as contracts. If this repository already contains implementation, inspect it first and reuse compatible code. The first release is complete when the browser workflow and acceptance tests below pass. Leave model dependencies, prediction endpoints, and prediction controls to the future integration phase.

| Area | Technology | Purpose |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite | Editor, tape viewer, controls, and result panels |
| Graph editor | React Flow (`@xyflow/react`) | Draggable nodes, transition handles, zoom, and labeled edges |
| Backend | Python, FastAPI, Pydantic, Uvicorn | Machine validation, exact simulation, and trace generation |
| Storage | Versioned JSON | Browser import/export for machine definitions and diagram positions |
| Testing | pytest and Vitest | Simulator semantics, API contracts, and editor behavior |
| Local demo | FastAPI serves the built React app on `127.0.0.1` | Serve the frontend and API from the same local origin. Use browser JSON import/export for persistence. |

## 2. Planned repository

```text
Toc/
├── README.md                     # Setup, commands, demo link, and example workflow
├── PROJECT_PLAN.md
├── .gitignore                    # Local environments and builds
├── frontend/
│   ├── package.json
│   ├── package-lock.json
│   ├── index.html                # Vite entry document
│   ├── vite.config.ts            # Development proxy and Vitest configuration
│   ├── tsconfig.json
│   ├── src/
│   │   ├── main.tsx              # Mount the React app and load styles
│   │   ├── App.tsx               # Page layout and active machine/run state
│   │   ├── styles.css            # Editor, tape, and responsive layout
│   │   ├── machine.ts            # Machine types, editor validation, JSON import/export
│   │   ├── api.ts                # Simulation requests
│   │   ├── MachineEditor.tsx     # React Flow canvas and transition editing
│   │   ├── TransitionTable.tsx   # Keyboard-accessible rule editing
│   │   ├── TapePlayer.tsx        # Trace replay, tape window, head, and step controls
│   │   └── ResultsPanel.tsx      # Exact outcome and stop reason
│   └── tests/                    # Machine validation, replay, and UI interaction tests
├── backend/
│   ├── requirements.txt         # Simulator and web runtime dependencies
│   ├── requirements-dev.txt     # Testing dependencies
│   ├── app/
│   │   ├── main.py               # Routes and local build serving
│   │   ├── schemas.py            # Machine, request, trace, and result schemas
│   │   └── simulator.py          # Tape, transition lookup, stop reasons, and step count
│   └── tests/                    # Simulator and API tests
└── examples/
    ├── scan-to-blank.json
    ├── replace-symbol.json
    └── loop.json
```

During development, run Vite and FastAPI separately on localhost and proxy `/api` from Vite. For the demo, serve the built React files from FastAPI. Keep dependency versions under version control and document installation, testing, and local startup commands in the README.

**Dependency requirements.** Runtime Python dependencies are `fastapi`, `pydantic`, and `uvicorn`. Test dependencies are `pytest` and `httpx` for API tests. Frontend runtime dependencies are `react`, `react-dom`, and `@xyflow/react`. Use Vite, TypeScript, and Vitest for the build and tests, with React Testing Library and a DOM test environment for UI tests. Commit the frontend lockfile and pin compatible Python dependencies. Define `npm run dev`, `npm run build` (including type checking), and `npm test` (non-watch mode) in `frontend/package.json`.

## 3. Machine and simulation requirements

- **Machine model.** Deterministic, one tape, infinite in both directions. The input is written from cell `0` onward. All other cells are blank and the head starts at `0`, including on empty input.
- **Alphabets.** The input alphabet is a subset of the tape alphabet. The blank belongs to the tape alphabet and is reserved from input. For the first version, each symbol is one Unicode code point. Both frontend and backend should split and validate input by code point.
- **Rules.** A rule maps `(current state, read symbol)` to `(next state, write symbol, move)`. Only `L` and `R` are valid. Writing the read symbol preserves the cell. At most one rule can match a given state and symbol.
- **Execution.** Use a dictionary keyed by signed positions for nonblank tape cells and a transition lookup keyed by state and read symbol. Writing a blank removes the cell from the dictionary. Only executing a transition increments the counter.
- **Validation.** Require one existing start state. Allow zero or more final states. Reject duplicate state IDs and transition keys, unknown state references, symbols outside their alphabets, invalid moves, and outgoing rules from final states.

Check the current configuration in this order, including at step `0` and exactly at the budget boundary.

| Priority | Condition | Result | Halts within budget |
| --- | --- | --- | --- |
| 1 | Current state is final | `final_state` | Yes |
| 2 | Current state is non-final and no rule matches | `missing_transition` | Yes |
| 3 | A rule matches and the step count equals the budget | `step_limit` | No |
| 4 | A rule matches and budget remains | Execute it and repeat | Pending |

Reaching a final state ends the run immediately. If there is no matching transition, the machine halts without reaching a final state and consumes zero extra steps. The prediction target counts both outcomes as halts.

## 4. Frontend actions and requirements

| User action | Expected behavior |
| --- | --- |
| Create a machine | Start with an editable start node, alphabet controls, and an empty rule table. |
| Add, rename, drag, or delete states | Show start and final states distinctly. Use stable IDs so renaming preserves rules. Confirm deletion when it removes connected rules. |
| Draw an arrow or add a table row | Open a rule form with source, target, read, write, and Left/Right controls. Show self-loops and multiple rules between the same states. |
| Edit the graph or table | Update the same machine definition and reflect the change in both views. Use the table as a keyboard-accessible path for editing transitions. |
| Set the alphabet, input, and budget | Show actionable validation errors and block requests for invalid definitions. Support empty input and show the initial blank under the head. |
| Run or step through a machine | Highlight the current state, tape head, and last rule. Show numbered cells around the head. Provide play, pause, forward, backward, and reset. |
| Inspect the exact result | Show the stop reason and step count. Invalidate an old trace and discard a late response when the machine, input, or budget changes. |
| Load, import, or export | Offer scan-to-blank, symbol-replacement, and looping examples. Import/export versioned JSON and restore node positions. Keep the current editor contents if import validation fails. |

Use a JSON export envelope with `schema_version`, `machine`, and optional `layout` keyed by state ID. Keep layout out of simulator requests and ML features.

- Keep one machine definition as the source of truth. Derive canvas nodes and edges from it and keep layout separately. Group rules sharing the same source and target on one readable edge. Give every rule a table row so self-loops and parallel rules can be edited individually. Ask the user to reassign the start state before deleting it. When marking a state final, show any outgoing rules that need to be removed before applying the change.
- Playback is client-side over the returned trace. Cursor `0` shows the initial state; cursor `n` shows the configuration after `n` transitions. Reversing an event restores the previous tape symbol, head, and state. Pause at the last event and show the stop reason there. Reset returns to cursor `0`. A zero-event result still displays the initial tape and result.
- Show labeled inputs, visible keyboard focus, readable validation messages, and accessible names for playback buttons. The transition table must support creating, editing, and deleting rules without dragging. On a narrow screen, stack the canvas, table, and playback panels and allow the tape window to scroll.

## 5. API contract

The `machine` payload includes `states`, `input_alphabet`, `tape_alphabet`, `blank_symbol`, `start_state`, `final_states`, and `transitions`. Each transition includes `from_state`, `read`, `to_state`, `write`, and `move`. The simulation endpoint accepts `machine`, `input`, and `step_limit`.

| Endpoint | Contract |
| --- | --- |
| `POST /api/simulate` | Accept a budget from 0 to 1,000. Return `halted_within_limit`, `stop_reason`, `steps`, the initial configuration, and one event per executed transition. Each event identifies the rule, head position before and after, previous and written symbol, and resulting state. |
| `GET /api/health` | Report service readiness for the local deployment. |

Keep the Python simulation function independent of HTTP so the ML teammate can use it for batch generation. Give it an optional trace limit so it can record only an initial prefix or skip trace capture entirely. The HTTP route records the full bounded playback trace. Use compact events so replay can reverse a write without rerunning the simulator. On invalid input return field-level errors. Enforce server-side limits on states, transitions, input length, request size, and step count. Confirm numeric size limits during the local demo.

### Exact wire format and shared Python entry point

- `states` is an array of `{ "id": string, "name": string }`. Use stable nonempty IDs and nonempty display names. `start_state`, `final_states`, `from_state`, and `to_state` refer to IDs. Reject duplicate IDs and duplicate alphabet entries. `final_states` is an array of unique IDs. Symbols are single Unicode scalar values. Use Python code-point iteration and JavaScript `Array.from`, and reject unpaired surrogates consistently. Preserve exact symbol values and input text, including spaces, rather than trimming them.
- `input` is a string. `step_limit` is a strict integer in `0..1000`, including zero. The import envelope uses integer `schema_version: 1` and optional `layout` entries of `{ "x": number, "y": number }` with finite coordinates. Reject unknown versions and dangling layout IDs. Layout-free imports get default node positions.
- In `backend/app/simulator.py`, expose `simulate(machine, input_text, step_limit, *, trace_limit=None)`. Pass a validated machine. `trace_limit=None` captures all executed events, `0` captures none, and a positive integer captures at most that many initial events. Trace capture has no effect on the simulation budget or stop reason. For example, a budget of `1000` and trace limit of `10` yields the result at budget `1000` with at most ten recorded events.
- Start with size limits of 64 states, 32 tape symbols, 1,024 rules, 512 input code points, and 256 KiB per JSON request. Cap body size before parsing. Use HTTP `413` for oversized bodies and `422` with field locations for invalid payloads. `GET /api/health` returns `{ "status": "ok" }` when the service is ready.

Example `POST /api/simulate` request. The machine takes one step, lands on a blank, and halts without reaching a final state.

```json
{
  "machine": {
    "states": [{"id": "q0", "name": "Start"}],
    "input_alphabet": ["1"],
    "tape_alphabet": ["1", "□"],
    "blank_symbol": "□",
    "start_state": "q0",
    "final_states": [],
    "transitions": [{"from_state": "q0", "read": "1", "to_state": "q0", "write": "1", "move": "R"}]
  },
  "input": "1",
  "step_limit": 1
}
```

Expected response. `initial.cells` contains only nonblank cells. The event's `transition_index` is the zero-based index in the submitted rule list, and `step` is one-based.

```json
{
  "halted_within_limit": true,
  "stop_reason": "missing_transition",
  "steps": 1,
  "initial": {"state": "q0", "head": 0, "cells": [{"position": 0, "symbol": "1"}]},
  "trace": [{"step": 1, "transition_index": 0, "state_before": "q0", "state_after": "q0", "head_before": 0, "head_after": 1, "symbol_before": "1", "symbol_after": "1"}]
}
```

## 6. Future ML integration

Hand the tested Python engine, machine schema, and boundary fixtures to the ML teammate. The ML pipeline imports the engine directly to generate the dataset. The standalone local demo uses that same engine through the simulation API.

After the ML teammate delivers the versioned models, callable inference code, dependency versions, and parity fixtures, add `POST /api/predict` and a prediction panel in a separate integration phase. Reuse the machine, input, and budget fields. Show model predictions, observed early halts, and exact simulation outcomes as distinct results. Check API scores against the offline fixtures before enabling prediction in the local build. Keep exact simulation available when the model is unavailable.

## 7. Build order and ownership

| Implementation order | Actions | Exit check |
| --- | --- | --- |
| Engine and fixtures | Implement and test the schema and engine. Prepare the React shell and initial canvas using the same fixtures. | The engine passes the class-rule and budget-boundary tests. |
| Editor and API | Build graph and table editing, request validation, and `/api/simulate`. Create example machines. | A machine drawn in the browser runs through the API. |
| Playback and files | Finish tape playback and JSON import/export. | A machine can be exported, reloaded, run, and replayed. |
| Release checks | Build and serve the frontend with the API, test error cases and keyboard interactions, then verify the local deployment. | The standalone release passes the acceptance checklist. |

Assign frontend and backend owners. Run `python -m pytest backend/tests` from the repository root. In `frontend/`, run `npm ci`, `npm test`, and `npm run build`. For development, use `npm run dev` and start Uvicorn with `--reload`. For the built demo, run `python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000` from the repository root, then open `http://127.0.0.1:8000`. Register API routes before serving frontend files so static handling preserves API errors.

## 8. Verification and delivery checklist

- [ ] Engine tests cover empty input, moving left from cell 0, rewriting and erasing cells, immediate final-state and missing-rule halts, looping until the budget, and both kinds of halt exactly at the budget.
- [ ] Validation tests cover duplicate rules, bad symbols and moves, outgoing rules on final states, invalid JSON imports, and oversized requests.
- [ ] Frontend checks cover synchronized graph/table edits, self-loops, forward and backward trace replay, JSON round-tripping, and clearing stale results after edits.
- [ ] The localhost smoke test creates a machine from scratch and replays the exact outcome. A looping example displays **Has not halted within the step limit**.
- [ ] The local simulator starts and runs with only its web and simulation dependencies installed.
- [ ] Deliver the localhost address, repository, machine examples, and setup and deployment instructions.

Direct simulation decides whether the machine halts within a finite budget. A machine still active at the limit may halt later. The general halting problem remains undecidable.

