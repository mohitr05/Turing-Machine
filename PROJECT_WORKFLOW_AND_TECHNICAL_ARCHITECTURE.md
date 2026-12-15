# TURING MACHINE SIMULATOR & BOUNDED HALTING PREDICTOR
## Complete End-to-End System Workflow, Technical Architecture & Engine Specification

---

# 1. Executive Summary & System Architecture

This project is a high-precision, industry-grade implementation of a **Deterministic Turing Machine (DTM) Simulator and Bounded Halting Predictor**. It bridges formal automata theory with modern web architecture and machine learning.

The system is decoupled into two primary tiers located inside the authoritative project root (`TuringMachine/`):
1. **Client Tier (Frontend)**: An interactive Single-Page Application (SPA) built with **React 18**, **TypeScript**, and **@xyflow/react** (React Flow v12). It provides graphical automata diagramming, tabular transition authoring, tape playback animation, and machine learning visualization.
2. **Server Tier (Backend)**: An asynchronous ASGI service built with **Python 3.13**, **FastAPI**, and **Uvicorn**. It features a framework-independent, stateless deterministic simulation engine using a sparse bidirectional tape and a multi-budget machine learning prediction pipeline based on **Scikit-Learn**.

```
┌────────────────────────────────────────────────────────────────────────┐
│                   CLIENT TIER (React 18 + TypeScript)                  │
│  - User defines M = ⟨Q, Σ, Γ, δ, q0, □, F⟩ & tape input string w       │
│  - Client-side semantic validation (validateMachineSemantics in tape.ts)│
│  - Interactive Graph Canvas (@xyflow/react)                            │
│  - Live tape playback with chronological backward/forward scrubbing   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP POST /api/simulate (or /predict)
                                    │ JSON payload (< 256 KiB)
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                    API TIER (FastAPI / Uvicorn ASGI)                   │
│  1. ContentSizeLimitMiddleware: Rejects bodies > 256 KiB (HTTP 413)    │
│  2. Pydantic v2 Models: Strict 7-tuple validation (schemas.py)         │
│     - State ID uniqueness, Σ ⊂ Γ, □ ∉ Σ, δ determinism, F has no out   │
└───────────────────┬────────────────────────────────┬───────────────────┘
                    │                                │
    Simulation Route│                                │ Prediction Route
    (/api/simulate) │                                │ (/api/predict)
                    ▼                                ▼
┌──────────────────────────────────────┐  ┌──────────────────────────────┐
│       CORE ENGINE (simulator.py)     │  │     ML PIPELINE (Phase 2)    │
│  - Bidirectional tape: dict[int, str]│  │  1. 10-step Prefix Run       │
│  - O(1) Pre-indexed lookup table     │  │     (If halts early: OBSERVED)│
│  - Four-check Priority Loop:         │  │  2. If still active:         │
│     [1] Final State? -> ACCEPT       │  │     - Feature Extraction     │
│     [2] No transition? -> REJECT     │  │       (Graph topology +      │
│     [3] Step limit? -> SAFETY HALT   │  │        Prefix trace metrics) │
│     [4] Write, Move, Shift, Log      │  │  3. Model Inferences         │
└───────────────────┬──────────────────┘  │     Random Forests:          │
                    │                     │     50, 200, 1000 budgets    │
                    │ Returns:            │  4. Monotonicity Constraint  │
                    │ - stop_reason       │     P(50) <= P(200) <= P(1k) │
                    │ - steps executed    └──────────────┬───────────────┘
                    │ - initial snapshot                 │
                    │ - full trace[] array               │ Returns:
                    │                                    │ MultiBudgetPrediction
                    ▼                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│              FRONTEND PLAYBACK ENGINE (App.tsx & TapePlayer.tsx)       │
│  - reconstructTapeAtStep(): Chronological tape state reconstruction    │
│  - Animated playback loop (0.5x to 10x speeds via setInterval)         │
│  - UI synchronizers: head pointer, active state aura, explain banner   │
└────────────────────────────────────────────────────────────────────────┘
```

