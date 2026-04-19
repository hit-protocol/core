/**
 * @hit-protocol/core — TypeScript Definitions
 * Hierarchical Intent Tree — Framework-Agnostic Core
 * @version 1.0.0-beta
 */

// ─────────────────────────────────────────────────────────────────────────────
// Core Data Types
// ─────────────────────────────────────────────────────────────────────────────

/** Valid roles for a HIT node */
export type HitNodeRole = 'action' | 'input' | 'navigation' | 'container' | 'view';

/** Valid lifecycle statuses for a HIT node */
export type HitNodeStatus = 'idle' | 'busy' | 'success' | 'error';

/** Risk level for an action — high requires human guardrail confirmation */
export type HitRiskLevel = 'low' | 'medium' | 'high';

/** Intent triple that semantically identifies a node's purpose */
export interface HitIntent {
  domain:  string;
  action:  string;
  object:  string;
  context: string | null;
}

/** Hierarchical parent/child relationships */
export interface HitHierarchy {
  parent_id: string | null;
  children:  string[];
}

/** Runtime mutable state of a node */
export interface HitNodeState {
  status:  HitNodeStatus;
  enabled: boolean;
  visible: boolean;
  value:   unknown;
  errors:  string[];
}

/** Optional bounding box for DOM element tracking */
export interface HitBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Node metadata for display and debugging */
export interface HitMetadata {
  label:       string;
  description: string;
  bounds:      HitBounds | null;
}

/** Handler signature for a node action */
export type HitActionHandler = (
  params: Record<string, unknown>,
  node:   HitNode
) => unknown | Promise<unknown>;

/** A registered action on a node */
export interface HitAction {
  name:     string;
  risk:     HitRiskLevel;
  handler?: HitActionHandler;
}

/** A dependency reference (uid of another node that must be satisfied first) */
export type HitRequires = string[];

/** A fully formed HIT Node as stored in the Manager */
export interface HitNode {
  hit_version: '1.0';
  uid:         string;
  role:        HitNodeRole;
  intent:      HitIntent;
  hierarchy:   HitHierarchy;
  state:       HitNodeState;
  actions:     HitAction[];
  requires:    HitRequires;
  metadata:    HitMetadata;
}

/** Partial config passed to register() or NodeSchema.create() */
export type HitNodeConfig = Partial<Omit<HitNode, 'hit_version' | 'uid'>> & {
  uid:      string;
  role?:    HitNodeRole;
  intent?:  Partial<HitIntent>;
  actions?: HitAction[];
  metadata?: Partial<HitMetadata>;
};

/** Validation result from NodeSchema.validate() */
export interface HitValidationResult {
  valid:  boolean;
  errors: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// PATCH_STATE Event
// ─────────────────────────────────────────────────────────────────────────────

export interface PatchStateEvent {
  uid:           string;
  previousState: HitNodeState;
  newState:      HitNodeState;
  timestamp:     string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Guardrail Payload
// ─────────────────────────────────────────────────────────────────────────────

export interface GuardrailPayload {
  uid:     string;
  label:   string;
  action:  string;
  params:  Record<string, unknown>;
  risk:    HitRiskLevel;
  confirm: () => void;
  reject:  () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Filter for AgentPortal.list_nodes()
// ─────────────────────────────────────────────────────────────────────────────

export interface HitNodeFilter {
  role?:         HitNodeRole;
  domain?:       string;
  uid_prefix?:   string;
  visible_only?: boolean;
  enabled_only?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// WebSocket Connect Options
// ─────────────────────────────────────────────────────────────────────────────

export interface HitConnectOptions {
  /** 'ui' sends HIT_HELLO (default). 'agent' sends HIT_AGENT_HELLO. */
  role?:      'ui' | 'agent';
  /** UIDs (or '*') to subscribe PATCH_STATE events for — agent mode only */
  subscribe?: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.EventBus
// ─────────────────────────────────────────────────────────────────────────────

/** Unsubscribe function returned by EventBus.on() */
export type HitUnsubscribe = () => void;

export interface HitEventBus {
  /**
   * Subscribe to an event.
   * Use '*' to receive all events as { event: string, data: unknown }.
   * @returns unsubscribe function
   */
  on(event: string, callback: (data: unknown) => void): HitUnsubscribe;

  /** Remove a specific listener */
  off(event: string, callback: (data: unknown) => void): void;

  /** Emit an event to all listeners */
  emit(event: string, data?: unknown): void;

  /** Clear listeners for one event, or all events if no argument */
  clear(event?: string): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.NodeSchema
// ─────────────────────────────────────────────────────────────────────────────

export interface HitNodeSchema {
  /** Create a fully-defaulted HitNode from a partial config */
  create(config?: Partial<HitNodeConfig>): HitNode;

  /** Validate a config object before registration */
  validate(config: unknown): HitValidationResult;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.Manager
// ─────────────────────────────────────────────────────────────────────────────

export interface HitManager {
  /** Register a new node. Throws if uid is invalid or already violates schema. */
  register(config: HitNodeConfig): HitNode;

  /** Deregister a node and unlink it from its parent. */
  deregister(uid: string): void;

  /** Get the full tree rooted at top-level (null parent) nodes. */
  getTree(): HitNode[];

  /** Get a Map of all registered nodes. */
  getAll(): Map<string, HitNode>;

  /** Get a copy of a single node. Throws if not found. */
  getNode(uid: string): HitNode;

  /**
   * Patch the mutable state of a node.
   * Emits 'PATCH_STATE' and 'PATCH_STATE:{uid}' events, then pushes to IntentSocket.
   */
  patchState(uid: string, update: Partial<HitNodeState>): void;

