/**
 * @hit-protocol/core — React Adapter TypeScript Definitions
 * Hooks, HOC, and Components for React 16.8+
 * @version 1.0.0-beta
 */

import type React from 'react';
import type { Context, ReactNode, RefObject, ComponentType } from 'react';
import type {
  HitNode,
  HitNodeConfig,
  HitNodeState,
  HitUnsubscribe,
  GuardrailPayload,
} from './index';

// ─────────────────────────────────────────────────────────────────────────────
// Context
// ─────────────────────────────────────────────────────────────────────────────

export interface HitContextValue {
  /** Live snapshot of the full HIT node tree */
  tree: HitNode[];
  /** Whether the kill switch is currently active */
  killActive: boolean;
}

/** React Context object — use with useContext(HitContext) */
export const HitContext: Context<HitContextValue | null>;

// ─────────────────────────────────────────────────────────────────────────────
// <HitProvider>
// ─────────────────────────────────────────────────────────────────────────────

export interface HitProviderProps {
  children:      ReactNode;
  /** If provided, HIT.connect() is called with this URL on mount */
  wsUrl?:        string;
  /** Called whenever the kill switch is engaged (true) or released (false) */
  onKillSwitch?: (active: boolean) => void;
}

/**
 * Top-level React provider. Wrap your application (or a sub-tree) to give
 * all children access to the live HIT tree and kill switch state.
 *
 * @example
 * ```tsx
 * <HitProvider wsUrl="ws://localhost:8080">
 *   <App />
 * </HitProvider>
 * ```
 */
export function HitProvider(props: HitProviderProps): React.ReactElement;

// ─────────────────────────────────────────────────────────────────────────────
// useHitNode
// ─────────────────────────────────────────────────────────────────────────────

export interface UseHitNodeResult {
  /** Live snapshot of the node, or null before the first render cycle */
  node: HitNode | null;

  /** Patch the node's mutable state */
  patchState: (update: Partial<HitNodeState>) => void;

  /** Call a named action on the node */
  callAction: (actionName: string, params?: Record<string, unknown>) => Promise<unknown>;

  /** Focus this node (attaches GhostHighlight overlay) */
  focusNode: () => void;
}

/**
 * Register and track a HIT node tied to a React component's lifecycle.
 * The node is deregistered automatically on unmount.
 *
 * @param uid         Unique node identifier
 * @param config      Node configuration (role, intent, actions, etc.)
 * @param elementRef  Optional ref to the underlying DOM element (sets data-hit-uid + bounds)
 *
 * @example
 * ```tsx
 * const ref = useRef<HTMLButtonElement>(null);
 * const { node, callAction } = useHitNode('checkout.submit_btn', {
 *   role: 'action',
 *   intent: { domain: 'commerce', action: 'submit', object: 'payment', context: null },
 *   actions: [{ name: 'click', risk: 'high' }],
 * }, ref);
 * ```
 */
export function useHitNode(
  uid:        string,
  config:     Omit<HitNodeConfig, 'uid'>,
  elementRef?: RefObject<Element>
): UseHitNodeResult;

// ─────────────────────────────────────────────────────────────────────────────
// useHitTree
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns the live HIT node tree. Re-renders whenever any node changes.
 * Must be used inside a <HitProvider> or it falls back to Manager.getTree().
 *
 * @example
 * ```tsx
 * const tree = useHitTree();
 * console.log(tree.map(n => n.uid));
 * ```
 */
export function useHitTree(): HitNode[];

// ─────────────────────────────────────────────────────────────────────────────
// withHit (Higher-Order Component)
// ─────────────────────────────────────────────────────────────────────────────

/** Props injected by withHit into the wrapped component */
export interface WithHitInjectedProps extends UseHitNodeResult {
  /** Ref to attach to the underlying DOM element */
  hitRef: RefObject<Element>;
}

/**
 * Higher-order component that registers a HIT node and injects HIT props.
 *
 * @param Component  React component to wrap
 * @param uid        Static node uid for this component
 * @param nodeConfig Node configuration
 *
 * @example
 * ```tsx
 * const HitButton = withHit(MyButton, 'nav.home_btn', {
 *   role: 'navigation',
 *   intent: { domain: 'app', action: 'navigate', object: 'home', context: null },
 *   actions: [{ name: 'click', risk: 'low' }],
 * });
 * ```
 */
export function withHit<P extends object>(
  Component:  ComponentType<P & WithHitInjectedProps>,
  uid:        string,
  nodeConfig: Omit<HitNodeConfig, 'uid'>
): ComponentType<P>;

// ─────────────────────────────────────────────────────────────────────────────
// <HitKillSwitch>
// ─────────────────────────────────────────────────────────────────────────────

export interface HitKillSwitchProps {
  /** Button label when agent is running (default: "Kill Agent") */
  label?:        string;
  /** Button label when agent is frozen (default: "Resume Agent") */
  releaseLabel?: string;
}

/**
 * Pre-built kill switch overlay. Renders a persistent danger button in the
 * bottom-right corner. When engaged, displays a full-screen frozen overlay.
 * No configuration required beyond optional label overrides.
 *
 * @example
 * ```tsx
 * <HitKillSwitch label="Stop Agent" releaseLabel="Resume Agent" />
 * ```
 */
export function HitKillSwitch(props: HitKillSwitchProps): React.ReactElement;

// ─────────────────────────────────────────────────────────────────────────────
// <HitGuardrailPrompt>
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Modal dialog that intercepts high-risk actions and presents them to the
 * human for explicit Confirm or Reject. Renders null when no guardrail is pending.
 *
 * Mount once near the root of your app — it listens to the global EventBus.
 *
 * @example
 * ```tsx
 * <HitProvider wsUrl="ws://localhost:8080">
 *   <App />
 *   <HitGuardrailPrompt />
 *   <HitKillSwitch />
 * </HitProvider>
 * ```
 */
export function HitGuardrailPrompt(): React.ReactElement | null;

// ─────────────────────────────────────────────────────────────────────────────
// Package export map
// ─────────────────────────────────────────────────────────────────────────────

declare const HITReact: {
  HitProvider:       typeof HitProvider;
  HitContext:        typeof HitContext;
  useHitNode:        typeof useHitNode;
  useHitTree:        typeof useHitTree;
  withHit:           typeof withHit;
  HitKillSwitch:     typeof HitKillSwitch;
  HitGuardrailPrompt: typeof HitGuardrailPrompt;
};

export default HITReact;

/** Browser global — available as window.HITReact when loaded via <script> */
declare global {
  interface Window {
    HITReact: typeof HITReact;
  }
}