---

# 2. Mathematical Formalism (Theory of Computation)

### 2.1 The 7-Tuple Definition
Formally, a Deterministic Turing Machine (DTM) is defined as a 7-tuple:
$$M = (Q, \Sigma, \Gamma, \delta, q_0, \sqcup, F)$$

* **$Q$**: A finite, non-empty set of discrete states ($1 \le |Q| \le 64$).
* **$\Sigma$**: The input alphabet of discrete symbols permitted in the input string, excluding the blank symbol ($\sqcup \notin \Sigma$).
* **$\Gamma$**: The tape alphabet of symbols that may appear on the tape, where $\Sigma \subset \Gamma$ and $\sqcup \in \Gamma$.
* **$\delta$**: The deterministic transition function:
  $$\delta: (Q \setminus F) \times \Gamma \longrightarrow Q \times \Gamma \times \{L, R\}$$
* **$q_0$**: The initial start state ($q_0 \in Q$).
* **$\sqcup$**: The designated blank symbol representing an unwritten cell.
* **$F$**: The set of accepting or terminal final states ($F \subseteq Q$). States in $F$ have no outgoing transitions.

### 2.2 Instantaneous Description (ID) & Transitions
An Instantaneous Description at discrete step $t$ represents the global configuration of the machine:
$$C_t = (q_t, H_t, T_t)$$
* **$q_t \in Q$**: The current machine state.
* **$H_t \in \mathbb{Z}$**: The head coordinate, an unbounded signed integer ($-\infty < H_t < +\infty$).
* **$T_t: \mathbb{Z} \to \Gamma$**: The tape content function mapping signed positions to alphabet symbols.

When transition $\delta(q_t, \sigma) = (q_{\text{next}}, \sigma_{\text{write}}, D)$ executes:
1. **Read**: $\sigma = T_t(H_t)$
2. **Write**: $T_{t+1}(H_t) = \sigma_{\text{write}}$, and $\forall i \neq H_t: T_{t+1}(i) = T_t(i)$
3. **Move**: $H_{t+1} = H_t + 1$ (if $D = 'R'$) or $H_{t+1} = H_t - 1$ (if $D = 'L'$)
4. **State Shift**: $q_{t+1} = q_{\text{next}}$

### 2.3 Terminal Halting Classifications
The execution halts under three mutually exclusive conditions:
1. **Acceptance (`final_state`)**: $q_t \in F$. The machine halts and accepts the input word $w \in L(M)$.
2. **Rejection (`missing_transition`)**: $\delta(q_t, T_t(H_t))$ is undefined. The computation terminates abnormally; the input word is rejected ($w \notin L(M)$).
3. **Budget Exhaustion (`step_limit`)**: The number of executed transitions reaches the safety limit $B$. This indicates an inconclusive computation bound, not mathematical non-termination.

---

# 3. Client-Side Architecture (Frontend)

### 3.1 Component Hierarchy
* **`App.tsx`**: Central orchestrator managing active machine state, node layout coordinates, simulation request deduplication, and playback timer ticks.
* **`MachineEditor.tsx`**: Interactive graph canvas powered by React Flow. Manages node drag events, state creation, connection drafting, and auto-layout.
* **`StateNode.tsx`**: Custom circular node renderer implementing formal automata visual conventions:
  - **`START →`** arrow badge entering $q_0$ from the left.
  - **Double concentric rings** denoting accepting final states ($F$).
  - **Active pulse aura** glowing amber during simulation playback.
  - Floating action bar for setting start state, toggling final state, renaming, and deleting.
* **`MachineConfigurationPanel.tsx`**: Centralized Custom TM Builder panel providing controls for States ($Q$), Input Alphabet ($\Sigma$), Tape Alphabet ($\Gamma$), Blank Symbol ($\sqcup$), Tape Input String ($w$), and Step Limit presets ($[50, 200, 1000]$).
* **`TransitionTable.tsx`**: Deterministic rules matrix supporting inline updates, tape alphabet symbol selectors, and instant duplicate conflict detection.
* **`TapePlayer.tsx`**: High-performance tape visualization rendering discrete signed cells with centered head tracking and replay speed controls ($0.5\times$ to $10\times$).
* **`PredictorPage.tsx`**: ML inference interface evaluating bounded-halting predictions across budgets 50, 200, and 1,000 steps with side-by-side ground-truth comparison.