  /**
   * Focus a node: emits 'focus:node' and attaches GhostHighlight overlay.
   * Throws if KillSwitch is active.
   */
  focusNode(uid: string): void;

  /**
   * Call a named action on a node.
   * If the action has risk='high', a Guardrail confirmation is awaited first.
   * @returns The action handler's return value
   */
  callAction(uid: string, actionName: string, params?: Record<string, unknown>): Promise<unknown>;

  /** Subscribe to any HIT event via the EventBus. Returns unsubscribe fn. */
  subscribe(event: string, cb: (data: unknown) => void): HitUnsubscribe;

  /** Clear all nodes and reset the Manager. */
  reset(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.Guardrail
// ─────────────────────────────────────────────────────────────────────────────

export interface HitGuardrail {
  /** Returns true if the action requires human confirmation (risk === 'high') */
  requiresConfirmation(node: HitNode, action: HitAction): boolean;

  /**
   * Suspend execution and emit a guardrail:pending event.
   * Resolves to true (confirmed) or false (rejected).
   */
  requestConfirmation(
    node:   HitNode,
    action: HitAction,
    params: Record<string, unknown>
  ): Promise<boolean>;

  /** Get the currently pending guardrail payload, if any */
  getPending(): GuardrailPayload | null;

  /** Programmatically confirm the pending guardrail */
  confirm(): void;

  /** Programmatically reject the pending guardrail */
  reject(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.KillSwitch
// ─────────────────────────────────────────────────────────────────────────────

export interface HitKillSwitch {
  /** Whether the kill switch is currently active */
  readonly isActive: boolean;

  /** The reason the kill switch was engaged, or null */
  readonly reason: string | null;

  /** Engage the kill switch with an optional reason. Emits 'killswitch:engaged'. */
  engage(reason?: string): void;

  /** Release the kill switch. Emits 'killswitch:released'. */
  release(): void;

  /** Throw if the kill switch is active — call this before executing any agent action. */
  assertNotActive(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.GhostHighlight
// ─────────────────────────────────────────────────────────────────────────────

export interface HitGhostHighlight {
  /** Attach the highlight ring to a DOM element, labelled with the node uid */
  attach(target: Element, uid: string): void;

  /** Hide the highlight ring */
  detach(): void;

  /** The uid of the currently highlighted node, or null */
  readonly currentUid: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.IntentSocket
// ─────────────────────────────────────────────────────────────────────────────

export type HitSocketStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface HitIntentSocket {
  /** Current connection status */
  readonly status: HitSocketStatus;

  /**
   * Connect to the HIT Intent Socket server.
   * Reconnects automatically on disconnect (3 s delay).
   */
  connect(url: string, opts?: HitConnectOptions): void;

  /** Permanently close the socket and cancel reconnect timer */
  disconnect(): void;

  /** Send a typed message. No-ops if not connected. */
  send(msg: { type: string; payload?: unknown }): void;

  /** Subscribe to PATCH_STATE events for specific node uids (or '*' for all) */
  subscribe(uids: string[]): void;

  /** Unsubscribe from PATCH_STATE events for specific uids */
  unsubscribe(uids: string[]): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT.AgentPortal
// ─────────────────────────────────────────────────────────────────────────────

export interface HitAgentPortal {
  /**
   * List nodes, optionally filtered.
   * This is the primary discovery API for autonomous agents.
   */
  list_nodes(filter?: HitNodeFilter): HitNode[];

  /** Return a snapshot of a single node by uid */
  inspect_node(uid: string): HitNode;

  /**
   * Execute a semantic goal string, e.g. 'commerce.submit.payment'.
   * Finds the best matching node and calls its primary action.
   */
  execute_intent(goal: string, params?: Record<string, unknown>): Promise<unknown>;

  /** Subscribe to all HIT events (wildcard). Returns unsubscribe fn. */
  subscribe_events(cb: (event: { event: string; data: unknown }) => void): HitUnsubscribe;

  /** Return the full node tree */
  get_tree(): HitNode[];
}

// ─────────────────────────────────────────────────────────────────────────────
// HIT Public API
// ─────────────────────────────────────────────────────────────────────────────

export interface HIT {
  /** Protocol version */
  readonly version: '1.0.0';

  // Sub-systems
  NodeSchema:     HitNodeSchema;
  Manager:        HitManager;
  EventBus:       HitEventBus;
  IntentSocket:   HitIntentSocket;
  AgentPortal:    HitAgentPortal;
  Guardrail:      HitGuardrail;
  KillSwitch:     HitKillSwitch;
  GhostHighlight: HitGhostHighlight;

  /**
   * Shorthand: register a node and optionally bind it to a DOM element.
   * If an element is provided, its bounding rect is captured and
   * data-hit-uid attribute is set automatically.
   */
  register(uid: string, config: Omit<HitNodeConfig, 'uid'>, element?: Element): HitNode;

  /**
   * Connect to the HIT Intent Socket and wire up all protocol message handlers.
   * Safe to call multiple times — handlers are only wired once.
   * @param url  WebSocket URL, e.g. 'ws://localhost:8080'
   * @param opts Connection options (role, subscribe list)
   */
  connect(url: string, opts?: HitConnectOptions): void;

  /**
   * Engage the kill switch and disconnect the socket.
   * @param reason Human-readable reason string
   */
  kill(reason?: string): void;

  /** Release the kill switch and allow agent execution to resume */
  resume(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Module exports + global augmentation
// ─────────────────────────────────────────────────────────────────────────────

declare const HIT: HIT;
export default HIT;
export { HIT };

/** Browser global — available as window.HIT when loaded via <script> */
declare global {
  interface Window {
    HIT: HIT;
  }
}
