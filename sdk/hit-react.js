/**
 * HIT-1.0 React Adapter
 * Hooks, HOC, and components for React integration
 * @version 1.0.0
 * @requires react, hit-core.js
 */

// ─── Hooks & Components (React 16.8+ required) ───────────────────────────────
// Usage: import as a script AFTER React and hit-core.js

(function (global) {
  'use strict';

  if (!global.HIT) throw new Error('[HIT:React] hit-core.js must be loaded first');
  const { React, ReactDOM } = global;
  if (!React || !React.useState) throw new Error('[HIT:React] React 16.8+ required');

  const { Manager, KillSwitch, Guardrail, EventBus } = global.HIT;
  const { useState, useEffect, useCallback, useRef, createContext, useContext } = React;

  // ── Context ──────────────────────────────────────────────────────────────────
  const HitContext = createContext(null);

  // ── <HitProvider> ────────────────────────────────────────────────────────────
  /**
   * Wrap your app with HitProvider to initialize the HIT Manager.
   * @param {{ children, wsUrl?, onKillSwitch? }} props
   */
  function HitProvider({ children, wsUrl, onKillSwitch }) {
    const [tree, setTree] = useState(Manager.getTree());
    const [killActive, setKillActive] = useState(KillSwitch.isActive);

    useEffect(() => {
      const unsubs = [
        EventBus.on('manager:registered', () => setTree(Manager.getTree())),
        EventBus.on('manager:deregistered', () => setTree(Manager.getTree())),
        EventBus.on('PATCH_STATE', () => setTree(Manager.getTree())),
        EventBus.on('killswitch:engaged', () => { setKillActive(true); onKillSwitch && onKillSwitch(true); }),
        EventBus.on('killswitch:released', () => { setKillActive(false); onKillSwitch && onKillSwitch(false); }),
      ];
      if (wsUrl) global.HIT.connect(wsUrl);
      return () => unsubs.forEach(u => u());
    }, [wsUrl]);

    return React.createElement(HitContext.Provider, { value: { tree, killActive } }, children);
  }

  // ── useHitNode ───────────────────────────────────────────────────────────────
  /**
   * Register a HIT node. Auto-deregisters on unmount.
   * @param {string} uid
   * @param {Partial<HitNode>} config
   * @param {React.RefObject} [elementRef]
   * @returns {{ node, patchState, callAction, focusNode }}
   */
  function useHitNode(uid, config, elementRef) {
    const nodeRef = useRef(null);
    const [node, setNode] = useState(null);

    useEffect(() => {
      const cfg = { uid, ...config };
      if (elementRef && elementRef.current) {
        elementRef.current.setAttribute('data-hit-uid', uid);
      }
      try {
        nodeRef.current = Manager.register(cfg);
        setNode(Manager.getNode(uid));
      } catch (e) {
        console.error('[HIT:useHitNode]', e);
      }
      const unsub = EventBus.on('PATCH_STATE:' + uid, () => {
        setNode(Manager.getNode(uid));
      });
      return () => {
        unsub();
        Manager.deregister(uid);
      };
    }, [uid]);

    const patchState = useCallback((update) => Manager.patchState(uid, update), [uid]);
    const callAction = useCallback((actionName, params) => Manager.callAction(uid, actionName, params), [uid]);
    const focusNode = useCallback(() => Manager.focusNode(uid), [uid]);

    return { node, patchState, callAction, focusNode };
  }

  // ── useHitTree ───────────────────────────────────────────────────────────────
  /**
   * Returns the live HIT tree, re-renders on any tree change.
   * @returns {HitNode[]}
   */
  function useHitTree() {
    const ctx = useContext(HitContext);
    return ctx ? ctx.tree : Manager.getTree();
  }

  // ── withHit ──────────────────────────────────────────────────────────────────
  /**
   * Higher-order component. Wraps a component and registers a HIT node.
   * @param {React.Component} Component
   * @param {string} uid
   * @param {Partial<HitNode>} nodeConfig
   */
  function withHit(Component, uid, nodeConfig) {
    return function HitWrapped(props) {
      const ref = useRef(null);
      const hitProps = useHitNode(uid, nodeConfig, ref);
      return React.createElement(Component, { ...props, ...hitProps, hitRef: ref });
    };
  }

  // ── <HitKillSwitch> ──────────────────────────────────────────────────────────
  /**
   * Pre-built kill switch overlay component.
   * Renders a persistent danger button; when the switch is active, shows a full overlay.
   */
  function HitKillSwitch({ label = 'Kill Agent', releaseLabel = 'Resume Agent' }) {
    const [active, setActive] = useState(KillSwitch.isActive);
    const [reason, setReason] = useState(KillSwitch.reason);

    useEffect(() => {
      const on = EventBus.on('killswitch:engaged', ({ reason }) => { setActive(true); setReason(reason); });
      const off = EventBus.on('killswitch:released', () => { setActive(false); setReason(null); });
      return () => { on(); off(); };
    }, []);

    const styles = {
      btn: {
        position: 'fixed', bottom: 24, right: 24, zIndex: 1000000,
        padding: '10px 20px', borderRadius: 8, border: 'none', cursor: 'pointer',
        fontFamily: 'Inter, sans-serif', fontWeight: 700, fontSize: 14,
        background: active ? '#10B981' : '#EF4444',
        color: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
        transition: 'all 0.2s ease'
      },
      overlay: {
        position: 'fixed', inset: 0, zIndex: 999998,
        background: 'rgba(239,68,68,0.12)', backdropFilter: 'blur(2px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        pointerEvents: 'none'
      },
      badge: {
        background: '#EF4444', color: '#fff', padding: '16px 32px',
        borderRadius: 12, fontFamily: 'Inter, sans-serif', fontSize: 18, fontWeight: 700,
        boxShadow: '0 8px 32px rgba(239,68,68,0.5)', pointerEvents: 'none'
      }
    };

    return React.createElement(React.Fragment, null,
      active && React.createElement('div', { style: styles.overlay },
        React.createElement('div', { style: styles.badge }, `🛑 AGENT FROZEN — ${reason || 'Kill switch active'}`)
      ),
      React.createElement('button', {
        style: styles.btn,
        onClick: () => active ? global.HIT.resume() : global.HIT.kill('User triggered kill switch'),
        title: active ? 'Release kill switch to resume agent' : 'Engage kill switch to freeze agent'
      }, active ? releaseLabel : label)
    );
  }

  // ── <HitGuardrailPrompt> ─────────────────────────────────────────────────────
  /**
   * UI component that intercepts high-risk actions and prompts for human confirmation.
   */
  function HitGuardrailPrompt() {
    const [pending, setPending] = useState(null);

    useEffect(() => {
      return EventBus.on('guardrail:pending', (data) => setPending(data));
    }, []);

    if (!pending) return null;

    const styles = {
      overlay: {
        position: 'fixed', inset: 0, zIndex: 1000001,
        background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center'
      },
      card: {
        background: '#0F1629', border: '1px solid rgba(239,68,68,0.5)',
        borderRadius: 16, padding: 32, maxWidth: 480, width: '90%',
        boxShadow: '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(239,68,68,0.2)',
        fontFamily: 'Inter, sans-serif', color: '#F8FAFC'
      },
      title: { fontSize: 20, fontWeight: 700, marginBottom: 8, color: '#EF4444' },
      label: { fontSize: 14, color: '#94A3B8', marginBottom: 16 },
      params: {
        background: '#080B14', borderRadius: 8, padding: 12,
        fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: '#06B6D4',
        marginBottom: 24, overflowX: 'auto'
      },
      actions: { display: 'flex', gap: 12 },
      btnConfirm: {
        flex: 1, padding: '12px 0', borderRadius: 8, border: 'none', cursor: 'pointer',
        background: 'linear-gradient(135deg, #7C3AED, #06B6D4)', color: '#fff',
        fontWeight: 700, fontSize: 14, fontFamily: 'Inter, sans-serif'
      },
      btnReject: {
        flex: 1, padding: '12px 0', borderRadius: 8, border: '1px solid rgba(239,68,68,0.5)',
        cursor: 'pointer', background: 'transparent', color: '#EF4444',
        fontWeight: 700, fontSize: 14, fontFamily: 'Inter, sans-serif'
      }
    };

    return React.createElement('div', { style: styles.overlay },
      React.createElement('div', { style: styles.card },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 } },
          React.createElement('span', { style: { fontSize: 28 } }, '⚠️'),
          React.createElement('div', null,
            React.createElement('div', { style: styles.title }, `High-Risk Action Intercepted`),
            React.createElement('div', { style: styles.label }, `${pending.label} → ${pending.action}`)
          )
        ),
        React.createElement('pre', { style: styles.params }, JSON.stringify(pending.params, null, 2)),
        React.createElement('p', { style: { color: '#94A3B8', fontSize: 13, marginBottom: 20 } },
          'This action has been flagged as HIGH RISK. Your physical confirmation is required to proceed.'
        ),
        React.createElement('div', { style: styles.actions },
          React.createElement('button', { style: styles.btnConfirm, onClick: () => { pending.confirm(); setPending(null); } }, '✓ Confirm Action'),
          React.createElement('button', { style: styles.btnReject, onClick: () => { pending.reject(); setPending(null); } }, '✕ Reject')
        )
      )
    );
  }

  // ── Exports ───────────────────────────────────────────────────────────────────
  const HITReact = { HitProvider, HitContext, useHitNode, useHitTree, withHit, HitKillSwitch, HitGuardrailPrompt };
  global.HITReact = HITReact;
  if (typeof module !== 'undefined' && module.exports) module.exports = HITReact;

})(typeof window !== 'undefined' ? window : global);