### 3.2 Pre-Flight Validation (`validateMachineSemantics`)
Located in `frontend/src/utils/tape.ts`, this function replicates backend Pydantic validation on every keystroke:
* Validates $1 \le |Q| \le 64$ and verifies ID uniqueness.
* Asserts $\Sigma \subset \Gamma$ and ensures $\sqcup \in \Gamma \setminus \Sigma$.
* Scans all transitions for duplicate `(from_state, read)` keys to enforce determinism.
* Confirms all input characters $w[i] \in \Sigma$.

### 3.3 Zero-Lag Playback Engine (`reconstructTapeAtStep`)
When a simulation finishes, the backend returns the initial tape configuration and an array of $N$ `TraceEvent` objects.
During playback, the frontend does **not** make additional server requests. Instead, `reconstructTapeAtStep(initial, trace, step, blank)` applies the trace mutations up to the target step in $O(\text{step})$ time. This enables instant seeking, scrubbing, and reverse execution.

---

# 4. Backend Server Tier & Request Ingestion

### 4.1 Networking & Security Middleware (`main.py`)
FastAPI runs on Uvicorn ASGI server on port `8000`. Requests pass through custom middleware:
* **`ContentSizeLimitMiddleware`**: Intercepts HTTP request streams and enforces a strict ceiling of **256 KiB (262,144 bytes)**. Requests exceeding this limit receive **HTTP 413 (Content Too Large)** before parsing, protecting against Denial-of-Service attacks.
* **`CORSMiddleware`**: Configured to handle browser preflight `OPTIONS` requests and allow cross-origin requests.
* **Static File Mount**: Serves the compiled production frontend (`frontend/dist`) directly from the root URL `/`.

### 4.2 Endpoint Contracts
1. **`GET /api/health`**: Readiness probe returning `{"status": "ok"}`.
2. **`POST /api/simulate`**: Accepts `SimulationRequest`, executes deterministic simulation, and returns `SimulationResponse` (HTTP 200) or validation error (HTTP 422).
3. **`POST /api/predict`**: Accepts `PredictionRequest`, evaluates the machine across bounded budgets (50, 200, 1000), and returns `MultiBudgetPrediction`.

---

# 5. Core Engine Specification (`simulator.py`)

The simulator is a pure Python, stateless, framework-independent module designed for both online interactive requests and high-throughput offline batch processing.

### 5.1 Sparse Tape Hash Map: $T: \mathbb{Z} \to \Gamma$
* **Memory Problem with Arrays**: An unbounded bidirectional tape cannot be represented efficiently with a fixed array without shifting indices and allocating memory for blank cells.
* **Sparse Implementation**:
  ```python
  tape: dict[int, str] = {}
  for pos, char in enumerate(input_text):
      if char != machine.blank_symbol:
          tape[pos] = char
  ```
  - **Read Operation**: `tape.get(head, machine.blank_symbol)` runs in $O(1)$ amortized time.
  - **Write Operation**: If writing a non-blank symbol, `tape[head] = symbol`. If writing $\sqcup$, the key is popped from the dictionary (`tape.pop(head, None)`), maintaining minimal memory usage.
  - **Head Movement**: A signed integer `head: int` advances without bounds ($-\infty < H < +\infty$).

### 5.2 Constant-Time Rule Pre-Indexing
To avoid an $O(T)$ linear scan through the transition list on every step, transitions are indexed upfront into a dictionary:
```python
lookup = {
    (t.from_state, t.read): (idx, t)
    for idx, t in enumerate(machine.transitions)
}
```
Querying whether an applicable rule exists is reduced to an **$O(1)$ hash table lookup**.

### 5.3 The 4-Priority Core Loop
Execution proceeds through a `while True:` loop. The order of checks is mathematically significant:

```python
while True:
    current_symbol = tape.get(head, machine.blank_symbol)

    # CHECK 1: Acceptance Halt (Terminal State)
    if current_state in final_states_set:
        return SimulationResponse(
            halted_within_limit=True,
            stop_reason="final_state",
            steps=steps,
            initial=initial_config,
            trace=trace,
        )

    # CHECK 2: Rejection Halt (Missing Rule)
    if (current_state, current_symbol) not in lookup:
        return SimulationResponse(
            halted_within_limit=True,
            stop_reason="missing_transition",
            steps=steps,
            initial=initial_config,
            trace=trace,
        )

    # CHECK 3: Safety Ceiling Halt (Step Limit)
    if steps == step_limit:
        return SimulationResponse(
            halted_within_limit=False,
            stop_reason="step_limit",
            steps=steps,
            initial=initial_config,
            trace=trace,
        )

    # CHECK 4: Transition Application
    rule_idx, rule = lookup[(current_state, current_symbol)]
    
    if rule.write == machine.blank_symbol:
        tape.pop(head, None)
    else:
        tape[head] = rule.write

    new_head = head + 1 if rule.move == "R" else head - 1

    if trace_limit is None or len(trace) < trace_limit:
        trace.append(TraceEvent(
            step=steps + 1,
            transition_index=rule_idx,
            state_before=current_state,
            state_after=rule.to_state,
            head_before=head,
            head_after=new_head,
            symbol_before=current_symbol,
            symbol_after=rule.write,
        ))

    head = new_head
    current_state = rule.to_state
    steps += 1
```

---

# 6. Machine Learning Bounded-Halting Pipeline

### 6.1 Bounded Halting Problem vs. General Halting
While Alan Turing proved in 1936 that the **General Halting Problem** is undecidable, the **Bounded Halting Problem** asks:
$$\text{Does } M \text{ halt on } w \text{ in at most } B \text{ steps? } (B \in \{50, 200, 1000\})$$
Because $B$ is finite, this problem is strictly decidable. The pipeline uses a hybrid architecture combining prefix trace observation with learned feature classification.

### 6.2 Hybrid Inference Flow
1. **10-Step Prefix Observation**:
   The engine runs the ground truth simulator for $B_{\text{prefix}} = 10$ steps:
   - If the machine halts in $\le 10$ steps, the engine bypasses machine learning and returns `source: "observed"` with 100% ground-truth certainty.
2. **Feature Extraction (`features.py`)**:
   If the machine is still running after 10 steps, a 14-dimensional feature vector is extracted:
   * **Static Graph Features**:
     - `state_count`: $|Q|$
     - `tape_alphabet_size`: $|\Gamma|$
     - `rule_density`: $\frac{|\delta|}{(|Q| - |F|) \cdot |\Gamma|}$
     - `final_reachable`: Breadth-First Search (BFS) reachability flag ($1.0$ if a path exists from $q_0$ to any $q_f \in F$, else $0.0$).
     - `self_loop_fraction`: Ratio of self-transitions ($q \to q$).
     - `left_move_fraction` & `right_move_fraction`.
     - `input_length` & `input_symbol_diversity`.
   * **Dynamic Prefix Features** (from the 10 executed steps):
     - `prefix_states_visited`: Number of distinct states reached in 10 steps.
     - `prefix_head_displacement`: $|H_{10} - H_0|$.
     - `prefix_tape_span`: $\max(H) - \min(H) + 1$.
     - `prefix_symbol_changes`: Count of tape cell mutations.
     - `prefix_rule_repeats`: $\text{len}(\text{trace}) - |\text{unique rules}|$.
3. **Random Forest Inference**:
   Queries pre-trained models (`halt_by_50.joblib`, `halt_by_200.joblib`, `halt_by_1000.joblib`):
   $$\text{prob} = P(\text{halts} \le B) \in [0.0, 1.0]$$
4. **Monotonicity Enforcement**:
   Enforces the mathematical invariant that halting probability must be non-decreasing with larger step budgets:
   $$P(\text{halt} \le 50) \le P(\text{halt} \le 200) \le P(\text{halt} \le 1000)$$

---

# 7. Classical Predefined Machines (Complete Reference)

The library includes 9 canonical Turing machines demonstrating foundational computation concepts:

### Machine 1: Scan to Blank
* **File ID**: `scan-to-blank`
* **Theory Goal**: Linear search on an unbounded right boundary.
* **Tuple**: $Q = \{q_{\text{scan}}, q_{\text{halt}}\}$, $q_0 = q_{\text{scan}}$, $F = \{q_{\text{halt}}\}$, $\Sigma = \{0, 1\}$, $\Gamma = \{0, 1, \sqcup\}$.
* **Rules**:
  1. $\delta(q_{\text{scan}}, 0) \to (q_{\text{scan}}, 0, R)$
  2. $\delta(q_{\text{scan}}, 1) \to (q_{\text{scan}}, 1, R)$
  3. $\delta(q_{\text{scan}}, \sqcup) \to (q_{\text{halt}}, \sqcup, R)$
* **Trace on `"101"`**: Moves right across `1`, `0`, `1`, detects $\sqcup$ at cell 3, enters $q_{\text{halt}}$ (**ACCEPTED** in 4 steps).

### Machine 2: Replace Symbol ($0 \to 1$)
* **File ID**: `replace-symbol`
* **Theory Goal**: In-place tape data transformation without altering tape length.
* **Tuple**: $Q = \{q_{\text{replace}}, q_{\text{done}}\}$, $q_0 = q_{\text{replace}}$, $F = \{q_{\text{done}}\}$.
* **Rules**: Overwrites every `'0'` with `'1'`, preserves `'1'`, halts upon encountering $\sqcup$ (**ACCEPTED**).

### Machine 3: Ping-Pong Looping Machine
* **File ID**: `loop-ping-pong`
* **Theory Goal**: Infinite periodic cycle demonstrating safety step limit handling ($F = \emptyset$).
* **Rules**: Toggles cell 0 between `0` and `1` while bouncing between cell 0 and cell 1 indefinitely.
* **Result**: Halts with `stop_reason = "step_limit"` (**SAFETY LIMIT REACHED**).

### Machine 4: Binary Incrementer (+1)
* **File ID**: `binary-incrementer`
* **Theory Goal**: Binary arithmetic and leftward ripple-carry propagation.
* **Tuple**: $Q = \{q_{\text{scan\_end}}, q_{\text{carry}}, q_{\text{halt}}\}$, $q_0 = q_{\text{scan\_end}}$, $F = \{q_{\text{halt}}\}$.
* **Execution on `"1011"` ($11_{10}$)**:
  - Scans to right boundary.
  - Ripples carry left: flips `1` to `0`, carries left; converts `0` to `1` and halts.
  - Final Tape: `"1100"` ($12_{10}$) (**ACCEPTED** in 8 steps).

### Machine 5: Find Substring "101"
* **File ID**: `contains-101`
* **Theory Goal**: Regular language pattern matching ($L = \Sigma^* 101 \Sigma^*$).
* **States**: `scan` $\to$ `seen1` $\to$ `seen10` $\to$ `found` ($\in F$).
* **Result**: Accepts `"001011"` in state `found`; rejects `"1001"` on `missing_transition`.

### Machine 6: Check Pattern $1^m 0^n$
* **File ID**: `ones-then-zeros`
* **Theory Goal**: Language recognition verifying all `1`s precede all `0`s.
* **Result**: Accepts `"11100"`; rejects `"101"` because reading `'1'` in state `zeros` has no transition defined.

### Machine 7: Equal Ones and Zeros ($1^m 0^m$)
* **File ID**: `equal-ones-and-zeros`
* **Theory Goal**: Demonstrates recognizing context-free languages that finite automata cannot recognize ($L = \{1^m 0^m \mid m \ge 0\}$).
* **Algorithm**: Two-way crossing-off algorithm. Crosses off leftmost `1` with `X`, scans right to cross off matching `0` with `Y`, rewinds left, and repeats.
* **Result**: Accepts `"1100"`; rejects `"11100"`.

### Machine 8: Unary Addition ($A + B$)
* **File ID**: `unary-addition`
* **Theory Goal**: Arithmetic concatenation over unary numbers ($4 + 5 = 9$).
* **Input**: `"1111+11111"` $\to$ Replaces `+` with `1`, erases the rightmost `1` on the tape, and rewinds.
* **Final Tape**: `"111111111"` (9 ones) in state `done` (**ACCEPTED**).

### Machine 9: Signed Unary Subtraction ($A - B$)
* **File ID**: `unary-subtraction`
* **Theory Goal**: Cross-off subtraction with signed output handling ($4 - 5 = -1$).
* **Input**: `"1111-11111"` $\to$ Crosses off matching pairs. Detects underflow, writes `-`, and halts.
* **Final Tape**: `"-1"` (**ACCEPTED**).

---

# 8. Complexity & Performance Analysis

| Operation | Implementation | Time Complexity | Space Complexity |
| :--- | :--- | :--- | :--- |
| **Tape Cell Read** | `tape.get(head, blank)` | $O(1)$ amortized | $O(1)$ |
| **Tape Cell Write** | `tape[head] = val` / `pop()` | $O(1)$ amortized | $O(1)$ |
| **Rule Lookup** | `lookup[(state, sym)]` | $O(1)$ | $O(1)$ |
| **Single Transition** | Read + Check + Write + Move | $O(1)$ | $O(1)$ per trace event |
| **Full Simulation** | While loop of $S$ steps | $O(S)$ | $O(U + S)$ where $U$ = touched cells |
| **Graph Reachability**| BFS on state graph | $O(|Q| + |\delta|)$ | $O(|Q|)$ |
| **ML Inference** | Random Forest `predict_proba` | $O(\text{n\_trees} \times \text{depth})$ | $O(1)$ |

---

# 9. Faculty Demonstration & Defense Walkthrough

### 1. Launching the System
1. Double-click `start_server.bat` in the root folder.
2. The browser opens automatically at `http://127.0.0.1:8000`.

### 2. Live Custom Turing Machine Construction
1. Navigate to **Machine Editor** and click **New Blank Machine**.
2. **Add State**: Click the teal **+ Add State** button on the canvas toolbar. Enter ID: `q1`, Name: `Accept State`, check **Final**, and click **Create**.
3. **Point out the styling**: Show the green `START →` badge on $q_0$ and the double concentric rings on accepting state $q_1$.
4. **Configure Rules**:
   - Rule 1: `q0`, Read `'0'` $\to$ Next `q0`, Write `'0'`, Move `Right` (Self-loop).
   - Rule 2: `q0`, Read `'1'` $\to$ Next `q1`, Write `'1'`, Move `Right` (Forward transition).
5. **Run Simulation**: Enter tape input `"01"`, select preset limit `50`, and click **Run Simulation**.
6. **Show Trace Playback**: Step through execution:
   - Step 0: State $q_0$, head at cell 0 scanning `'0'`.
   - Step 1: Head reads `'0'`, writes `'0'`, advances Right to cell 1 scanning `'1'`.
   - Step 2: Head reads `'1'`, writes `'1'`, advances Right to cell 2, entering final state `q1`.
7. **Show Result**: Green status badge: `ACCEPTED — Final State Reached (2 steps)`.

### 3. ML Bounded Halting Defense
1. Navigate to **ML Predictor**.
2. Show the three step budgets: **50**, **200**, and **1,000**.
3. Click **Predict Halting**:
   Explain that the 10-step prefix trace observed early halting at step 2, returning ground truth with 100% certainty. For longer-running machines, point out how the Random Forest models analyze topological graph structure and execution prefix features to predict bounded termination.
